"""Guest session and menu schemas."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

EU14Allergen = Literal[
    "gluten",
    "milk",
    "eggs",
    "fish",
    "crustaceans",
    "molluscs",
    "tree_nuts",
    "peanuts",
    "soy",
    "celery",
    "mustard",
    "sesame",
    "sulphites",
    "lupin",
]

DietaryPreference = Literal["vegetarian", "vegan", "gluten_free"]
SupportedLanguage = Literal["en", "ur", "ar"]


class CreateGuestSessionRequest(BaseModel):
    qr_token: str
    language: SupportedLanguage | None = None  # None: the venue's default
    dietary_preferences: list[DietaryPreference] = []
    allergens_to_avoid: list[EU14Allergen] = []


class PatchGuestSessionRequest(BaseModel):
    language: SupportedLanguage | None = None
    dietary_preferences: list[DietaryPreference] | None = None
    allergens_to_avoid: list[EU14Allergen] | None = None


class GuestVenue(BaseModel):
    """The scanned venue as a guest may see it: public slug, name and offered languages."""

    slug: str
    name: str
    languages: list[str]
    default_language: str


class GuestSessionResponse(BaseModel):
    id: uuid.UUID
    restaurant_id: uuid.UUID
    table_id: uuid.UUID | None
    language: str
    dietary_preferences: list[str]
    allergens_to_avoid: list[str]
    expires_at: datetime
    venue: GuestVenue

    model_config = ConfigDict(from_attributes=True)


class GuestSessionStatusResponse(GuestSessionResponse):
    # Whether this phone may order at its table now; never the code itself.
    # open: may order; waiting: the waiter has not opened the table yet; closed: this phone
    # ordered on a visit that has ended; ended: scanned before the table reset, scan again.
    table_state: Literal["open", "waiting", "closed", "ended"]
    code_required: bool
    # This phone's latest order that was not cancelled, and whether its bill is still to pay.
    latest_order_id: uuid.UUID | None = None
    latest_order_to_pay: bool = False


class GuestMenuOption(BaseModel):
    id: uuid.UUID
    label: str
    price: Decimal
    serves_min: int | None = None
    serves_max: int | None = None

    model_config = ConfigDict(from_attributes=True, extra="forbid")


class GuestMenuChoice(BaseModel):
    id: uuid.UUID
    label: str
    price_delta: Decimal
    allergens: list[str]
    is_vegetarian: bool
    is_vegan: bool
    available: bool
    is_default: bool
    allergen_status: str
    matched_allergens: list[str]

    model_config = ConfigDict(extra="forbid")


class GuestMenuChoiceGroup(BaseModel):
    id: uuid.UUID
    label: str
    kind: str
    min_select: int
    max_select: int
    choices: list[GuestMenuChoice]

    model_config = ConfigDict(extra="forbid")


class GuestMenuItemResponse(BaseModel):
    id: uuid.UUID
    category: str
    price: Decimal
    name: str
    description: str | None = None
    ingredients: list[str]
    allergens: list[str]
    allergen_verified: bool
    dietary_verified: bool
    is_vegetarian: bool
    is_vegan: bool
    is_gluten_free: bool
    available: bool
    featured: bool
    sort_order: int
    image_url: str | None = None
    serves_min: int | None = None
    serves_max: int | None = None
    spice_level: int | None = None
    allergen_status: str
    matched_allergens: list[str]
    options: list[GuestMenuOption] = []
    choice_groups: list[GuestMenuChoiceGroup] = []

    # Explicitly guarantee unit_cost is not in schema
    model_config = ConfigDict(from_attributes=True, extra="forbid")


class GuestMenuRestaurant(BaseModel):
    id: uuid.UUID
    name: str
    currency: str
    # The optional table service charge; 0 where the jurisdiction has none.
    service_charge_rate: Decimal
    # True where menu prices already include VAT (UK, Dubai); False for Pakistan or no jurisdiction.
    prices_include_tax: bool


class GuestMenuResponse(BaseModel):
    restaurant: GuestMenuRestaurant
    table_id: uuid.UUID | None = None
    table_label: str | None = None
    table_kind: str | None = None
    service_extra_label: str | None = None
    items: list[GuestMenuItemResponse]


# --- Checkpoint D: Guest Chat schemas ---


class ChatMessageRequest(BaseModel):
    message: str = Field(min_length=1, max_length=500)


class WaiterDish(BaseModel):
    """A dish card under the reply. Every field comes from the server's facts, never the model."""

    id: uuid.UUID
    name: str
    price: str  # already formatted in the venue's currency, e.g. "Rs 2,100"
    serves: str | None = None  # "2" or "3–4"  # noqa: RUF003
    signature: bool = False  # shown as "Top pick"


class ChatMessageResponse(BaseModel):
    reply: str
    dishes: list[WaiterDish] = []
    # "code" when the server's own text replaced or stood in for the model.
    source: Literal["model", "code"]


class WaiterModelResult(BaseModel):
    """What the model must return; anything else counts as a model failure."""

    reply: str = Field(min_length=1, max_length=600)
    dish_ids: list[str] = []
    topic: Literal["menu", "allergy_safety", "other"] = "menu"
