from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Identifier = Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_-]{3,60}$")]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Ticket(Input):
    ticket_id: Identifier = "TCK-98412"
    message: str = Field(min_length=4, max_length=2500, examples=[
        "Meu webhook retornou HTTP 504. Podem reenviar o webhook?"
    ])
    event_id: Identifier | None = None
    customer_name: str = Field(default="", max_length=70)
    company: str = Field(default="", max_length=80)


class ChatMessage(Input):
    message_id: Identifier
    kind: Literal["reply", "note", "customer"]
    body: str = Field(min_length=1, max_length=2500)


class CustomerMessage(Input):
    message_id: Identifier
    body: str = Field(min_length=1, max_length=2500)


class NewConversation(Input):
    ticket_id: str = Field(pattern=r"^SIM-[A-F0-9]{12}$")
    customer_name: str = Field(min_length=1, max_length=70)
    company: str = Field(default="", max_length=80)
    message: str = Field(min_length=1, max_length=2500)
    event_id: None = None


class ConversationState(Input):
    resolved: bool


class Decision(Input):
    decision: Literal["approve", "reject"]


class Scenario(Input):
    scenario: Literal["missing", "timeout", "delivered", "no_dedup"]


class Document(Input):
    doc: str = Field(min_length=2, max_length=120)
    section: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=20, max_length=3000)
    active: bool
    effective_date: date
    expires_at: date | None = None

    @model_validator(mode="after")
    def dates(self):
        if self.expires_at and self.expires_at <= self.effective_date:
            raise ValueError("O vencimento precisa ocorrer depois do início da vigência.")
        return self


class Answer(BaseModel):
    model_config = ConfigDict(extra="forbid")
    supported: bool
    draft_response: str
    chunk_ids: list[str]
