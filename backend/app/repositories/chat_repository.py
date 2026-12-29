import asyncio
import uuid
from datetime import datetime, timezone
from app.repositories.supabase_client import create_client, rest_headers, rest_url
from app.repositories.user_key_repository import get_user_data_key
from app.schemas import ChatMessage, Conversation
from app.services.encryption_service import decrypt_text, encrypt_text

CONV_COLS = "id,user_id,encryption_key_version,title_ciphertext,title_nonce,title_auth_tag,created_at,updated_at"
MSG_COLS = "id,conversation_id,user_id,encryption_key_version,role,content_ciphertext,content_nonce,content_auth_tag,created_at"


def _title_aad(user_id: str, conv_id: str, key_version: int) -> str:
    return f"brief-ready:conversation-title:v1:{user_id}:{conv_id}:{key_version}"


def _message_aad(user_id: str, conv_id: str, msg_id: str, key_version: int) -> str:
    return f"brief-ready:chat-message:v1:{user_id}:{conv_id}:{msg_id}:{key_version}"


async def _load_keys_for_rows(access_token: str, rows: list[dict]) -> dict[tuple[str, int], bytes]:
    unique_pairs = {(r["user_id"], int(r["encryption_key_version"])) for r in rows}
    if not unique_pairs:
        return {}
    pairs_list = list(unique_pairs)
    results = await asyncio.gather(
        *(get_user_data_key(access_token, uid, ver) for uid, ver in pairs_list)
    )
    return {pair: key_bytes for pair, (key_bytes, _) in zip(pairs_list, results)}


def _decrypt_conversation(row: dict, keys: dict[tuple[str, int], bytes]) -> Conversation:
    version = int(row["encryption_key_version"])
    key = keys[(row["user_id"], version)]
    title = decrypt_text(
        {"ciphertext": row["title_ciphertext"], "nonce": row["title_nonce"], "authTag": row["title_auth_tag"]},
        key,
        _title_aad(row["user_id"], row["id"], version),
    )
    return Conversation(id=row["id"], title=title, createdAt=row["created_at"], updatedAt=row["updated_at"])


def _decrypt_message(row: dict, keys: dict[tuple[str, int], bytes]) -> ChatMessage:
    version = int(row["encryption_key_version"])
    key = keys[(row["user_id"], version)]
    content = decrypt_text(
        {"ciphertext": row["content_ciphertext"], "nonce": row["content_nonce"], "authTag": row["content_auth_tag"]},
        key,
        _message_aad(row["user_id"], row["conversation_id"], row["id"], version),
    )
    return ChatMessage(
        id=row["id"],
        conversationId=row["conversation_id"],
        role=row["role"],
        content=content,
        createdAt=row["created_at"],
    )


async def _get_conversation_row(access_token: str, user_id: str, conv_id: str) -> dict | None:
    async with create_client() as client:
        resp = await client.get(
            rest_url("conversations"),
            headers=rest_headers(access_token),
            params={"select": CONV_COLS, "user_id": f"eq.{user_id}", "id": f"eq.{conv_id}", "limit": "1"},
        )
    if resp.status_code != 200:
        raise RuntimeError("Failed to read conversation.")
    rows = resp.json()
    return rows[0] if rows else None


async def list_conversations(user_id: str, access_token: str) -> list[Conversation]:
    async with create_client() as client:
        resp = await client.get(
            rest_url("conversations"),
            headers=rest_headers(access_token),
            params={"select": CONV_COLS, "user_id": f"eq.{user_id}", "order": "updated_at.desc", "limit": "100"},
        )
    if resp.status_code != 200:
        raise RuntimeError("Failed to list conversations.")
    rows = resp.json()
    keys = await _load_keys_for_rows(access_token, rows)
    return [_decrypt_conversation(r, keys) for r in rows]


async def create_conversation(user_id: str, access_token: str) -> Conversation:
    conv_id = str(uuid.uuid4())
    key, version = await get_user_data_key(access_token, user_id)
    enc = encrypt_text("New conversation", key, _title_aad(user_id, conv_id, version))
    async with create_client() as client:
        resp = await client.post(
            rest_url("conversations"),
            headers=rest_headers(access_token, prefer="return=representation"),
            params={"select": CONV_COLS},
            json={
                "id": conv_id,
                "user_id": user_id,
                "encryption_key_version": version,
                "title_ciphertext": enc["ciphertext"],
                "title_nonce": enc["nonce"],
                "title_auth_tag": enc["authTag"],
            },
        )
    if resp.status_code not in (200, 201):
        raise RuntimeError("Failed to create conversation.")
    row = resp.json()[0]
    return _decrypt_conversation(row, {(user_id, version): key})


