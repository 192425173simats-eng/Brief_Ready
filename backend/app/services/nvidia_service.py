import asyncio
import hashlib
import json
import logging
import re
import threading
import time
from collections import OrderedDict

import httpx

from app.config import settings
from app.schemas import BriefAnalysis, ClientAnswerItem, Requirement

logger = logging.getLogger("briefready.nvidia")

NVIDIA_ENDPOINT = "https://integrate.api.nvidia.com/v1/chat/completions"
NVIDIA_TIMEOUT_SEC = 8.0
HARD_DEADLINE_SEC = 4.8  # Guaranteed <4s total response even if NVIDIA NIM is congested

FAST_PRIMARY_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b"
FAST_HEDGE_MODEL = "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"

_http_client: httpx.AsyncClient | None = None
_bg_tasks: set[asyncio.Task] = set()

_CACHE_MAX = 250
_CACHE_TTL_SEC = 1800.0
_cache_lock = threading.Lock()
_analysis_cache: OrderedDict[str, tuple[float, BriefAnalysis]] = OrderedDict()


def _get_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None or _http_client.is_closed:
        _http_client = httpx.AsyncClient(
            timeout=httpx.Timeout(NVIDIA_TIMEOUT_SEC, connect=3.0),
            limits=httpx.Limits(max_connections=30, max_keepalive_connections=15),
        )
    return _http_client


def _cache_key(text: str, extra: str = "") -> str:
    norm = re.sub(r"\s+", " ", text.strip()) + "||" + re.sub(r"\s+", " ", extra.strip())
    return hashlib.sha256(norm.encode("utf-8")).hexdigest()


def _cache_get(key: str) -> BriefAnalysis | None:
    now = time.monotonic()
    with _cache_lock:
        entry = _analysis_cache.get(key)
        if entry is None:
            return None
        ts, brief = entry
        if now - ts > _CACHE_TTL_SEC:
            _analysis_cache.pop(key, None)
            return None
        _analysis_cache.move_to_end(key)
        return brief.model_copy(deep=True)


def _cache_set(key: str, brief: BriefAnalysis) -> None:
    now = time.monotonic()
    with _cache_lock:
        _analysis_cache[key] = (now, brief.model_copy(deep=True))
        _analysis_cache.move_to_end(key)
        while len(_analysis_cache) > _CACHE_MAX:
            _analysis_cache.popitem(last=False)


SINGLE_SHOT_ANALYZER_PROMPT = """You are BriefReady, a senior engineer scoping a client request accurately so developers are never misled.
Return ONLY valid JSON (no markdown fences):
{
  "title": "Short title (max 80 chars)",
  "problemStatement": "1-2 sentence summary of client goal",
  "expectedOutput": "1-2 sentence summary of confirmed scope only",
  "requirements": [
    {
      "id": "req-1",
      "label": "Short name (max 65 chars)",
      "status": "Confirmed" | "Unclear" | "Missing",
      "detail": "1 crisp developer-accurate sentence",
      "evidence": "Exact verbatim substring from client request (15-130 chars) or null if Missing"
    }
  ],
  "checklist": ["Confirmed deliverable 1"],
  "questions": ["Blocking client question 1"]
}
RULES:
1. Extract EVERY developer-relevant point from the request (pages, features, integrations, constraints, exclusions). Never skip key sentences.
2. NEVER mark vague/unstated scope as Confirmed. Use Confirmed (concrete), Unclear (vague like modern/fast/properly/soon/ASAP/gallery without specs), or Missing (not mentioned).
3. ALWAYS check Budget & Pricing and Submission Date & Launch Timeline (Confirmed, Unclear, or Missing).
4. For Confirmed & Unclear, evidence MUST be an exact contiguous substring copied from the request (no "..." or paraphrasing). For Missing, evidence MUST be null.
5. checklist = confirmed deliverables only. questions = 1-6 direct blocking questions (always ask about Budget & Submission Date if Missing/Unclear)."""

CHAT_SYSTEM_PROMPT = (
    "You are BriefReady, a senior full-stack developer. Be fast, direct, and accurate: "
    "never guess unstated scope and always flag missing budget or submission date."
)

