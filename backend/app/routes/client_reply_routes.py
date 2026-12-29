from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import secrets
import threading
import time
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.config import settings
from app.repositories.supabase_client import create_client, rest_headers, rest_url

logger = logging.getLogger("briefready.client_links")

router = APIRouter(prefix="/api/client-links", tags=["client-links"])

TABLE_NAME = "client_reply_links"
LINK_TTL_DAYS = 7
NVIDIA_CHAT_URL = "https://integrate.api.nvidia.com/v1/chat/completions"
FAST_OPTIONS_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b"
_FALLBACK_FILE = Path(__file__).resolve().parents[2] / ".client_reply_links.json"
_file_lock = threading.Lock()

# Fast in-memory cache so link reads return in <5ms
_CACHE_MAX_SIZE = 500
_CACHE_TTL_SECONDS = 1800.0  # 30 minutes
_cache_lock = threading.Lock()
_record_cache: OrderedDict[str, tuple[float, dict[str, Any], bool]] = OrderedDict()
_background_tasks: set[asyncio.Task[Any]] = set()


class CreateClientLinkRequest(BaseModel):
    briefId: str | None = None
    title: str = Field(default="Untitled Project Brief", max_length=240)
    problemStatement: str = Field(default="", max_length=4000)
    originalRequest: str = Field(default="", max_length=250000)
    questions: list[str] = Field(default_factory=list)
    questionOptions: list[list[str]] | None = None


class ClientAnswerItem(BaseModel):
    question: str
    answer: str


class SubmitClientReplyRequest(BaseModel):
    clientName: str = Field(default="Client", max_length=120)
    answers: list[ClientAnswerItem] = Field(default_factory=list)


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def _is_expired(expires_at: str | None) -> bool:
    dt = _parse_iso(expires_at)
    if dt is None:
        return False
    return dt <= _now_utc()


def _supabase_auth_token() -> str:
    return os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip() or settings.SUPABASE_PUBLISHABLE_KEY


def _cache_get(token: str) -> tuple[dict[str, Any], bool] | None:
    now = time.monotonic()
    with _cache_lock:
        entry = _record_cache.get(token)
        if entry is None:
            return None
        ts, record, is_db = entry
        if now - ts > _CACHE_TTL_SECONDS:
            _record_cache.pop(token, None)
            return None
        _record_cache.move_to_end(token)
        return dict(record), is_db


def _cache_set(token: str, record: dict[str, Any], is_db: bool) -> None:
    now = time.monotonic()
    with _cache_lock:
        _record_cache[token] = (now, dict(record), is_db)
        _record_cache.move_to_end(token)
        while len(_record_cache) > _CACHE_MAX_SIZE:
            _record_cache.popitem(last=False)


def _has_valid_options(options: list[list[str]] | None, question_count: int) -> bool:
    if not isinstance(options, list) or len(options) != question_count:
        return False
    for item in options:
        if not isinstance(item, list):
            return False
        clean = [str(opt).strip() for opt in item if str(opt).strip()]
        if len(clean) < 2:
            return False
    return True


def _clean_options(options: list[list[str]]) -> list[list[str]]:
    return [[str(opt).strip() for opt in item if str(opt).strip()][:4] for item in options]


