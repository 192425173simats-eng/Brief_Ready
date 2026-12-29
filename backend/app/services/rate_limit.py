import ipaddress
import time
from collections import defaultdict, deque
from threading import Lock
from fastapi import HTTPException, Request

_lock = Lock()
_buckets: dict[str, deque[float]] = defaultdict(deque)


def _is_valid_ip(value: str) -> bool:
    try:
        ipaddress.ip_address(value)
        return True
    except ValueError:
        return False


def get_client_ip(request: Request) -> str:
    """Resolve client IP behind reverse proxies (Render/Vercel) without trusting spoofed left-most XFF entries."""
    forwarded = request.headers.get("x-forwarded-for", "").strip()
    if forwarded:
        candidates = [part.strip() for part in forwarded.split(",") if part.strip()]
        for candidate in reversed(candidates):
            if _is_valid_ip(candidate):
                return candidate
    real_ip = request.headers.get("x-real-ip", "").strip()
    if real_ip and _is_valid_ip(real_ip):
        return real_ip
    return request.client.host if request.client and request.client.host else "unknown"


def check_rate_limit(
    request: Request,
    bucket: str,
    max_requests: int = 15,
    window_seconds: int = 600,
    subject_id: str | None = None,
) -> None:
    """Sliding-window in-memory IP (+ optional user) rate limiter for AI and file-upload endpoints."""
    ip = get_client_ip(request)
    keys = [f"{bucket}:ip:{ip}"]
    if subject_id:
        keys.append(f"{bucket}:user:{subject_id}")

    now = time.monotonic()
    cutoff = now - window_seconds

    with _lock:
        for key in keys:
            timestamps = _buckets[key]
            while timestamps and timestamps[0] <= cutoff:
                timestamps.popleft()

            if len(timestamps) >= max_requests:
                retry_after = max(1, int(timestamps[0] + window_seconds - now))
                raise HTTPException(
                    status_code=429,
                    detail=f"Too many analysis requests from this network. Please wait {retry_after} seconds and try again.",
                )

        for key in keys:
            _buckets[key].append(now)


def reset_rate_limits() -> None:
    """Clear in-memory buckets (used by automated tests)."""
    with _lock:
        _buckets.clear()