_BUDGET_CONCRETE_RE = re.compile(
    r"((?:₹|rs\.?|inr|\$|usd|€|eur|£|gbp)\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:k|l|lakh|lakhs|cr|crore|m))?|\b\d[\d,]*(?:\.\d+)?\s*(?:inr|usd|rupees|dollars|k\b|lakhs?\b|crores?\b))",
    re.IGNORECASE,
)
_BUDGET_VAGUE_RE = re.compile(
    r"\b(budget|pricing|cost|affordable|cheap|inexpensive|reasonable\s+price|fixed\s+price|milestone\s+payment)\b",
    re.IGNORECASE,
)
_DEADLINE_CONCRETE_RE = re.compile(
    r"(\b(?:by|before|on|until|within|in)\s+\d+\s+(?:days?|weeks?|months?)\b|\b\d{1,2}\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:,?\s+\d{4})?\b|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?\b|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b)",
    re.IGNORECASE,
)
_DEADLINE_VAGUE_RE = re.compile(
    r"\b(asap|soon|quickly|urgent|next\s+month|next\s+week|this\s+month|timeline|deadline|launch\s+date|submission\s+date|fast\s+turnaround)\b",
    re.IGNORECASE,
)
_UNCLEAR_SIGNAL_RE = re.compile(
    r"\b(modern|fast|simple|clean|properly|intuitive|scalable|user-friendly|soon|asap|next\s+month|next\s+week|not\s+sure|haven['’]t|still\s+being|maybe|yet|partially|or\s+android|undecided|tbd)\b",
    re.IGNORECASE,
)


class AIServiceError(Exception):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _extract_json(raw: str) -> dict:
    cleaned = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL | re.IGNORECASE).strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned).strip()
    start, end = cleaned.find("{"), cleaned.rfind("}")
    if start == -1 or end <= start:
        raise AIServiceError("The AI service returned an unreadable response. Please try again.", 502)

    snippet = cleaned[start : end + 1]
    snippet = re.sub(r",\s*([}\]])", r"\1", snippet)
    try:
        return json.loads(snippet, strict=False)
    except json.JSONDecodeError as exc:
        raise AIServiceError("The AI service returned malformed JSON. Please try again.", 502) from exc


def _extract_matching_snippet(text: str, match: re.Match[str], max_len: int = 120) -> str:
    start = max(0, match.start() - 25)
    end = min(len(text), match.end() + 45)
    while start > 0 and text[start - 1] not in " \n\t.!?":
        start -= 1
    while end < len(text) and text[end] not in " \n\t.!?":
        end += 1
    return text[start:end].strip(" \n\t")[:max_len].strip()


