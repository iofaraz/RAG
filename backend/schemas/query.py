# backend/schemas/query.py
from typing import Literal

from pydantic import BaseModel, Field, field_validator

MAX_QUERY_LENGTH = 500
MAX_HISTORY_ITEMS = 5


class QueryRequest(BaseModel):
    """What the frontend sends to us."""
    query: str = Field(
        ...,
        min_length=1,
        max_length=MAX_QUERY_LENGTH,
        examples=["What foods are high in protein?"],
    )
    # Previous questions in this conversation, oldest first. Used only to
    # resolve short follow-ups such as "What about iron?".
    history: list[str] = Field(default_factory=list, max_length=20)

    @field_validator("query")
    @classmethod
    def query_not_blank(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise ValueError("Query must contain text.")
        return value

    @field_validator("history")
    @classmethod
    def clean_history(cls, value: list[str]) -> list[str]:
        cleaned = [" ".join(str(item).split())[:MAX_QUERY_LENGTH] for item in value]
        return [item for item in cleaned if item][-MAX_HISTORY_ITEMS:]


class Source(BaseModel):
    """One retrieved food item shown as a citation under the answer."""
    name: str
    detail: str | None = None      # e.g. "21.62 g protein (per 100 g)"
    score: float | None = None     # semantic similarity (vector results only)
    food_id: int | str | None = None
    food_type: str | None = None
    nutrition: dict = Field(default_factory=dict)  # {nutrient_key: amount per 100 g}
    basis: str | None = None
    source: str | None = None


class QueryResponse(BaseModel):
    """What we send back to the frontend."""
    query: str
    resolved_query: str | None = None   # set when a follow-up was rewritten
    answer: str
    answer_source: Literal["database", "llm", "retrieved_facts", "none"] = "llm"
    sources: list[Source] = Field(default_factory=list)
    graph_results: dict = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)       # what failed, so the UI can show it


class MapLocateRequest(BaseModel):
    """A question to place on the website's embedding map."""
    query: str = Field(..., min_length=1, max_length=200)

    @field_validator("query")
    @classmethod
    def query_not_blank(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise ValueError("Query must contain text.")
        return value


class MapNeighbour(BaseModel):
    fdc_id: int
    name: str
    x: float
    y: float
    similarity: float


class MapLocateResponse(BaseModel):
    query: str
    x: float
    y: float
    neighbours: list[MapNeighbour]
