import asyncio
import httpx
from app.config import settings

_RETRYABLE_ERRORS = (
    httpx.ReadTimeout,
    httpx.ConnectTimeout,
    httpx.ReadError,
    httpx.RemoteProtocolError,
    httpx.ConnectError,
)


class _RetryingAsyncClient(httpx.AsyncClient):
    async def request(self, method: str, url, **kwargs) -> httpx.Response:
        max_attempts = 3 if method.upper() == "GET" else 1
        last_exc: Exception | None = None

        for attempt in range(1, max_attempts + 1):
            try:
                return await super().request(method, url, **kwargs)
            except _RETRYABLE_ERRORS as exc:
                last_exc = exc
                if attempt >= max_attempts:
                    raise
                await asyncio.sleep(0.4 * attempt)

        assert last_exc is not None
        raise last_exc


_shared_client: _RetryingAsyncClient | None = None


def _get_shared_client() -> _RetryingAsyncClient:
    global _shared_client
    if _shared_client is None or _shared_client.is_closed:
        _shared_client = _RetryingAsyncClient(
            timeout=httpx.Timeout(connect=15.0, read=45.0, write=30.0, pool=15.0),
            limits=httpx.Limits(
                max_connections=40,
                max_keepalive_connections=20,
                keepalive_expiry=20.0,
            ),
        )
    return _shared_client


class _PooledClientContext:
    def __init__(self, client: _RetryingAsyncClient) -> None:
        self._client = client

    async def __aenter__(self) -> _RetryingAsyncClient:
        return self._client

    async def __aexit__(self, exc_type, exc, tb) -> None:
        # Keep the shared connection pool open across requests.
        return None


def rest_headers(access_token: str, prefer: str | None = None) -> dict[str, str]:
    headers = {
        "apikey": settings.SUPABASE_PUBLISHABLE_KEY,
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    return headers


def rest_url(table: str) -> str:
    return f"{settings.SUPABASE_URL}/rest/v1/{table}"


def create_client() -> _PooledClientContext:
    return _PooledClientContext(_get_shared_client())