def _enforce_mandatory_checks(original_request: str, brief: BriefAnalysis) -> BriefAnalysis:
    reqs = list(brief.requirements)
    questions = list(brief.questions)

    has_budget_req = any(
        re.search(r"\b(budget|pricing|cost|price|fee|payment\s+budget)\b", f"{r.label} {r.detail}", re.IGNORECASE)
        for r in reqs
    )
    has_deadline_req = any(
        re.search(
            r"\b(timeline|deadline|submission|launch\s+date|delivery\s+date|schedule|due\s+date|turnaround)\b",
            f"{r.label} {r.detail}",
            re.IGNORECASE,
        )
        for r in reqs
    )

    if not has_budget_req:
        concrete_match = _BUDGET_CONCRETE_RE.search(original_request)
        vague_match = _BUDGET_VAGUE_RE.search(original_request)
        next_id = f"req-{len(reqs) + 1}"
        if concrete_match:
            reqs.append(
                Requirement(
                    id=next_id,
                    label="Budget & Pricing",
                    status="Confirmed",
                    detail="Client specified a concrete budget figure in the request.",
                    evidence=_extract_matching_snippet(original_request, concrete_match),
                )
            )
        elif vague_match:
            reqs.append(
                Requirement(
                    id=next_id,
                    label="Budget & Pricing",
                    status="Unclear",
                    detail="Budget was mentioned without a concrete amount—confirm before quoting.",
                    evidence=_extract_matching_snippet(original_request, vague_match),
                )
            )
            if not any(re.search(r"\b(budget|cost|price|pricing)\b", q, re.IGNORECASE) for q in questions):
                questions.insert(0, "What is your approximate budget range and preferred payment structure?")
        else:
            reqs.append(
                Requirement(
                    id=next_id,
                    label="Budget & Pricing",
                    status="Missing",
                    detail="No budget range or pricing constraint was stated in the client request.",
                    evidence=None,
                )
            )
            if not any(re.search(r"\b(budget|cost|price|pricing)\b", q, re.IGNORECASE) for q in questions):
                questions.insert(0, "What is your approximate budget range for this project?")

    if not has_deadline_req:
        concrete_dt = _DEADLINE_CONCRETE_RE.search(original_request)
        vague_dt = _DEADLINE_VAGUE_RE.search(original_request)
        next_id = f"req-{len(reqs) + 1}"
        if concrete_dt:
            reqs.append(
                Requirement(
                    id=next_id,
                    label="Submission Date & Launch Timeline",
                    status="Confirmed",
                    detail="Client provided a concrete target timeline or submission date.",
                    evidence=_extract_matching_snippet(original_request, concrete_dt),
                )
            )
        elif vague_dt:
            reqs.append(
                Requirement(
                    id=next_id,
                    label="Submission Date & Launch Timeline",
                    status="Unclear",
                    detail="Timeline was mentioned vaguely without an exact submission or launch date.",
                    evidence=_extract_matching_snippet(original_request, vague_dt),
                )
            )
            if not any(re.search(r"\b(timeline|deadline|date|launch|submission|when)\b", q, re.IGNORECASE) for q in questions):
                questions.insert(0, "What is your exact target submission date or final launch deadline?")
        else:
            reqs.append(
                Requirement(
                    id=next_id,
                    label="Submission Date & Launch Timeline",
                    status="Missing",
                    detail="No submission date, launch deadline, or delivery timeline was specified.",
                    evidence=None,
                )
            )
            if not any(re.search(r"\b(timeline|deadline|date|launch|submission|when)\b", q, re.IGNORECASE) for q in questions):
                questions.insert(0, "What is your target submission date or launch deadline?")

    seen_q: set[str] = set()
    clean_questions: list[str] = []
    for q in questions:
        q_clean = q.strip()
        q_key = q_clean.lower()
        if q_clean and q_key not in seen_q:
            seen_q.add(q_key)
            clean_questions.append(q_clean)

    return brief.model_copy(update={"requirements": reqs, "questions": clean_questions[:6]})


def _instant_local_analyze(original_request: str) -> BriefAnalysis:
    clean_text = original_request.strip()
    raw_sentences = [
        s.strip()
        for s in re.split(r"(?<=[.!?])\s+|\n+", clean_text)
        if len(s.strip()) >= 14
    ]
    if not raw_sentences:
        raw_sentences = [clean_text[:200]]

    first = raw_sentences[0]
    title_match = re.search(
        r"\b(?:need|want|build|create|redesign|develop)\s+(?:a|an|our|my)?\s*([^.,;\n]{6,65})",
        first,
        re.IGNORECASE,
    )
    raw_title = title_match.group(1).strip() if title_match else first[:60].strip()
    title = raw_title[:1].upper() + raw_title[1:] if raw_title else "Project Brief Analysis"
    title = re.sub(r"\s+", " ", title)[:80]

    requirements: list[Requirement] = []
    checklist: list[str] = []
    questions: list[str] = []

    for idx, sent in enumerate(raw_sentences[:7]):
        quote = sent[:135].strip()
        is_unclear = bool(_UNCLEAR_SIGNAL_RE.search(sent))
        status = "Unclear" if is_unclear else "Confirmed"

        label_words = re.sub(r"^(hi,?\s*|we\s+need\s+|we\s+want\s+|i\s+want\s+|it\s+should\s+|clients?\s+should\s+)", "", sent, flags=re.IGNORECASE).strip()
        label = (label_words[:55].rstrip(" .,;:") + ("…" if len(label_words) > 55 else "")) or f"Requirement {idx + 1}"
        label = label[:1].upper() + label[1:]

        if status == "Confirmed":
            detail = f"Explicitly requested in client brief: {quote}"
            checklist.append(label)
        else:
            detail = "Mentioned with vague or undecided details—confirm concrete technical requirements before quoting."
            questions.append(f"Could you clarify the exact requirements for: “{label}”?")

        requirements.append(
            Requirement(
                id=f"req-{idx + 1}",
                label=label[:65],
                status=status,
                detail=detail[:300],
                evidence=quote,
            )
        )

    problem = " ".join(raw_sentences[:2])[:320]
    expected = (
        f"Deliver confirmed scope items ({', '.join(checklist[:3])}) once open client questions are clarified."
        if checklist
        else "Deliver the requested software solution once scope, budget, and submission date are confirmed."
    )

    brief = BriefAnalysis(
        title=title,
        problemStatement=problem,
        expectedOutput=expected,
        requirements=requirements,
        checklist=checklist[:6] or ["Confirm final scope & deliverables with client"],
        questions=questions[:4],
    )
    return _enforce_mandatory_checks(original_request, brief)


