"""Owner schemas for menu items and table management."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from src.schemas.guest import EU14Allergen, SupportedLanguage
from src.services.google_link import is_google_review_link

# Allergens that rule out a vegan and a vegetarian dish or choice.
ANIMAL = {"milk", "eggs", "fish", "crustaceans", "molluscs"}
SEAFOOD = {"fish", "crustaceans", "molluscs"}


class OwnerMenuTranslation(BaseModel):
    language: str
    name: str
    description: str | None = None

    model_config = ConfigDict(from_attributes=True)


class OwnerChoice(BaseModel):
    id: uuid.UUID
    label: str
    price_delta: Decimal
    cost_delta: Decimal
    allergens: list[str]
    allergen_verified: bool
    is_vegetarian: bool
    is_vegan: bool
    available: bool
    is_default: bool
    sort_order: int

    model_config = ConfigDict(from_attributes=True)


class OwnerChoiceGroup(BaseModel):
    id: uuid.UUID
    label: str
    kind: Literal["pick", "add", "leave_out"]
    min_select: int
    max_select: int
    sort_order: int
    choices: list[OwnerChoice] = []

    model_config = ConfigDict(from_attributes=True)


class CreateChoiceGroup(BaseModel):
    label: str = Field(..., min_length=1, max_length=60)
    kind: Literal["pick", "add", "leave_out"]
    min_select: int = Field(0, ge=0, le=20)
    max_select: int = Field(1, ge=1, le=20)
    sort_order: int | None = None

    @model_validator(mode="after")
    def _range(self) -> "CreateChoiceGroup":
        if self.min_select > self.max_select:
            raise ValueError("The minimum can't be above the maximum")
        return self


class PatchChoiceGroup(BaseModel):
    """`kind` is fixed once created: it decides which save rules its choices passed."""

    label: str | None = Field(None, min_length=1, max_length=60)
    min_select: int | None = Field(None, ge=0, le=20)
    max_select: int | None = Field(None, ge=1, le=20)
    sort_order: int | None = None


class CreateChoice(BaseModel):
    label: str = Field(..., min_length=1, max_length=60)
    price_delta: Decimal = Field(Decimal("0"), ge=0, max_digits=10, decimal_places=2)
    cost_delta: Decimal = Field(Decimal("0"), ge=0, max_digits=10, decimal_places=2)
    allergens: list[EU14Allergen] = []
    allergen_verified: bool = False
    is_vegetarian: bool = False
    is_vegan: bool = False
    available: bool = True
    is_default: bool = False
    sort_order: int | None = None


class PatchChoice(BaseModel):
    label: str | None = Field(None, min_length=1, max_length=60)
    price_delta: Decimal | None = Field(None, ge=0, max_digits=10, decimal_places=2)
    cost_delta: Decimal | None = Field(None, ge=0, max_digits=10, decimal_places=2)
    allergens: list[EU14Allergen] | None = None
    allergen_verified: bool | None = None
    is_vegetarian: bool | None = None
    is_vegan: bool | None = None
    available: bool | None = None
    is_default: bool | None = None
    sort_order: int | None = None


def _check_serves(lo: int | None, hi: int | None) -> None:
    if hi is not None and (lo is None or hi < lo):
        raise ValueError("serves_max needs serves_min and must not be below it")


class OwnerSize(BaseModel):
    id: uuid.UUID
    label: str
    price: Decimal
    unit_cost: Decimal
    serves_min: int | None = None
    serves_max: int | None = None

    model_config = ConfigDict(from_attributes=True)


# An amount the owner types: exactly what a numeric(10, 2) column holds.
Money = Annotated[Decimal, Field(ge=0, max_digits=10, decimal_places=2, allow_inf_nan=False)]


class PatchSize(BaseModel):
    """A size to change, or a new one when it has no id.

    Its serves are a pair, kept when neither is sent.
    """

    id: uuid.UUID | None = None
    label: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)] | None
    ) = None
    price: Money | None = None
    unit_cost: Money | None = None
    serves_min: int | None = Field(default=None, ge=1, le=50)
    serves_max: int | None = Field(default=None, ge=1, le=50)

    @model_validator(mode="after")
    def _size_ok(self) -> "PatchSize":
        if self.id is None and None in (self.label, self.price, self.unit_cost):
            raise ValueError("A new size needs a name, a price and a cost")
        _check_serves(self.serves_min, self.serves_max)
        return self


class OwnerMenuItemResponse(BaseModel):
    id: uuid.UUID
    restaurant_id: uuid.UUID
    category: str
    price: Decimal
    unit_cost: Decimal
    ingredients: list[str]
    allergens: list[str]
    allergen_verified: bool
    dietary_verified: bool
    is_vegetarian: bool
    is_vegan: bool
    is_gluten_free: bool
    available: bool
    # New; guests don't see it until the owner checks it (POST .../verify).
    held: bool
    featured: bool
    is_pay_forward: bool = False
    sort_order: int
    image_url: str | None = None
    serves_min: int | None = None
    serves_max: int | None = None
    spice_level: int | None = None
    sizes: list[OwnerSize] = []
    translations: list[OwnerMenuTranslation]
    choice_groups: list[OwnerChoiceGroup] = []
    deleted_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class PatchMenuText(BaseModel):
    """A dish's name and description in one language, saved together."""

    language: SupportedLanguage
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = (
        None
    )