def _instant_smart_options(questions: list[str]) -> list[list[str]]:
    """Deterministic <1ms topic-specific quick-answer chips so link creation & loading never block."""
    results: list[list[str]] = []
    for q in questions:
        lower = q.lower()
        if re.search(r"(payment|gateway|upi|stripe|razorpay|checkout|cod|billing)", lower):
            results.append(["Razorpay (UPI + Cards)", "Stripe (Cards + Wallets)", "Cash on Delivery + UPI", "Both online & offline"])
        elif re.search(r"(shipping|delivery|courier|logistics|fulfillment|track)", lower):
            results.append(["Shiprocket / Delhivery", "Flat-rate pan-India shipping", "Local delivery only", "Self-managed shipping"])
        elif re.search(r"(return|refund|exchange|cancel|policy)", lower):
            results.append(["7-day return / exchange", "No returns on opened items", "Store credit only", "Case-by-case approval"])
        elif re.search(r"(timeline|deadline|launch|date|when|week|month|milestone)", lower):
            results.append(["Within 2 weeks", "3–4 weeks", "1–2 months", "Flexible timeline"])
        elif re.search(r"(budget|cost|price|pricing|fee|estimate)", lower):
            results.append(["Fixed budget cap", "Milestone-based payments", "Open to estimate", "Phased MVP budget"])
        elif re.search(r"(auth|login|sign.?in|role|admin|permission|access)", lower):
            results.append(["Email + OTP login", "Google / Social sign-in", "Admin + standard users", "No login required"])
        elif re.search(r"(variant|sku|catalog|inventory|stock|product|size|scent)", lower):
            results.append(["Size & variant dropdowns", "Separate SKUs per variant", "Simple flat catalog", "Manual stock updates"])
        elif re.search(r"(brand|logo|asset|media|content|copy|image|design|theme)", lower):
            results.append(["We will provide all assets", "Need help creating assets", "Use placeholders for now", "Match existing brand"])
        elif re.search(r"(mobile|ios|android|web|responsive|platform|browser)", lower):
            results.append(["Responsive web app", "Web + mobile PWA", "iOS & Android native", "Desktop-first web"])
        elif re.search(r"(notification|email|sms|whatsapp|alert)", lower):
            results.append(["Email notifications only", "WhatsApp + Email alerts", "SMS + Email alerts", "In-app notifications only"])
        elif re.search(r"(integration|api|crm|erp|webhook|third.?party|sync)", lower):
            results.append(["REST API integration", "CSV import / export for v1", "No external sync in v1", "Defer to phase 2"])
        else:
            results.append(["Include in v1 launch", "Keep simple for v1", "Defer to phase 2", "Not required"])
    return results


def _extract_json_object(raw_text: str) -> dict[str, Any] | None:
    cleaned = re.sub(r"<think>.*?</think>", "", raw_text, flags=re.DOTALL | re.IGNORECASE).strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, flags=re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1)
    else:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end != -1 and end > start:
            cleaned = cleaned[start : end + 1]
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None


async def _call_nim_for_options(
    model: str,
    system_prompt: str,
    user_prompt: str,
    question_count: int,
    max_tokens: int,
) -> list[list[str]] | None:
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                NVIDIA_CHAT_URL,
                headers={
                    "Authorization": f"Bearer {settings.NVIDIA_API_KEY}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": model,
                    "temperature": 0.0,
                    "top_p": 1.0,
                    "seed": 42,
                    "max_tokens": max_tokens,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                },
            )
        if resp.status_code != 200:
            logger.warning("NIM (%s) returned HTTP %s", model, resp.status_code)
            return None

        data = resp.json()
        message = data.get("choices", [{}])[0].get("message", {})
        content = str(message.get("content") or "")
        parsed = _extract_json_object(content)
        if not parsed:
            return None

        raw_options = parsed.get("options")
        if not _has_valid_options(raw_options, question_count):
            return None

        return _clean_options(raw_options)
    except Exception as exc:
        logger.warning("NIM (%s) background options error: %s", model, exc)
        return None


async def _generate_dynamic_question_options(
    title: str,
    problem_statement: str,
    questions: list[str],
) -> list[list[str]] | None:
    """Dynamically generate 3-4 distinct, question-specific answer chips via fast NVIDIA NIM."""
    if not settings.NVIDIA_API_KEY or not questions:
        return None

    numbered = "\n".join(f"{idx + 1}. {q}" for idx, q in enumerate(questions))
    system_prompt = (
        "You are a senior product manager designing a client clarification form.\n"
        "For EACH numbered question, generate 3 to 4 realistic, concrete, direct answer options.\n"
        "STRICT RULES:\n"
        "1. Every question MUST have topic-specific options directly answering what is asked.\n"
        "2. Keep each option concise (3 to 10 words).\n"
        '3. Output ONLY valid JSON: {"options": [["opt1", "opt2", "opt3", "opt4"], ...]}\n'
        f"4. The 'options' array MUST have exactly {len(questions)} inner arrays, one per question in order."
    )
    user_prompt = (
        f"Project Title: {title}\n"
        f"Project Context: {problem_statement[:500]}\n\n"
        f"Client Questions:\n{numbered}\n\n"
        "Return ONLY the JSON object."
    )

    return await _call_nim_for_options(
        FAST_OPTIONS_MODEL, system_prompt, user_prompt, len(questions), max_tokens=700
    )