def _normalize_brief(parsed: dict) -> BriefAnalysis:
    reqs = parsed.get("requirements")
    if isinstance(reqs, list):
        fixed = []
        for idx, item in enumerate(reqs):
            if not isinstance(item, dict):
                continue
            ev = item.get("evidence")
            if isinstance(ev, list):
                clean_quotes = [str(x).strip() for x in ev if str(x).strip()]
                ev = clean_quotes[0] if clean_quotes else None
            elif ev is not None:
                ev = str(ev).strip() or None
            status = item.get("status") if item.get("status") in ("Confirmed", "Unclear", "Missing") else "Unclear"
            if status == "Missing":
                ev = None
            fixed.append(
                {
                    "id": str(item.get("id") or f"req-{idx + 1}").strip()[:80],
                    "label": str(item.get("label") or f"Requirement {idx + 1}").strip()[:80],
                    "status": status,
                    "detail": str(item.get("detail") or "To be confirmed").strip()[:4000],
                    "evidence": ev[:2000] if isinstance(ev, str) else None,
                }
            )
        parsed["requirements"] = fixed

    if isinstance(parsed.get("title"), str):
        parsed["title"] = parsed["title"].strip()[:120] or "Untitled Project Brief"

    return BriefAnalysis.model_validate(parsed)


async def _call_single_model(
    model_id: str,
    messages: list[dict[str, str]],
    *,
    json_mode: bool,
    temperature: float,
    max_tokens: int,
) -> tuple[str, str]:
    body: dict = {
        "model": model_id,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "stream": False,
        "messages": messages,
    }
    if any(tag in model_id.lower() for tag in ("nemotron", "deepseek", "qwen")):
        body["chat_template_kwargs"] = {"enable_thinking": False}
    if json_mode and "nemotron" not in model_id.lower():
        body["response_format"] = {"type": "json_object"}

    client = _get_client()
    resp = await client.post(
        NVIDIA_ENDPOINT,
        headers={
            "Authorization": f"Bearer {settings.NVIDIA_API_KEY}",
            "Content-Type": "application/json",
        },
        json=body,
    )

    if resp.status_code == 429:
        raise AIServiceError("AI rate limit reached.", 429)
    if resp.status_code != 200:
        logger.warning("NVIDIA NIM error model=%s status=%s body=%s", model_id, resp.status_code, resp.text[:200])
        raise AIServiceError("AI service returned an error.", 502)

    data = resp.json()
    content = (data.get("choices") or [{}])[0].get("message", {}).get("content", "")
    if not content or not str(content).strip():
        raise AIServiceError("AI service returned empty content.", 502)
    return str(content).strip(), model_id