Section = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


class CreateMenuItemRequest(BaseModel):
    """A dish the owner types in; it waits for the allergen check like one read from a photo."""

    # One must be in the venue's default language: the kitchen and bills print that name.
    translations: list[PatchMenuText] = Field(..., min_length=1)
    category: Section
    # A dish with sizes is priced by them instead.
    price: Money | None = None
    unit_cost: Money | None = None
    sizes: list[PatchSize] = Field(default=[], max_length=20)
    allergens: list[EU14Allergen] = []
    is_vegetarian: bool = False
    is_vegan: bool = False
    is_gluten_free: bool = False

    @model_validator(mode="after")
    def _priced_once(self) -> "CreateMenuItemRequest":
        own = [self.price, self.unit_cost]
        if (own != [None, None]) if self.sizes else (None in own):
            raise ValueError("A dish needs either a price and a cost, or sizes")
        return self


class PatchMenuItemRequest(BaseModel):
    # In the venue's languages, or one the dish already has. A language not sent is kept.
    translations: list[PatchMenuText] | None = None
    category: Section | None = None
    price: Money | None = None
    unit_cost: Money | None = None
    available: bool | None = None
    featured: bool | None = None
    sort_order: int | None = None
    ingredients: list[str] | None = None
    allergens: list[EU14Allergen] | None = None
    is_vegetarian: bool | None = None
    is_vegan: bool | None = None
    is_gluten_free: bool | None = None
    # The venue's pay-it-forward chai (at most one live item per venue).
    is_pay_forward: bool | None = None
    # Serving size is set as a pair: if either serves_min or serves_max is sent, both are saved
    # as sent (a missing one becomes null); if neither is sent, both are kept.
    serves_min: int | None = Field(default=None, ge=1, le=50)
    serves_max: int | None = Field(default=None, ge=1, le=50)
    spice_level: int | None = Field(default=None, ge=0, le=3, strict=True)
    sizes: list[PatchSize] | None = Field(default=None, max_length=20)
    # Explicit, so a screen that never saw a size can't remove it. One already gone is ignored.
    remove_sizes: list[uuid.UUID] = []

    @model_validator(mode="after")
    def _serves_ok(self) -> "PatchMenuItemRequest":
        if {"serves_min", "serves_max"} & self.model_fields_set:
            _check_serves(self.serves_min, self.serves_max)
        return self


class OwnerTableResponse(BaseModel):
    id: uuid.UUID
    restaurant_id: uuid.UUID
    label: str
    qr_token: str
    guest_url: str
    # "counter" is the counter / pickup QR.
    kind: Literal["table", "counter"]

    model_config = ConfigDict(from_attributes=True)


