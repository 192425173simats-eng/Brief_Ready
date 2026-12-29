import json
import os
from typing import Any
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from app.config import settings

NONCE_BYTES = 12
AUTH_TAG_BYTES = 16
KEY_BYTES = 32


def to_postgres_bytea(value: bytes) -> str:
    return "\\x" + value.hex()


def from_postgres_bytea(value: str | bytes) -> bytes:
    if isinstance(value, bytes):
        return value
    if not value.startswith("\\x") or len(value) % 2 != 0:
        raise ValueError("The database returned an invalid encrypted byte value.")
    return bytes.fromhex(value[2:])


def _assert_data_key(key: bytes) -> None:
    if len(key) != KEY_BYTES:
        raise ValueError("A user data key must be exactly 32 bytes.")


def encrypt_bytes(plaintext: bytes, key: bytes, aad: str) -> dict[str, str]:
    _assert_data_key(key)
    nonce = os.urandom(NONCE_BYTES)
    aes = AESGCM(key)
    combined = aes.encrypt(nonce, plaintext, aad.encode("utf-8"))
    ciphertext = combined[:-AUTH_TAG_BYTES]
    auth_tag = combined[-AUTH_TAG_BYTES:]
    return {
        "ciphertext": to_postgres_bytea(ciphertext),
        "nonce": to_postgres_bytea(nonce),
        "authTag": to_postgres_bytea(auth_tag),
    }


def decrypt_bytes(value: dict[str, str], key: bytes, aad: str) -> bytes:
    _assert_data_key(key)
    nonce = from_postgres_bytea(value["nonce"])
    auth_tag = from_postgres_bytea(value["authTag"])
    ciphertext = from_postgres_bytea(value["ciphertext"])
    if len(nonce) != NONCE_BYTES or len(auth_tag) != AUTH_TAG_BYTES:
        raise ValueError("The encrypted value has an invalid nonce or authentication tag.")
    aes = AESGCM(key)
    return aes.decrypt(nonce, ciphertext + auth_tag, aad.encode("utf-8"))


def encrypt_text(value: str, key: bytes, aad: str) -> dict[str, str]:
    return encrypt_bytes(value.encode("utf-8"), key, aad)


def decrypt_text(value: dict[str, str], key: bytes, aad: str) -> str:
    return decrypt_bytes(value, key, aad).decode("utf-8")


def encrypt_json(value: Any, key: bytes, aad: str) -> dict[str, str]:
    return encrypt_text(json.dumps(value, separators=(",", ":")), key, aad)


def decrypt_json(value: dict[str, str], key: bytes, aad: str) -> Any:
    return json.loads(decrypt_text(value, key, aad))


def wrap_user_data_key(data_key: bytes, user_id: str, key_version: int) -> dict[str, str]:
    _assert_data_key(data_key)
    wrapping_version = settings.DATA_ENCRYPTION_ACTIVE_KEY_VERSION
    wrapping_key = settings.DATA_ENCRYPTION_MASTER_KEYS.get(wrapping_version)
    if not wrapping_key:
        raise RuntimeError(f"The active wrapping key version '{wrapping_version}' is not configured.")
    aad = f"brief-ready:dek:v1:{user_id}:{key_version}:{wrapping_version}"
    encrypted = encrypt_bytes(data_key, wrapping_key, aad)
    return {**encrypted, "wrappingKeyVersion": wrapping_version}


def unwrap_user_data_key(
    wrapped: dict[str, str],
    user_id: str,
    key_version: int,
    wrapping_key_version: str,
) -> bytes:
    wrapping_key = settings.DATA_ENCRYPTION_MASTER_KEYS.get(wrapping_key_version)
    if not wrapping_key:
        raise RuntimeError(f"The required wrapping key version '{wrapping_key_version}' is not configured.")
    aad = f"brief-ready:dek:v1:{user_id}:{key_version}:{wrapping_key_version}"
    data_key = decrypt_bytes(wrapped, wrapping_key, aad)
    _assert_data_key(data_key)
    return data_key
