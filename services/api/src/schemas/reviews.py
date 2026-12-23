"""Guest reviews: what the guest sends and sees, and what the owner reads."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any

from pydantic import BaseModel, Field, StringConstraints, field_validator


class ReviewDishOption(BaseModel):
    menu_item_id: uuid.UUID
    name: str


class GuestReview(BaseModel):
    """On the guest's bill once this order can be reviewed, or has been."""

    sent: bool
    dishes: list[ReviewDishOption]
    google_url: str | None


class DishRating(BaseModel):
    menu_item_id: uuid.UUID
    liked: bool


class ReviewRequest(BaseModel):
    stars: int = Field(ge=1, le=5)
    dishes: list[DishRating] = Field(default=[], max_length=100)
    comment: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None

    @field_validator("comment", mode="before")
    @classmethod
    def _blank_is_none(cls, v: Any) -> Any:
        if isinstance(v, str) and "\x00" in v:  # Postgres cannot store NUL in text
            raise ValueError("Invalid character")
        return None if isinstance(v, str) and not v.strip() else v

    @field_validator("dishes")
    @classmethod
    def _each_dish_once(cls, v: list[DishRating]) -> list[DishRating]:
        if len({d.menu_item_id for d in v}) != len(v):
            raise ValueError("A dish is listed twice")
        return v


class ReviewSummary(BaseModel):
    count: int
    average: Decimal | None


class DislikedDish(BaseModel):
    name: str
    down: int
    up: int


class ReviewedDish(BaseModel):
    name: str
    liked: bool


class OwnerReview(BaseModel):
    stars: int
    comment: str | None
    created_at: datetime
    # The table, or the pickup number of a counter order.
    table_label: str | None
    dishes: list[ReviewedDish]


class OwnerReviewsResponse(BaseModel):
    timezone: str
    summary: ReviewSummary
    disliked: list[DislikedDish]
    reviews: list[OwnerReview]