class PatchSettingsRequest(BaseModel):
    payment_details: dict[str, Any] | None = None
    service_extra_label: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)] | None
    ) = None
    # Pickup numbers print as "<prefix>-042": 1-3 uppercase ASCII letters.
    pickup_prefix: Annotated[str, StringConstraints(pattern=r"^[A-Z]{1,3}$")] | None = None
    # Ask guests for a 4-digit table number before their first order (tables opened from now on).
    sitting_code_required: bool | None = None
    # Optional service charge; the router refuses a non-zero rate where it is not offered.
    service_charge_rate: Decimal | None = Field(
        default=None, ge=0, le=Decimal("0.20"), decimal_places=4
    )
    # The waiter gives these to seated guests. Omit to keep; null or blank clears.
    wifi_name: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)] | None
    ) = None
    wifi_password: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]
        | None
    ) = None
    # Every guest who can review sees it. Omit to keep; null or blank clears.
    google_review_url: (
        Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None
    ) = None

    @field_validator(
        "service_extra_label", "wifi_name", "wifi_password", "google_review_url", mode="before"
    )
    @classmethod
    def _blank_label_clears(cls, v: Any) -> Any:
        # null or a blank value clears it (omit the field to keep it).
        return None if isinstance(v, str) and not v.strip() else v

    @field_validator("google_review_url")
    @classmethod
    def _google_only(cls, v: str | None) -> str | None:
        if v is not None and not is_google_review_link(v):
            raise ValueError("Paste a Google Maps or Google review link that starts with https://")
        return v


class TaxRule(BaseModel):
    name: str
    rate: Decimal
    pricing: Literal["on_top", "included"]


class SettingsResponse(BaseModel):
    payment_details: dict[str, Any]
    service_extra_label: str | None
    pickup_prefix: str | None
    sitting_code_required: bool
    service_charge_rate: Decimal
    service_charge_allowed: bool
    tax_rule: TaxRule | None
    wifi_name: str | None
    wifi_password: str | None
    google_review_url: str | None


class StatusOkResponse(BaseModel):
    status: Literal["ok"]


# --- Checkpoint D: AI schemas ---


class MenuIngestRequest(BaseModel):
    """Request to analyze a menu photo via AI."""

    image_url: str = Field(..., pattern=r"^https?://", max_length=2000)
    language: Literal["en", "ur", "ar"] = "en"


# What a numeric(10, 2) column holds.
Price = Annotated[Decimal, Field(ge=0, lt=Decimal("1e8"), allow_inf_nan=False)]


class AIMenuItemParsed(BaseModel):
    """Structured output expected from VLM menu analysis."""

    name: str
    description: str | None = None
    category: str = "other"
    price: Price = Decimal(0)
    unit_cost: Price = Decimal(0)
    ingredients: list[str] = []
    # Only the EU 14: any other word would never match a guest's allergies.
    allergens: list[EU14Allergen] = []
    is_vegetarian: bool = False
    is_vegan: bool = False
    is_gluten_free: bool = False

    @field_validator("allergens", mode="before")
    @classmethod
    def _as_codes(cls, v: Any) -> Any:
        """Accept the EU 14 written as words: "Tree nuts" is tree_nuts."""
        if not isinstance(v, list):
            return v
        return [a.strip().lower().replace(" ", "_") if isinstance(a, str) else a for a in v]

    @model_validator(mode="after")
    def _allergens_win(self) -> "AIMenuItemParsed":
        """A diet claim its own allergens contradict is dropped; the owner checks the rest."""
        found = set(self.allergens)
        if found & SEAFOOD:
            self.is_vegetarian = False
        if found & ANIMAL or not self.is_vegetarian:
            self.is_vegan = False
        if "gluten" in found:
            self.is_gluten_free = False
        return self


class AIMenuIngestResult(BaseModel):
    """Top-level wrapper for VLM ingest response."""

    items: list[AIMenuItemParsed]


class MenuIngestResponse(BaseModel):
    """Response after AI menu ingest — created item IDs."""

    created_count: int
    items: list[OwnerMenuItemResponse]


# --- Analytics: brief, forecast, what-if, demo order simulation ---


class DataSources(BaseModel):
    live: int
    simulated: int


class PayForwardTotals(BaseModel):
    bought: int
    given: int


class Kpis(BaseModel):
    orders: int
    revenue: float
    aov: float
    contribution_margin: float
    margin_pct: float