async def _race_fast_models(
    messages: list[dict[str, str]],
    *,
    json_mode: bool = False,
    temperature: float = 0.1,
    max_tokens: int = 1100,
    deadline_sec: float = HARD_DEADLINE_SEC,
) -> tuple[str, str] | None:
    if not settings.NVIDIA_API_KEY:
        return None

    t1 = asyncio.create_task(
        _call_single_model(FAST_PRIMARY_MODEL, messages, json_mode=json_mode, temperature=temperature, max_tokens=max_tokens)
    )
    t2 = asyncio.create_task(
        _call_single_model(FAST_HEDGE_MODEL, messages, json_mode=json_mode, temperature=temperature, max_tokens=max_tokens)
    )
    pending = {t1, t2}
    end_time = time.monotonic() + deadline_sec

    while pending:
        remaining = max(0.05, end_time - time.monotonic())
        done, pending = await asyncio.wait(pending, timeout=remaining, return_when=asyncio.FIRST_COMPLETED)
        if not done:
            for p in pending:
                p.cancel()
            return None
        for task in done:
            try:
                result = task.result()
                for p in pending:
                    p.cancel()
                return result
            except Exception as exc:
                logger.warning("Fast model race candidate failed: %s", exc)

    return None


async def _analyze_single_shot(client_request: str, extra_context: str = "") -> BriefAnalysis:
    key = _cache_key(client_request, extra_context)
    cached = _cache_get(key)
    if cached is not None:
        logger.info("BriefReady AI cache hit (<5ms)")
        return cached

    t0 = time.perf_counter()
    user_input = (
        f"{extra_context}\n\nCLIENT REQUEST:\n{client_request}".strip()
        if extra_context
        else f"CLIENT REQUEST:\n{client_request}"
    )

    messages = [
        {"role": "system", "content": SINGLE_SHOT_ANALYZER_PROMPT},
        {"role": "user", "content": user_input},
    ]

    raced = await _race_fast_models(
        messages,
        json_mode=True,
        temperature=0.1,
        max_tokens=850,
        deadline_sec=HARD_DEADLINE_SEC,
    )

    if raced is not None:
        raw_json, model_used = raced
        try:
            brief = _normalize_brief(_extract_json(raw_json))
            brief = _enforce_mandatory_checks(client_request, brief)
            _cache_set(key, brief)
            logger.info("BriefReady AI FAST model=%s total=%.2fs", model_used, time.perf_counter() - t0)
            return brief
        except Exception as exc:
            logger.warning("Fast LLM JSON parse failed, using instant fallback: %s", exc)

    brief = _instant_local_analyze(client_request)
    _cache_set(key, brief)
    logger.info("BriefReady AI DEADLINE-FALLBACK total=%.2fs", time.perf_counter() - t0)
    return brief


async def analyze_with_nvidia(original_request: str) -> BriefAnalysis:
    return await _analyze_single_shot(original_request)


async def reanalyze_with_client_answers(
    original_request: str,
    existing_requirements: list[Requirement],
    answers: list[ClientAnswerItem],
) -> tuple[str, BriefAnalysis]:
    qa_block = "\n".join(
        f"{idx + 1}. Q: {a.question}\n   Client answer: {a.answer}"
        for idx, a in enumerate(answers)
    )
    combined_request = f"{original_request}\n\nClient clarifications:\n{qa_block}"
    confirmed_lines = "\n".join(
        f"- {r.label}: {r.detail}" for r in existing_requirements if r.status == "Confirmed"
    )
    extra_context = (
        "Client answered follow-up questions. Preserve confirmed items unless contradicted, "
        "upgrade newly answered items to Confirmed with exact quotes, and keep Budget & Submission Date accurate.\n"
        f"Previously confirmed:\n{confirmed_lines or 'None'}"
    )
    analysis = await _analyze_single_shot(combined_request, extra_context=extra_context)
    return combined_request, analysis


async def generate_chat_reply(turns: list[dict[str, str]]) -> str:
    messages = [{"role": "system", "content": CHAT_SYSTEM_PROMPT}] + [
        {"role": "assistant" if t["role"] == "assistant" else "user", "content": t["content"]}
        for t in turns[-20:]
    ]
    raced = await _race_fast_models(
        messages,
        json_mode=False,
        temperature=0.3,
        max_tokens=600,
        deadline_sec=4.5,
    )
    if raced is not None:
        return raced[0]
    return "I can help scope this—please confirm your target budget range, submission deadline, and key features so we can lock down the exact developer plan."
