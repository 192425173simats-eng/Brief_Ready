import os
import time
from app.repositories.supabase_client import create_client, rest_headers, rest_url
from app.services.encryption_service import unwrap_user_data_key, wrap_user_data_key

KEY_CACHE_TTL_SEC = 300.0
MAX_CACHED_KEYS = 500
_key_cache: dict[tuple[str, int | str], tuple[bytes, int, float]] = {}


def _get_cached_key(user_id: str, requested_version: int | None) -> tuple[bytes, int] | None:
    cache_key = (user_id, requested_version if requested_version is not None else "latest")
    entry = _key_cache.get(cache_key)
    if not entry:
        return None
    key_bytes, version, expires_at = entry
    if expires_at <= time.monotonic():
        _key_cache.pop(cache_key, None)
        return None
    return key_bytes, version


def _store_cached_key(user_id: str, key_bytes: bytes, version: int, is_latest: bool) -> None:
    if len(_key_cache) >= MAX_CACHED_KEYS:
        _key_cache.pop(next(iter(_key_cache)))
    expires_at = time.monotonic() + KEY_CACHE_TTL_SEC
    _key_cache[(user_id, version)] = (key_bytes, version, expires_at)
    if is_latest:
        _key_cache[(user_id, "latest")] = (key_bytes, version, expires_at)


def _unwrap_row(row: dict) -> bytes:
    wrapped = {
        "nonce": row["wrapped_key_nonce"],
        "ciphertext": row["wrapped_key_ciphertext"],
        "authTag": row["wrapped_key_auth_tag"],
    }
    return unwrap_user_data_key(wrapped, row["user_id"], int(row["key_version"]), row["wrapping_key_version"])


async def _read_user_key(access_token: str, user_id: str, requested_version: int | None = None) -> dict | None:
    params: dict[str, str] = {
        "select": "user_id,key_version,wrapping_key_version,wrapped_key_nonce,wrapped_key_ciphertext,wrapped_key_auth_tag",
        "user_id": f"eq.{user_id}",
        "limit": "1",
    }
    if requested_version is not None:
        params["key_version"] = f"eq.{requested_version}"
    else:
        params["order"] = "key_version.desc"

    async with create_client() as client:
        resp = await client.get(rest_url("user_encryption_keys"), headers=rest_headers(access_token), params=params)

    if resp.status_code != 200:
        raise RuntimeError("The user's encryption key could not be loaded. Check migrations 002 and 003.")
    rows = resp.json()
    return rows[0] if rows else None


async def get_user_data_key(access_token: str, user_id: str, requested_version: int | None = None) -> tuple[bytes, int]:
    cached = _get_cached_key(user_id, requested_version)
    if cached is not None:
        return cached

    existing = await _read_user_key(access_token, user_id, requested_version)
    if existing:
        key_bytes = _unwrap_row(existing)
        version = int(existing["key_version"])
        _store_cached_key(user_id, key_bytes, version, is_latest=(requested_version is None))
        return key_bytes, version

    if requested_version is not None:
        raise RuntimeError(f"The user's encryption key version {requested_version} is missing.")

    key = os.urandom(32)
    version = 1
    wrapped = wrap_user_data_key(key, user_id, version)

    async with create_client() as client:
        resp = await client.post(
            rest_url("user_encryption_keys"),
            headers=rest_headers(access_token, prefer="return=minimal"),
            json={
                "user_id": user_id,
                "key_version": version,
                "wrapping_key_version": wrapped["wrappingKeyVersion"],
                "wrapped_key_nonce": wrapped["nonce"],
                "wrapped_key_ciphertext": wrapped["ciphertext"],
                "wrapped_key_auth_tag": wrapped["authTag"],
            },
        )

    if resp.status_code not in (200, 201, 204):
        created_by_other = await _read_user_key(access_token, user_id)
        if created_by_other:
            key_bytes = _unwrap_row(created_by_other)
            ver = int(created_by_other["key_version"])
            _store_cached_key(user_id, key_bytes, ver, is_latest=True)
            return key_bytes, ver
        raise RuntimeError("The user's encryption key could not be created.")

    _store_cached_key(user_id, key, version, is_latest=True)
    return key, version