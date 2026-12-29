from app.repositories import chat_repository
from app.schemas import BriefAnalysis
from app.services.nvidia_service import generate_chat_reply


def _format_brief_analysis(analysis: BriefAnalysis) -> str:
    reqs = (
        "\n".join(
            f"- {item.status}: {item.label}\n  {item.detail}"
            + (f'\n  Evidence: “{item.evidence}”' if item.evidence else "")
            for item in analysis.requirements
        )
        if analysis.requirements
        else "- No separate requirements were extracted."
    )
    checklist = (
        "\n".join(f"- {item}" for item in analysis.checklist)
        if analysis.checklist
        else "- No additional checklist items."
    )
    questions = (
        "\n".join(f"- {item}" for item in analysis.questions)
        if analysis.questions
        else "- No blocking client questions."
    )
    return "\n".join(
        [
            f"AI ANALYSIS: {analysis.title}",
            "",
            "PROBLEM STATEMENT",
            analysis.problemStatement,
            "",
            "EXPECTED OUTPUT",
            analysis.expectedOutput,
            "",
            "REQUIREMENTS",
            reqs,
            "",
            "ENGINEER CHECKLIST",
            checklist,
            "",
            "QUESTIONS FOR THE CLIENT",
            questions,
        ]
    )


async def record_brief_analysis(
    user_id: str,
    access_token: str,
    original_request: str,
    analysis: BriefAnalysis,
) -> str:
    conversation = await chat_repository.create_conversation(user_id, access_token)
    saved = await chat_repository.save_exchange(
        user_id,
        access_token,
        conversation.id,
        original_request,
        _format_brief_analysis(analysis),
        analysis.title,
    )
    if not saved:
        raise RuntimeError("The analysis could not be added to your chat history.")
    return conversation.id


async def list_user_conversations(user_id: str, access_token: str):
    return await chat_repository.list_conversations(user_id, access_token)


async def create_user_conversation(user_id: str, access_token: str):
    return await chat_repository.create_conversation(user_id, access_token)


async def list_user_messages(user_id: str, access_token: str, conv_id: str):
    return await chat_repository.list_messages(user_id, access_token, conv_id)


async def reply_in_conversation(user_id: str, access_token: str, conv_id: str, user_content: str):
    conv = await chat_repository.get_conversation(user_id, access_token, conv_id)
    if not conv:
        return None
    history = await chat_repository.list_messages(user_id, access_token, conv_id)
    if history is None:
        return None
    turns = [{"role": m.role, "content": m.content} for m in history] + [{"role": "user", "content": user_content}]
    assistant_content = await generate_chat_reply(turns)
    title = "Brief Ready analysis" if len(history) == 0 else None
    return await chat_repository.save_exchange(user_id, access_token, conv_id, user_content, assistant_content, title)


async def delete_user_conversation(user_id: str, access_token: str, conv_id: str) -> bool:
    return await chat_repository.delete_conversation(user_id, access_token, conv_id)
