from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, model_validator

RequirementStatus = Literal["Confirmed", "Unclear", "Missing"]
BriefState = Literal["Ready", "Needs client input"]


class Requirement(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    label: str = Field(min_length=1, max_length=80)
    status: RequirementStatus
    detail: str = Field(min_length=1, max_length=4000)
    evidence: str | None = Field(default=None, max_length=2000)


class BriefAnalysis(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    problemStatement: str = Field(min_length=1, max_length=20000)
    expectedOutput: str = Field(min_length=1, max_length=20000)
    requirements: list[Requirement] = Field(default_factory=list)
    checklist: list[str] = Field(default_factory=list, max_length=30)
    questions: list[str] = Field(default_factory=list, max_length=30)
    thinkingSummary: str | None = Field(default=None, max_length=20000)
    questionOptions: list[list[str]] = Field(default_factory=list, max_length=30)

    @model_validator(mode="after")
    def ensure_unique_requirement_ids(self) -> "BriefAnalysis":
        seen: set[str] = set()
        for idx, item in enumerate(self.requirements):
            if item.id in seen:
                item.id = f"{item.id}-{idx + 1}"
            seen.add(item.id)
        return self


class BriefPayload(BriefAnalysis):
    originalRequest: str = Field(min_length=3, max_length=250000)
    state: BriefState
    historyConversationId: str | None = None


class Brief(BriefPayload):
    id: str
    createdAt: str
    updatedAt: str


class OriginalRequestBody(BaseModel):
    originalRequest: str = Field(min_length=3, max_length=250000)


class StreamAnalyzeBody(OriginalRequestBody):
    history: list[dict[str, str]] = Field(default_factory=list)


class UpdateBriefBody(OriginalRequestBody):
    conversationId: UUID | None = None


class SaveBriefBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    originalRequest: str = Field(min_length=3, max_length=250000)
    analysis: BriefAnalysis
    conversationId: UUID | None = None


class UpdateBriefContentBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    analysis: BriefAnalysis


class ClientAnswerItem(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    answer: str = Field(min_length=1, max_length=10000)


class ClientAnswersBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    answers: list[ClientAnswerItem] = Field(min_length=1, max_length=30)


class CreateConversationBody(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ChatMessageBody(BaseModel):
    content: str = Field(min_length=1, max_length=250000)


class Conversation(BaseModel):
    id: str
    title: str
    createdAt: str
    updatedAt: str


class ChatMessage(BaseModel):
    id: str
    conversationId: str
    role: Literal["user", "assistant"]
    content: str
    createdAt: str