async def get_conversation(user_id: str, access_token: str, conv_id: str) -> Conversation | None:
    row = await _get_conversation_row(access_token, user_id, conv_id)
    if not row:
        return None
    keys = await _load_keys_for_rows(access_token, [row])
    return _decrypt_conversation(row, keys)


async def list_messages(user_id: str, access_token: str, conv_id: str) -> list[ChatMessage] | None:
    async def _fetch_messages():
        async with create_client() as client:
            return await client.get(
                rest_url("chat_messages"),
                headers=rest_headers(access_token),
                params={
                    "select": MSG_COLS,
                    "user_id": f"eq.{user_id}",
                    "conversation_id": f"eq.{conv_id}",
                    "order": "created_at.asc,id.asc",
                    "limit": "100",
                },
            )

    conv_row, msg_resp = await asyncio.gather(
        _get_conversation_row(access_token, user_id, conv_id),
        _fetch_messages(),
    )
    if not conv_row:
        return None
    if msg_resp.status_code != 200:
        raise RuntimeError("Failed to list chat messages.")
    rows = msg_resp.json()
    keys = await _load_keys_for_rows(access_token, rows)
    return [_decrypt_message(r, keys) for r in rows]


async def save_exchange(
    user_id: str,
    access_token: str,
    conv_id: str,
    user_content: str,
    assistant_content: str,
    new_title: str | None = None,
) -> dict | None:
    conv_row = await _get_conversation_row(access_token, user_id, conv_id)
    if not conv_row:
        return None

    version = int(conv_row["encryption_key_version"])
    key, _ = await get_user_data_key(access_token, user_id, version)
    now = datetime.now(timezone.utc).isoformat()
    user_msg_id = str(uuid.uuid4())
    asst_msg_id = str(uuid.uuid4())

    enc_user = encrypt_text(user_content, key, _message_aad(user_id, conv_id, user_msg_id, version))
    enc_asst = encrypt_text(assistant_content, key, _message_aad(user_id, conv_id, asst_msg_id, version))

    async with create_client() as client:
        ins = await client.post(
            rest_url("chat_messages"),
            headers=rest_headers(access_token, prefer="return=minimal"),
            json=[
                {
                    "id": user_msg_id,
                    "conversation_id": conv_id,
                    "user_id": user_id,
                    "encryption_key_version": version,
                    "role": "user",
                    "content_ciphertext": enc_user["ciphertext"],
                    "content_nonce": enc_user["nonce"],
                    "content_auth_tag": enc_user["authTag"],
                    "created_at": now,
                },
                {
                    "id": asst_msg_id,
                    "conversation_id": conv_id,
                    "user_id": user_id,
                    "encryption_key_version": version,
                    "role": "assistant",
                    "content_ciphertext": enc_asst["ciphertext"],
                    "content_nonce": enc_asst["nonce"],
                    "content_auth_tag": enc_asst["authTag"],
                    "created_at": now,
                },
            ],
        )
        if ins.status_code not in (200, 201, 204):
            raise RuntimeError("Failed to save chat messages.")

        conv_update: dict = {"updated_at": now}
        if new_title:
            enc_title = encrypt_text(new_title, key, _title_aad(user_id, conv_id, version))
            conv_update["title_ciphertext"] = enc_title["ciphertext"]
            conv_update["title_nonce"] = enc_title["nonce"]
            conv_update["title_auth_tag"] = enc_title["authTag"]

        upd = await client.patch(
            rest_url("conversations"),
            headers=rest_headers(access_token, prefer="return=minimal"),
            params={"user_id": f"eq.{user_id}", "id": f"eq.{conv_id}"},
            json=conv_update,
        )
        if upd.status_code not in (200, 204):
            raise RuntimeError("Failed to update conversation timestamp.")

    return {
        "userMessage": {
            "id": user_msg_id,
            "conversationId": conv_id,
            "role": "user",
            "content": user_content,
            "createdAt": now,
        },
        "assistantMessage": {
            "id": asst_msg_id,
            "conversationId": conv_id,
            "role": "assistant",
            "content": assistant_content,
            "createdAt": now,
        },
    }


async def delete_conversation(user_id: str, access_token: str, conv_id: str) -> bool:
    async with create_client() as client:
        resp = await client.delete(
            rest_url("conversations"),
            headers=rest_headers(access_token, prefer="return=representation"),
            params={"select": "id", "user_id": f"eq.{user_id}", "id": f"eq.{conv_id}"},
        )
    if resp.status_code != 200:
        raise RuntimeError("Failed to delete conversation.")
    return len(resp.json()) > 0