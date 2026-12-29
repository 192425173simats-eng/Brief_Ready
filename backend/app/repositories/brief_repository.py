import uuid
from datetime import datetime, timezone
from app.repositories.supabase_client import create_client, rest_headers, rest_url
from app.repositories.user_key_repository import get_user_data_key
from app.schemas import Brief, BriefAnalysis, BriefPayload
from app.services.encryption_service import decrypt_json, encrypt_json

SELECT_COLS = "id,user_id,encrypted_payload,encryption_nonce,encryption_auth_tag,encryption_key_version,created_at,updated_at"


def _aad_for_brief(user_id: str, brief_id: str, key_version: int) -> str:
    return f"brief-ready:brief:v1:{user_id}:{brief_id}:{key_version}"


def _to_payload(original_request: str, analysis: BriefAnalysis, history_conversation_id: str | None = None) -> dict:
    data = {
        **analysis.model_dump(),
        "originalRequest": original_request,
        "state": "Needs client input" if len(analysis.questions) > 0 else "Ready",
    }
    if history_conversation_id:
        data["historyConversationId"] = history_conversation_id
    return BriefPayload.model_validate(data).model_dump(exclude_none=False)


async def _row_to_brief(access_token: str, row: dict) -> Brief:
    key, _ = await get_user_data_key(access_token, row["user_id"], int(row["encryption_key_version"]))
    encrypted = {
        "ciphertext": row["encrypted_payload"],
        "nonce": row["encryption_nonce"],
        "authTag": row["encryption_auth_tag"],
    }
    payload_dict = decrypt_json(encrypted, key, _aad_for_brief(row["user_id"], row["id"], int(row["encryption_key_version"])))
    payload = BriefPayload.model_validate(payload_dict)
    return Brief(
        **payload.model_dump(),
        id=row["id"],
        createdAt=row["created_at"],
        updatedAt=row["updated_at"],
    )


async def list_briefs(user_id: str, access_token: str) -> list[Brief]:
    async with create_client() as client:
        resp = await client.get(
            rest_url("briefs"),
            headers=rest_headers(access_token),
            params={"select": SELECT_COLS, "user_id": f"eq.{user_id}", "order": "updated_at.desc", "limit": "100"},
        )
    if resp.status_code != 200:
        raise RuntimeError("Failed to list encrypted briefs from Supabase.")
    return [await _row_to_brief(access_token, row) for row in resp.json()]


async def get_brief(user_id: str, access_token: str, brief_id: str) -> Brief | None:
    async with create_client() as client:
        resp = await client.get(
            rest_url("briefs"),
            headers=rest_headers(access_token),
            params={"select": SELECT_COLS, "user_id": f"eq.{user_id}", "id": f"eq.{brief_id}", "limit": "1"},
        )
    if resp.status_code != 200:
        raise RuntimeError("Failed to read encrypted brief from Supabase.")
    rows = resp.json()
    return await _row_to_brief(access_token, rows[0]) if rows else None


async def create_brief(
    user_id: str,
    access_token: str,
    original_request: str,
    analysis: BriefAnalysis,
    history_conversation_id: str | None = None,
) -> Brief:
    key, version = await get_user_data_key(access_token, user_id)
    brief_id = str(uuid.uuid4())
    payload = _to_payload(original_request, analysis, history_conversation_id)
    encrypted = encrypt_json(payload, key, _aad_for_brief(user_id, brief_id, version))

    async with create_client() as client:
        resp = await client.post(
            rest_url("briefs"),
            headers=rest_headers(access_token, prefer="return=representation"),
            params={"select": SELECT_COLS},
            json={
                "id": brief_id,
                "user_id": user_id,
                "encrypted_payload": encrypted["ciphertext"],
                "encryption_nonce": encrypted["nonce"],
                "encryption_auth_tag": encrypted["authTag"],
                "encryption_key_version": version,
            },
        )
    if resp.status_code not in (200, 201):
        raise RuntimeError("Failed to create encrypted brief in Supabase.")
    rows = resp.json()
    return await _row_to_brief(access_token, rows[0])


async def update_brief(
    user_id: str,
    access_token: str,
    brief_id: str,
    original_request: str,
    analysis: BriefAnalysis,
    history_conversation_id: str | None = None,
) -> Brief | None:
    existing = await get_brief(user_id, access_token, brief_id)
    if not existing:
        return None

    key, version = await get_user_data_key(access_token, user_id)
    payload = _to_payload(original_request, analysis, history_conversation_id or existing.historyConversationId)
    encrypted = encrypt_json(payload, key, _aad_for_brief(user_id, brief_id, version))
    now = datetime.now(timezone.utc).isoformat()

    async with create_client() as client:
        resp = await client.patch(
            rest_url("briefs"),
            headers=rest_headers(access_token, prefer="return=representation"),
            params={"select": SELECT_COLS, "user_id": f"eq.{user_id}", "id": f"eq.{brief_id}"},
            json={
                "encrypted_payload": encrypted["ciphertext"],
                "encryption_nonce": encrypted["nonce"],
                "encryption_auth_tag": encrypted["authTag"],
                "encryption_key_version": version,
                "updated_at": now,
            },
        )
    if resp.status_code != 200:
        raise RuntimeError("Failed to update encrypted brief in Supabase.")
    rows = resp.json()
    return await _row_to_brief(access_token, rows[0]) if rows else None


async def delete_brief(user_id: str, access_token: str, brief_id: str) -> bool:
    async with create_client() as client:
        resp = await client.delete(
            rest_url("briefs"),
            headers=rest_headers(access_token, prefer="return=representation"),
            params={"select": "id", "user_id": f"eq.{user_id}", "id": f"eq.{brief_id}"},
        )
    if resp.status_code != 200:
        raise RuntimeError("Failed to delete brief in Supabase.")
    return len(resp.json()) > 0
