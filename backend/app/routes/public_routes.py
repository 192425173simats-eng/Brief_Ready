import json
import logging
from pathlib import Path
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from app.services import brief_service
from app.services.rate_limit import check_rate_limit, get_client_ip

logger = logging.getLogger("briefready.public_routes")

router = APIRouter(prefix="/api/public", tags=["public"])

# Best-effort local persistence (in-memory set remains authoritative during container lifetime)
TRIAL_STORE_PATH = Path(__file__).resolve().parents[2] / ".guest_trials.json"


class PublicAnalyzeBody(BaseModel):
    originalRequest: str = Field(min_length=3, max_length=12000)
    guestId: str | None = Field(default=None, max_length=120)


def _load_used() -> set[str]:
    if not TRIAL_STORE_PATH.exists():
        return set()
    try:
        data = json.loads(TRIAL_STORE_PATH.read_text(encoding="utf-8"))
        return {str(x).strip().lower() for x in data if isinstance(x, str)}
    except (OSError, json.JSONDecodeError) as exc:
        logger.warning("Could not load guest trial store %s: %s", TRIAL_STORE_PATH, exc)
        return set()


def _save_used(entries: set[str]) -> None:
    try:
        TRIAL_STORE_PATH.write_text(json.dumps(sorted(entries), indent=2), encoding="utf-8")
    except OSError as exc:
        logger.warning("Could not persist guest trial store %s: %s", TRIAL_STORE_PATH, exc)


_used_guests: set[str] = _load_used()


@router.post("/analyze")
async def public_analyze(body: PublicAnalyzeBody, request: Request):
    check_rate_limit(request, bucket="public-analyze", max_requests=5, window_seconds=600)

    ip = get_client_ip(request)
    ip_key = f"ip:{ip}"
    guest_key = (body.guestId or "").strip().lower()

    if ip_key in _used_guests or (guest_key and guest_key in _used_guests):
        raise HTTPException(
            status_code=403,
            detail="You have already used your 1 free guest analysis. Please continue in Guest Workspace or sign in to analyze more requests.",
        )

    analysis = await brief_service.analyze_request(body.originalRequest)

    _used_guests.add(ip_key)
    if guest_key:
        _used_guests.add(guest_key)
    _save_used(_used_guests)

    state = "Needs client input" if len(analysis.questions) > 0 else "Ready"
    return {"analysis": analysis.model_dump(), "state": state, "originalRequest": body.originalRequest}