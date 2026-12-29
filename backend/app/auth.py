import hashlib
import time
from fastapi import Header, HTTPException
from app.config import settings
from app.repositories.supabase_client import create_client

AUTH_CACHE_TTL_SEC = 60.0
MAX_CACHED_TOKENS = 500
_auth_cache: dict[str, tuple[dict[str, str], float]] = {}


def _token_key(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


async def get_current_user(authorization: str | None = Header(default=None)) -> dict[str, str]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Sign in to continue.")

    token = authorization[7:].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Sign in to continue.")

    cache_key = _token_key(token)
    now = time.monotonic()
    cached = _auth_cache.get(cache_key)
    if cached and cached[1] > now:
        return cached[0]

    try:
        async with create_client() as client:
            resp = await client.get(
                f"{settings.SUPABASE_URL}/auth/v1/user",
                headers={
                    "Authorization": f"Bearer {token}",
                    "apikey": settings.SUPABASE_PUBLISHABLE_KEY,
                },
            )
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Couldn’t verify your session. Please sign in again.") from exc

    if resp.status_code != 200:
        _auth_cache.pop(cache_key, None)
        raise HTTPException(status_code=401, detail="Your session is invalid or expired. Please sign in again.")

    data = resp.json()
    user_id = data.get("id")
    if not user_id:
        raise HTTPException(status_code=401, detail="Your session is invalid or expired. Please sign in again.")

    user = {
        "userId": str(user_id),
        "userEmail": str(data.get("email") or ""),
        "accessToken": token,
    }
    if len(_auth_cache) >= MAX_CACHED_TOKENS:
        _auth_cache.pop(next(iter(_auth_cache)))
    _auth_cache[cache_key] = (user, now + AUTH_CACHE_TTL_SEC)
    return user