async def _enrich_options_in_background(
    token: str,
    title: str,
    problem_statement: str,
    questions: list[str],
    is_db: bool,
) -> None:
    """Silently upgrades fallback chips to AI-tailored chips in the background without blocking UX."""
    try:
        generated = await _generate_dynamic_question_options(title, problem_statement, questions)
        if not generated:
            return
        cached = _cache_get(token)
        if cached is not None:
            rec, cached_is_db = cached
            rec["questionOptions"] = generated
            _cache_set(token, rec, cached_is_db)
        if is_db:
            await _db_patch(token, {"question_options": generated})
        else:
            data = _load_fallback()
            if token in data:
                data[token]["questionOptions"] = generated
                _save_fallback(data)
    except Exception as exc:
        logger.debug("Background option enrichment skipped for %s: %s", token, exc)


def _spawn_background_enrichment(
    token: str,
    title: str,
    problem_statement: str,
    questions: list[str],
    is_db: bool,
) -> None:
    try:
        task = asyncio.create_task(
            _enrich_options_in_background(token, title, problem_statement, questions, is_db)
        )
        _background_tasks.add(task)
        task.add_done_callback(_background_tasks.discard)
    except RuntimeError:
        pass


def _build_merged_request(
    original_request: str,
    client_name: str,
    answers: list[dict[str, str]],
) -> str:
    clean_answers = [
        item for item in answers if item.get("question", "").strip() and item.get("answer", "").strip()
    ]
    if not clean_answers:
        return original_request.strip()

    lines = [
        f"--- CLIENT CLARIFICATIONS (from {client_name.strip() or 'Client'}) ---",
    ]
    for idx, item in enumerate(clean_answers, start=1):
        lines.append(f"{idx}. Q: {item['question'].strip()}")
        lines.append(f"   A: {item['answer'].strip()}")
    lines.append("--- END CLIENT CLARIFICATIONS ---")

    base = original_request.strip()
    return f"{base}\n\n" + "\n".join(lines) if base else "\n".join(lines)


def _row_to_record(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "token": row.get("token", ""),
        "briefId": row.get("brief_id"),
        "title": row.get("title") or "Untitled Project Brief",
        "problemStatement": row.get("problem_statement") or "",
        "originalRequest": row.get("original_request") or "",
        "questions": row.get("questions") or [],
        "questionOptions": row.get("question_options"),
        "createdAt": row.get("created_at") or "",
        "expiresAt": row.get("expires_at") or "",
        "status": row.get("status") or "pending",
        "clientName": row.get("client_name") or "",
        "answers": row.get("answers") or [],
        "mergedRequest": row.get("merged_request") or "",
        "submittedAt": row.get("submitted_at"),
        "mergedAt": row.get("merged_at"),
    }


def _record_to_row(record: dict[str, Any]) -> dict[str, Any]:
    return {
        "token": record["token"],
        "brief_id": record.get("briefId"),
        "title": record.get("title", "Untitled Project Brief"),
        "problem_statement": record.get("problemStatement", ""),
        "original_request": record.get("originalRequest", ""),
        "questions": record.get("questions", []),
        "question_options": record.get("questionOptions"),
        "created_at": record["createdAt"],
        "expires_at": record["expiresAt"],
        "status": record.get("status", "pending"),
        "client_name": record.get("clientName", ""),
        "answers": record.get("answers", []),
        "merged_request": record.get("mergedRequest", ""),
        "submitted_at": record.get("submittedAt"),
        "merged_at": record.get("mergedAt"),
    }


def _public_view(record: dict[str, Any]) -> dict[str, Any]:
    """Safe client-facing payload (omits internal brief notes/originalRequest)."""
    questions = record.get("questions") or []
    options = record.get("questionOptions")
    if not _has_valid_options(options, len(questions)):
        options = _instant_smart_options(questions)

    return {
        "token": record["token"],
        "title": record["title"],
        "problemStatement": record["problemStatement"],
        "questions": questions,
        "questionOptions": options,
        "createdAt": record["createdAt"],
        "expiresAt": record["expiresAt"],
        "status": "expired" if _is_expired(record.get("expiresAt")) and record.get("status") == "pending" else record["status"],
        "clientName": record.get("clientName") or "",
        "answers": record.get("answers") or [],
        "submittedAt": record.get("submittedAt"),
    }


