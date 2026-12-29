import asyncio
import re
from uuid import UUID
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import PlainTextResponse
from app.auth import get_current_user
from app.schemas import (
    ClientAnswersBody,
    OriginalRequestBody,
    SaveBriefBody,
    UpdateBriefBody,
    UpdateBriefContentBody,
)
from app.services import brief_service, chat_service
from app.services.file_extract_service import extract_text_from_uploaded_file
from app.services.rate_limit import check_rate_limit

router = APIRouter(prefix="/api/briefs", tags=["briefs"])
_bg_record_tasks: set[asyncio.Task] = set()


@router.get("")
@router.get("/")
async def list_briefs(user: dict = Depends(get_current_user)):
    briefs = await brief_service.list_user_briefs(user["userId"], user["accessToken"])
    return {"briefs": [b.model_dump() for b in briefs]}


@router.post("/analyze", status_code=201)
async def analyze_brief(
    body: OriginalRequestBody,
    request: Request,
    user: dict = Depends(get_current_user),
):
    check_rate_limit(request, bucket="analyze", max_requests=15, window_seconds=600, subject_id=user["userId"])
    analysis = await brief_service.analyze_request(body.originalRequest)
    task = asyncio.create_task(
        chat_service.record_brief_analysis(user["userId"], user["accessToken"], body.originalRequest, analysis)
    )
    _bg_record_tasks.add(task)
    task.add_done_callback(_bg_record_tasks.discard)
    return {"analysis": analysis.model_dump(), "conversationId": None}


@router.post("/analyze-file", status_code=201)
async def analyze_uploaded_brief(
    request: Request,
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    check_rate_limit(request, bucket="analyze-file", max_requests=10, window_seconds=600, subject_id=user["userId"])
    extracted_text = await extract_text_from_uploaded_file(file)
    analysis = await brief_service.analyze_request(extracted_text)
    task = asyncio.create_task(
        chat_service.record_brief_analysis(user["userId"], user["accessToken"], extracted_text, analysis)
    )
    _bg_record_tasks.add(task)
    task.add_done_callback(_bg_record_tasks.discard)
    return {
        "originalRequest": extracted_text,
        "analysis": analysis.model_dump(),
        "conversationId": None,
        "fileName": file.filename or "uploaded-file",
    }


@router.post("/save", status_code=201)
async def save_analyzed_brief(body: SaveBriefBody, user: dict = Depends(get_current_user)):
    brief = await brief_service.save_user_brief(
        user["userId"],
        user["accessToken"],
        body.originalRequest,
        body.analysis,
        str(body.conversationId) if body.conversationId else None,
    )
    return {"brief": brief.model_dump()}


@router.post("", status_code=201)
@router.post("/", status_code=201)
async def create_brief(
    body: OriginalRequestBody,
    request: Request,
    user: dict = Depends(get_current_user),
):
    check_rate_limit(request, bucket="analyze", max_requests=15, window_seconds=600, subject_id=user["userId"])
    brief = await brief_service.create_user_brief(user["userId"], user["accessToken"], body.originalRequest)
    return {"brief": brief.model_dump()}


@router.get("/{brief_id}")
async def get_brief(brief_id: UUID, user: dict = Depends(get_current_user)):
    brief = await brief_service.get_user_brief(user["userId"], user["accessToken"], str(brief_id))
    if not brief:
        raise HTTPException(status_code=404, detail="Brief not found.")
    return {"brief": brief.model_dump()}


@router.get("/{brief_id}/export")
async def export_brief_markdown(brief_id: UUID, user: dict = Depends(get_current_user)):
    brief = await brief_service.get_user_brief(user["userId"], user["accessToken"], str(brief_id))
    if not brief:
        raise HTTPException(status_code=404, detail="Brief not found.")

    confirmed = [item for item in brief.requirements if item.status == "Confirmed"]
    unresolved = [item for item in brief.requirements if item.status != "Confirmed"]

    lines = [
        f"# {brief.title or 'Project Brief'}",
        "",
        f"**Status:** {brief.state}",
        "",
        "## Problem Statement",
        brief.problemStatement,
        "",
        "## Expected Output",
        brief.expectedOutput,
        "",
        "## Confirmed Details",
        *(
            [
                f"- **{item.label}**: {item.detail}"
                + (f' *(Evidence: "{item.evidence}")*' if item.evidence else "")
                for item in confirmed
            ]
            or ["- To be confirmed"]
        ),
        "",
        "## Unresolved Items (To be confirmed)",
        *(
            [f"- **{item.label}** ({item.status} — To be confirmed): {item.detail}" for item in unresolved]
            or ["- None"]
        ),
        "",
        "## Deliverables Checklist",
        *([f"{idx + 1}. [ ] {item}" for idx, item in enumerate(brief.checklist)] or ["- To be confirmed"]),
        "",
        "## Prioritized Questions for the Client",
        *(
            [f"{idx + 1}. {q}" for idx, q in enumerate(brief.questions)]
            or ["- No follow-up questions needed."]
        ),
        "",
        "## Original Request",
        "```text",
        brief.originalRequest,
        "```",
    ]
    slug = re.sub(r"[^a-z0-9]+", "-", (brief.title or "brief").lower()).strip("-")[:50] or "brief"
    return PlainTextResponse(
        content="\n".join(lines),
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{slug}.md"'},
    )


@router.put("/{brief_id}/content")
async def update_brief_content(brief_id: UUID, body: UpdateBriefContentBody, user: dict = Depends(get_current_user)):
    brief = await brief_service.update_user_brief_content(
        user["userId"], user["accessToken"], str(brief_id), body.analysis
    )
    if not brief:
        raise HTTPException(status_code=404, detail="Brief not found.")
    return {"brief": brief.model_dump()}


@router.post("/{brief_id}/answers")
async def submit_client_answers(
    brief_id: UUID,
    body: ClientAnswersBody,
    request: Request,
    user: dict = Depends(get_current_user),
):
    check_rate_limit(request, bucket="answers", max_requests=15, window_seconds=600, subject_id=user["userId"])
    brief = await brief_service.apply_client_answers(
        user["userId"], user["accessToken"], str(brief_id), body.answers
    )
    if not brief:
        raise HTTPException(status_code=404, detail="Brief not found.")
    return {"brief": brief.model_dump()}


@router.patch("/{brief_id}")
async def update_brief(
    brief_id: UUID,
    body: UpdateBriefBody,
    request: Request,
    user: dict = Depends(get_current_user),
):
    check_rate_limit(request, bucket="analyze", max_requests=15, window_seconds=600, subject_id=user["userId"])
    brief = await brief_service.update_user_brief(
        user["userId"],
        user["accessToken"],
        str(brief_id),
        body.originalRequest,
        str(body.conversationId) if body.conversationId else None,
    )
    if not brief:
        raise HTTPException(status_code=404, detail="Brief not found.")
    return {"brief": brief.model_dump()}


@router.delete("/{brief_id}")
async def remove_brief(brief_id: UUID, user: dict = Depends(get_current_user)):
    deleted = await brief_service.delete_user_brief(user["userId"], user["accessToken"], str(brief_id))
    if not deleted:
        raise HTTPException(status_code=404, detail="Brief not found.")
    return {"success": True}