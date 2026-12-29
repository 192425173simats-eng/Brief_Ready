import base64
import json
import os
from dotenv import load_dotenv

load_dotenv()


def _parse_origins(raw: str) -> list[str]:
    origins = [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    return origins or ["http://localhost:5173"]


def _parse_master_keys(raw: str, active_version: str) -> dict[str, bytes]:
    if not raw:
        raise RuntimeError("Set DATA_ENCRYPTION_MASTER_KEYS in backend/.env.")
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"DATA_ENCRYPTION_MASTER_KEYS must be valid JSON: {exc}") from exc

    if not isinstance(parsed, dict):
        raise RuntimeError("DATA_ENCRYPTION_MASTER_KEYS must be a JSON object mapping versions to base64 keys.")

    if active_version not in parsed:
        raise RuntimeError(f"DATA_ENCRYPTION_ACTIVE_KEY_VERSION '{active_version}' is missing from DATA_ENCRYPTION_MASTER_KEYS.")

    decoded: dict[str, bytes] = {}
    for version, encoded in parsed.items():
        key_bytes = base64.b64decode(str(encoded))
        if len(key_bytes) != 32:
            raise RuntimeError(f"The encryption master key for version '{version}' must decode to exactly 32 bytes.")
        decoded[str(version)] = key_bytes
    return decoded


class Settings:
    def __init__(self) -> None:
        self.PORT: int = int(os.getenv("PORT", "4000"))
        self.CLIENT_ORIGINS: list[str] = _parse_origins(os.getenv("CLIENT_ORIGIN", "http://localhost:5173"))

        self.SUPABASE_URL: str = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
        self.SUPABASE_PUBLISHABLE_KEY: str = (
            os.getenv("SUPABASE_PUBLISHABLE_KEY", "").strip()
            or os.getenv("SUPABASE_ANON_KEY", "").strip()
        )
        if not self.SUPABASE_URL:
            raise RuntimeError("Set SUPABASE_URL in backend/.env.")
        if not self.SUPABASE_PUBLISHABLE_KEY:
            raise RuntimeError("Set SUPABASE_PUBLISHABLE_KEY (or SUPABASE_ANON_KEY) in backend/.env.")

        self.DATA_ENCRYPTION_ACTIVE_KEY_VERSION: str = os.getenv("DATA_ENCRYPTION_ACTIVE_KEY_VERSION", "v1").strip() or "v1"
        self.DATA_ENCRYPTION_MASTER_KEYS: dict[str, bytes] = _parse_master_keys(
            os.getenv("DATA_ENCRYPTION_MASTER_KEYS", "").strip(),
            self.DATA_ENCRYPTION_ACTIVE_KEY_VERSION,
        )

        self.NVIDIA_API_KEY: str = os.getenv("NVIDIA_API_KEY", "").strip()
        self.NVIDIA_MODEL: str = os.getenv("NVIDIA_MODEL", "meta/llama-3.3-70b-instruct").strip() or "meta/llama-3.3-70b-instruct"


settings = Settings()
