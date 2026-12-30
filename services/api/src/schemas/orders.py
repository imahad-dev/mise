"""Order schemas for guest ordering."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from src.schemas.guest import EU14Allergen
from src.services.allergen_service import AllergenStatus

MAX_ITEMS_PER_ORDER = 30  # portions across all lines


class LineChoice(BaseModel):
    """One chosen choice as guests and staff see it. Never carries cost."""

    choice_id: uuid.UUID
    group: str
    kind: Literal["pick", "add", "leave_out"]
    label: str
    price_delta: Decimal


class OrderItemRequest(BaseModel):
    menu_item_id: uuid.UUID
    option_id: uuid.UUID | None = None
    choice_ids: list[uuid.UUID] = Field(default_factory=list, max_length=30)
    quantity: int = Field(..., ge=1, le=20)
    notes: str | None = Field(default=None, max_length=500)
    # The allergen warning the guest was shown for this line. Never decides the status: an
    # order whose real warning is worse than this is refused. Not sent: not compared.
    allergen_status: AllergenStatus | None = None
    matched_allergens: list[EU14Allergen] = Field(default_factory=list, max_length=14)

    @model_validator(mode="after")
    def _no_repeats(self) -> "OrderItemRequest":
        if len(set(self.choice_ids)) != len(self.choice_ids):
            raise ValueError("A choice can only be picked once")
        return self


class CreateOrderRequest(BaseModel):
    idempotency_key: str = Field(..., min_length=1)
    items: list[OrderItemRequest] = Field(..., min_length=1, max_length=50)
    acknowledge_allergen_risk: bool = False
    # The total the guest was shown; refused when the menu's prices give another one.
    expected_total: Decimal | None = Field(default=None, ge=0, allow_inf_nan=False)
    # The table's 4-digit code, read aloud by the waiter; only asked once per phone and visit.
    code: str | None = Field(default=None, pattern=r"^[0-9]{4}$")

    @model_validator(mode="after")
    def _within_item_cap(self) -> "CreateOrderRequest":
        if sum(i.quantity for i in self.items) > MAX_ITEMS_PER_ORDER:
            raise ValueError("That's a big order! Please ask your waiter.")
        return self


class OrderItemResponse(BaseModel):
    id: uuid.UUID
    menu_item_id: uuid.UUID
    option_id: uuid.UUID | None
    option_label: str | None
    choices: list[LineChoice] = []
    quantity: int
    unit_price: Decimal
    item_name: str
    kitchen_name: str
    allergens: list[str]
    allergen_verified: bool
    allergen_status: str
    notes: str | None

    model_config = ConfigDict(from_attributes=True, extra="forbid")


class OrderResponse(BaseModel):
    id: uuid.UUID
    guest_session_id: uuid.UUID
    restaurant_id: uuid.UUID
    table_id: uuid.UUID | None
    status: str
    total: Decimal
    currency: str
    idempotency_key: str
    allergen_conflict_acknowledged: bool
    allergens_to_avoid: list[str]
    dietary_preferences: list[str]
    placed_at: datetime
    bumped_at: datetime | None
    items: list[OrderItemResponse]
    # The visit's orders waiting for the waiter add up to more than the venue's first-order cap.
    over_first_order_cap: bool = False
    # Why a cancelled order was cancelled, for the guest screen; never the staff's own words.
    cancel_reason: Literal["declined", "table_closed", "voided"] | None = None

    model_config = ConfigDict(from_attributes=True, extra="forbid")
