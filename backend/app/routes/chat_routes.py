from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Request
from app.auth import get_current_user
from app.schemas import ChatMessageBody, CreateConversationBody
from app.services import chat_service
from app.services.rate_limit import check_rate_limit

router = APIRouter(prefix="/api/conversations", tags=["conversations"])


@router.get("")
@router.get("/")
async def list_conversations(user: dict = Depends(get_current_user)):
    conversations = await chat_service.list_user_conversations(user["userId"], user["accessToken"])
    return {"conversations": [c.model_dump() for c in conversations]}


@router.post("", status_code=201)
@router.post("/", status_code=201)
async def create_conversation(_body: CreateConversationBody, user: dict = Depends(get_current_user)):
    conversation = await chat_service.create_user_conversation(user["userId"], user["accessToken"])
    return {"conversation": conversation.model_dump()}


@router.get("/{conv_id}/messages")
async def list_messages(conv_id: UUID, user: dict = Depends(get_current_user)):
    messages = await chat_service.list_user_messages(user["userId"], user["accessToken"], str(conv_id))
    if messages is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return {"messages": [m.model_dump() for m in messages]}


@router.post("/{conv_id}/messages", status_code=201)
async def send_message(
    conv_id: UUID,
    body: ChatMessageBody,
    request: Request,
    user: dict = Depends(get_current_user),
):
    check_rate_limit(request, bucket="chat-reply", max_requests=25, window_seconds=600, subject_id=user["userId"])
    result = await chat_service.reply_in_conversation(
        user["userId"], user["accessToken"], str(conv_id), body.content
    )
    if not result:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return result


@router.delete("/{conv_id}")
async def remove_conversation(conv_id: UUID, user: dict = Depends(get_current_user)):
    deleted = await chat_service.delete_user_conversation(user["userId"], user["accessToken"], str(conv_id))
    if not deleted:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return {"success": True}