class MenuEngineeringItem(BaseModel):
    item_id: str
    option_id: str | None
    name: str
    units: int
    weekly_units: float
    revenue: float
    unit_margin: float
    contribution: float
    menu_class: Literal["star", "plowhorse", "puzzle", "dog"]


class MenuThresholds(BaseModel):
    median_units: float
    median_unit_margin: float


class Pairing(BaseModel):
    a: str
    b: str
    a_name: str
    b_name: str
    orders_together: int
    lift: float


class PeakHour(BaseModel):
    hour: int
    avg_orders_per_day: float
    avg_revenue_per_day: float


class PaymentClassCounts(BaseModel):
    standard: int
    digital: int


class PaymentClassShares(BaseModel):
    standard: float
    digital: float


class TaxByRate(BaseModel):
    rate: Decimal
    tax: Decimal


class PaymentMix(BaseModel):
    """Settled bills in the window: standard (cash, bank transfer) vs digital payments."""

    bills: PaymentClassCounts
    revenue_share: PaymentClassShares
    digital_revenue_pct: float  # revenue_share.digital as a percentage, as the summary states it
    tax_by_rate: list[TaxByRate]
    digital_tax_saving: Decimal


class BacktestMetric(BaseModel):
    method: str
    wape: float | None
    mae: float | None
    n_points: int


class ForecastPoint(BaseModel):
    date: str
    item_id: str
    name: str
    daypart: Literal["lunch", "dinner"]
    forecast: float
    lo: float
    hi: float


class ForecastSummary(BaseModel):
    run_id: uuid.UUID
    method: str | None
    model_name: str | None
    history_days: int
    low_confidence: bool
    backtest: list[BacktestMetric]
    points: list[ForecastPoint]


class BriefAction(BaseModel):
    rank: int
    type: Literal["promote_puzzle", "reprice_plowhorse", "review_dog", "prep_target"]
    item_id: str | None  # menu item id, like menu_engineering[].item_id
    option_id: str | None = None  # set on a portion/size row
    item: str
    title: str
    evidence: dict[str, float | int | str]
    estimated_impact_per_week: float | None
    formula: str


class TopExtra(BaseModel):
    label: str
    count: int


class ExtrasSummary(BaseModel):
    attach_rate_pct: float
    sales: float
    top: list[TopExtra]


class DailyBriefResponse(BaseModel):
    date: str
    currency: str
    window_start: str
    window_end: str
    data_sources: DataSources
    kpis: Kpis
    menu_engineering: list[MenuEngineeringItem]
    thresholds: MenuThresholds
    pairings: list[Pairing]
    peak_hours: list[PeakHour]
    payment_mix: PaymentMix
    prices_include_tax: bool
    tax_split_by_method: bool
    service_charge_collected: Decimal
    extras: ExtrasSummary
    pay_forward: PayForwardTotals
    forecast: ForecastSummary
    actions: list[BriefAction]
    summary: str
    summary_source: Literal["llm", "template"]


class WhatIfRequest(BaseModel):
    scenario: Literal["price_change", "promotion", "demand_surge"]
    item_id: uuid.UUID | None = None
    change_pct: float | None = Field(default=None, ge=-90, le=100)
    discount_pct: float | None = Field(default=None, gt=0, le=90)
    multiplier: float | None = Field(default=None, gt=0, le=5)
    elasticity: float | None = Field(default=None, ge=-10, le=0)


class WhatIfTotals(BaseModel):
    revenue: float
    margin: float


class WhatIfResponse(BaseModel):
    scenario: str
    currency: str
    item: str | None
    window_start: str
    window_end: str
    data_sources: DataSources
    baseline: WhatIfTotals
    result: WhatIfTotals
    delta: WhatIfTotals
    assumptions: list[str]
    explanation: str
    explanation_source: Literal["llm", "template"]


class SimulateOrdersRequest(BaseModel):
    days: int = Field(default=56, ge=7, le=120)
    seed: int = 42
    promotion: bool = True


class SimulateOrdersResponse(BaseModel):
    orders_created: int
    bills_created: int
    start_date: str
    end_date: str
    assumptions: dict