def _load_fallback() -> dict[str, dict[str, Any]]:
    with _file_lock:
        if not _FALLBACK_FILE.exists():
            return {}
        try:
            data = json.loads(_FALLBACK_FILE.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except (OSError, json.JSONDecodeError) as exc:
            logger.warning("Could not read fallback client links file: %s", exc)
            return {}


def _save_fallback(data: dict[str, dict[str, Any]]) -> None:
    with _file_lock:
        _FALLBACK_FILE.write_text(json.dumps(data, indent=2), encoding="utf-8")


async def _db_insert(record: dict[str, Any]) -> bool:
    headers = rest_headers(_supabase_auth_token(), prefer="return=minimal")
    try:
        async with create_client() as client:
            resp = await client.post(
                rest_url(TABLE_NAME),
                headers=headers,
                json=_record_to_row(record),
                timeout=4.0,
            )
        return 200 <= resp.status_code < 300
    except Exception as exc:
        logger.warning("Supabase insert failed for client link, using local fallback: %s", exc)
        return False


async def _db_get(token: str) -> dict[str, Any] | None:
    headers = rest_headers(_supabase_auth_token())
    try:
        async with create_client() as client:
            resp = await client.get(
                rest_url(TABLE_NAME),
                headers=headers,
                params={"token": f"eq.{token}", "select": "*", "limit": "1"},
                timeout=4.0,
            )
        if resp.status_code == 200:
            rows = resp.json()
            if isinstance(rows, list) and rows:
                return _row_to_record(rows[0])
            return None
    except Exception as exc:
        logger.warning("Supabase read failed for token %s: %s", token, exc)
    return None


async def _db_patch(token: str, patch_fields: dict[str, Any]) -> dict[str, Any] | None:
    headers = rest_headers(_supabase_auth_token(), prefer="return=representation")
    try:
        async with create_client() as client:
            resp = await client.patch(
                rest_url(TABLE_NAME),
                headers=headers,
                params={"token": f"eq.{token}"},
                json=patch_fields,
                timeout=4.0,
            )
        if resp.status_code == 200:
            rows = resp.json()
            if isinstance(rows, list) and rows:
                return _row_to_record(rows[0])
    except Exception as exc:
        logger.warning("Supabase patch failed for token %s: %s", token, exc)
    return None


async def _fetch_record_or_404(token: str, *, bypass_cache: bool = False) -> tuple[dict[str, Any], bool]:
    if not bypass_cache:
        cached = _cache_get(token)
        if cached is not None:
            return cached

    record = await _db_get(token)
    if record is not None:
        _cache_set(token, record, True)
        return record, True

    fallback = _load_fallback()
    if token in fallback:
        _cache_set(token, fallback[token], False)
        return fallback[token], False

    raise HTTPException(status_code=404, detail="This client reply link was not found or has expired.")


@router.post("")
async def create_client_link(payload: CreateClientLinkRequest) -> dict[str, Any]:
    clean_questions = [q.strip() for q in payload.questions if q and q.strip()]
    if not clean_questions:
        raise HTTPException(status_code=400, detail="Add at least one client question before generating a link.")

    clean_title = payload.title.strip() or "Untitled Project Brief"
    clean_problem = payload.problemStatement.strip()

    # Instant options: reuse frontend's already-generated options immediately, or generate smart <1ms chips
    provided_valid = _has_valid_options(payload.questionOptions, len(clean_questions))
    resolved_options = (
        _clean_options(payload.questionOptions)  # type: ignore[arg-type]
        if provided_valid
        else _instant_smart_options(clean_questions)
    )

    token = secrets.token_urlsafe(18)
    now = _now_utc()
    expires = now + timedelta(days=LINK_TTL_DAYS)

    record: dict[str, Any] = {
        "token": token,
        "briefId": payload.briefId,
        "title": clean_title,
        "problemStatement": clean_problem,
        "originalRequest": payload.originalRequest.strip(),
        "questions": clean_questions,
        "questionOptions": resolved_options,
        "createdAt": now.isoformat(),
        "expiresAt": expires.isoformat(),
        "status": "pending",
        "clientName": "",
        "answers": [],
        "mergedRequest": "",
        "submittedAt": None,
        "mergedAt": None,
    }

    _cache_set(token, record, False)
    data = _load_fallback()
    data[token] = record
    _save_fallback(data)

    async def _persist_to_supabase(tok: str, rec: dict[str, Any]) -> None:
        ok = await _db_insert(rec)
        if ok:
            _cache_set(tok, rec, True)

    persist_task = asyncio.create_task(_persist_to_supabase(token, dict(record)))
    _background_tasks.add(persist_task)
    persist_task.add_done_callback(_background_tasks.discard)

    # If the frontend did not already supply tailored options, silently enrich them via NIM in the background
    stored_in_db = False
    # If the frontend did not already supply tailored options, silently enrich them via NIM in the background
    if not provided_valid:
       _spawn_background_enrichment(token, clean_title, clean_problem, clean_questions, stored_in_db)

    return {"link": record, "storage": "supabase" if stored_in_db else "local_fallback"}

@router.get("/{token}")
async def get_client_link_public(token: str) -> dict[str, Any]:
    record, _ = await _fetch_record_or_404(token)
    if _is_expired(record.get("expiresAt")):
        raise HTTPException(status_code=410, detail="This client reply link has expired (7-day limit).")

    # Never block page load on AI — _public_view guarantees instant options
    return {"link": _public_view(record)}


@router.post("/{token}/submit")
async def submit_client_reply(token: str, payload: SubmitClientReplyRequest) -> dict[str, Any]:
    record, is_db = await _fetch_record_or_404(token)
    if _is_expired(record.get("expiresAt")):
        raise HTTPException(status_code=410, detail="This client reply link has expired (7-day limit).")

    clean_name = payload.clientName.strip() or "Client"
    clean_answers = [
        {"question": item.question.strip(), "answer": item.answer.strip()}
        for item in payload.answers
        if item.question.strip() and item.answer.strip()
    ]
    if not clean_answers:
        raise HTTPException(status_code=400, detail="Please answer at least one question before submitting.")

    submitted_at = _now_utc().isoformat()
    merged_request = _build_merged_request(record.get("originalRequest", ""), clean_name, clean_answers)

    if is_db:
        updated = await _db_patch(
            token,
            {
                "status": "submitted",
                "client_name": clean_name,
                "answers": clean_answers,
                "merged_request": merged_request,
                "submitted_at": submitted_at,
            },
        )
        if updated is not None:
            record = updated
        else:
            record.update(
                {
                    "status": "submitted",
                    "clientName": clean_name,
                    "answers": clean_answers,
                    "mergedRequest": merged_request,
                    "submittedAt": submitted_at,
                }
            )
    else:
        record.update(
            {
                "status": "submitted",
                "clientName": clean_name,
                "answers": clean_answers,
                "mergedRequest": merged_request,
                "submittedAt": submitted_at,
            }
        )
        data = _load_fallback()
        data[token] = record
        _save_fallback(data)

    _cache_set(token, record, is_db)
    return {"link": _public_view(record), "mergedRequest": merged_request}


@router.get("/{token}/status")
async def get_client_link_status(token: str) -> dict[str, Any]:
    # Check DB when polling so cross-instance submissions are always picked up
    record, _ = await _fetch_record_or_404(token, bypass_cache=True)
    if _is_expired(record.get("expiresAt")) and record.get("status") == "pending":
        record["status"] = "expired"
    return {"link": record}


@router.post("/{token}/mark-merged")
async def mark_client_link_merged(token: str) -> dict[str, Any]:
    record, is_db = await _fetch_record_or_404(token)
    merged_at = _now_utc().isoformat()

    if is_db:
        updated = await _db_patch(token, {"status": "merged", "merged_at": merged_at})
        if updated is not None:
            record = updated
        else:
            record["status"] = "merged"
            record["mergedAt"] = merged_at
    else:
        record["status"] = "merged"
        record["mergedAt"] = merged_at
        data = _load_fallback()
        data[token] = record
        _save_fallback(data)

    _cache_set(token, record, is_db)
    return {"link": record}
