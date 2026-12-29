import re
from app.schemas import BriefAnalysis

_NEGATION_PATTERN = re.compile(
    r"\b("
    r"not|no|never|without|exclude|excluding|excluded|skip|skipping|"
    r"avoid|omit|omitting|don't|dont|do not|doesn't|doesnt|does not|"
    r"won't|wont|will not|can't|cant|cannot|shouldn't|should not|"
    r"out of scope|not needed|not required|no need for"
    r")\b",
    re.IGNORECASE,
)

_DISCOVERY_FALLBACK_QUESTIONS = [
    "What product, website, or software are you looking to build?",
    "Who are the target users and what core problem should this project solve?",
    "What are the must-have features or deliverables for version 1?",
    "What is your target launch timeline and approximate budget range?",
]


def _normalize(text: str) -> str:
    return re.sub(r"[^a-z0-9\s]", " ", text.lower()).strip()


def _collapse(text: str) -> str:
    return re.sub(r"\s+", " ", _normalize(text))


def _split_clauses(text: str) -> list[str]:
    parts = re.split(r"[.!?\n;]+", text)
    return [part.strip() for part in parts if part.strip()]


def _find_matching_clause(original_request: str, evidence: str) -> str | None:
    norm_ev = _collapse(evidence)
    if not norm_ev:
        return None

    clauses = _split_clauses(original_request)
    for clause in clauses:
        if norm_ev in _collapse(clause):
            return clause

    words = [w for w in norm_ev.split() if len(w) > 3]
    if not words:
        return None

    best_clause = None
    best_score = 0.0
    for clause in clauses:
        norm_clause = _collapse(clause)
        score = sum(1 for w in words if w in norm_clause) / len(words)
        if score >= 0.7 and score > best_score:
            best_score = score
            best_clause = clause
    return best_clause


def _has_negation_mismatch(original_request: str, evidence: str, label: str, detail: str) -> bool:
    """
    Detect when the source clause negates/excludes a feature (e.g. 'we do NOT want a mobile app')
    while the extracted requirement states it positively without acknowledging the exclusion.
    """
    clause = _find_matching_clause(original_request, evidence)
    if not clause:
        return False

    source_is_negated = bool(_NEGATION_PATTERN.search(clause))
    if not source_is_negated:
        return False

    req_text = f"{label} {detail}"
    req_acknowledges_negation = bool(_NEGATION_PATTERN.search(req_text))
    return not req_acknowledges_negation


def verify_evidence(original_request: str, evidence: str | None) -> str | None:
    if not evidence:
        return None
    cleaned = evidence.strip().strip('"\'“”')
    if not cleaned:
        return None
    norm_req = _collapse(original_request)
    norm_ev = _collapse(cleaned)
    if norm_ev and norm_ev in norm_req:
        return cleaned
    words = [w for w in norm_ev.split() if len(w) > 3]
    if words and sum(1 for w in words if w in norm_req) / len(words) >= 0.7:
        return cleaned
    return None


def verify_analysis(original_request: str, analysis: BriefAnalysis) -> BriefAnalysis:
    verified_requirements = []
    extra_questions: list[str] = []

    for req in analysis.requirements:
        evidence = verify_evidence(original_request, req.evidence)
        if evidence and _has_negation_mismatch(original_request, evidence, req.label, req.detail):
            updated_detail = (
                f"{req.detail.rstrip('.')} — Note: source wording includes a negation/exclusion; "
                f"confirm whether this item is in scope or excluded."
            )
            verified_requirements.append(
                req.model_copy(
                    update={
                        "status": "Unclear",
                        "evidence": evidence,
                        "detail": updated_detail,
                    }
                )
            )
            extra_questions.append(
                f"Your message appears to exclude or negate '{req.label}' — should it be left out of scope?"
            )
        else:
            verified_requirements.append(req.model_copy(update={"evidence": evidence}))

    confirmed_count = sum(1 for r in verified_requirements if r.status == "Confirmed")
    verified_evidence_count = sum(1 for r in verified_requirements if r.evidence)
    word_count = len(_collapse(original_request).split())
    is_non_project_input = (
        len(verified_requirements) == 0
        or (confirmed_count == 0 and verified_evidence_count == 0)
        or (confirmed_count == 0 and word_count < 6)
    )

    has_gaps = is_non_project_input or any(
        r.status in ("Unclear", "Missing") for r in verified_requirements
    )

    if not has_gaps and len(verified_requirements) > 0:
        final_questions: list[str] = []
    else:
        final_questions = list(analysis.questions)
        for q in extra_questions:
            if q not in final_questions:
                final_questions.insert(0, q)
        if is_non_project_input and len(final_questions) < 3:
            for q in _DISCOVERY_FALLBACK_QUESTIONS:
                if q not in final_questions:
                    final_questions.append(q)
        elif not final_questions:
            final_questions = [
                f"Could you clarify the details for: {r.label}?"
                for r in verified_requirements
                if r.status in ("Unclear", "Missing")
            ][:5]

    return analysis.model_copy(
        update={
            "requirements": verified_requirements,
            "questions": final_questions,
        }
    )