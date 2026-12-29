from app.repositories import brief_repository
from app.schemas import Brief, BriefAnalysis, ClientAnswerItem
from app.services.nvidia_service import analyze_with_nvidia, reanalyze_with_client_answers
from app.services.verify_evidence import verify_analysis


async def analyze_request(original_request: str) -> BriefAnalysis:
    raw = await analyze_with_nvidia(original_request)
    return verify_analysis(original_request, raw)


async def list_user_briefs(user_id: str, access_token: str) -> list[Brief]:
    return await brief_repository.list_briefs(user_id, access_token)


async def get_user_brief(user_id: str, access_token: str, brief_id: str) -> Brief | None:
    return await brief_repository.get_brief(user_id, access_token, brief_id)


async def create_user_brief(user_id: str, access_token: str, original_request: str) -> Brief:
    analysis = await analyze_request(original_request)
    return await brief_repository.create_brief(user_id, access_token, original_request, analysis)


async def save_user_brief(
    user_id: str,
    access_token: str,
    original_request: str,
    analysis: BriefAnalysis,
    conversation_id: str | None = None,
) -> Brief:
    verified = verify_analysis(original_request, analysis)
    return await brief_repository.create_brief(user_id, access_token, original_request, verified, conversation_id)


async def update_user_brief(
    user_id: str,
    access_token: str,
    brief_id: str,
    original_request: str,
    conversation_id: str | None = None,
) -> Brief | None:
    analysis = await analyze_request(original_request)
    return await brief_repository.update_brief(user_id, access_token, brief_id, original_request, analysis, conversation_id)


async def update_user_brief_content(
    user_id: str,
    access_token: str,
    brief_id: str,
    edited_analysis: BriefAnalysis,
) -> Brief | None:
    existing = await brief_repository.get_brief(user_id, access_token, brief_id)
    if not existing:
        return None
    verified = verify_analysis(existing.originalRequest, edited_analysis)
    return await brief_repository.update_brief(
        user_id,
        access_token,
        brief_id,
        existing.originalRequest,
        verified,
        existing.historyConversationId,
    )


async def apply_client_answers(
    user_id: str,
    access_token: str,
    brief_id: str,
    answers: list[ClientAnswerItem],
) -> Brief | None:
    existing = await brief_repository.get_brief(user_id, access_token, brief_id)
    if not existing:
        return None
    combined, raw = await reanalyze_with_client_answers(existing.originalRequest, existing.requirements, answers)
    verified = verify_analysis(combined, raw)
    return await brief_repository.update_brief(
        user_id,
        access_token,
        brief_id,
        combined,
        verified,
        existing.historyConversationId,
    )


async def delete_user_brief(user_id: str, access_token: str, brief_id: str) -> bool:
    return await brief_repository.delete_brief(user_id, access_token, brief_id)