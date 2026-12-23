"""Restaurant database model."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import Boolean, CheckConstraint, DateTime, Integer, Numeric, Text, func, text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.database import Base


class Restaurant(Base):
    __tablename__ = "restaurant"
    __table_args__ = (
        CheckConstraint(
            "(default_language = ANY(languages)) IS TRUE", name="chk_restaurant_default_language"
        ),
        CheckConstraint(
            "service_charge_rate >= 0 AND service_charge_rate <= 0.20",
            name="chk_restaurant_service_charge_rate",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    slug: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    timezone: Mapped[str] = mapped_column(
        Text, nullable=False, server_default=text("'Europe/Rome'")
    )
    currency: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("'EUR'"))
    city: Mapped[str | None] = mapped_column(Text, nullable=True)
    tax_jurisdiction: Mapped[str | None] = mapped_column(Text, nullable=True)
    service_extra_label: Mapped[str | None] = mapped_column(Text, nullable=True)
    pickup_prefix: Mapped[str | None] = mapped_column(Text, nullable=True)
    sitting_code_required: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=text("false")
    )
    first_order_cap_multiplier: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, server_default=text("4")
    )
    # Optional service charge on table bills, 0-0.20; only where the jurisdiction allows it.
    service_charge_rate: Mapped[Decimal] = mapped_column(
        Numeric(4, 4), nullable=False, server_default=text("0")
    )
    # Given by the waiter only to guests at an open table; never sent to a model.
    wifi_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    wifi_password: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Shown to every guest who can review, whatever they rate.
    google_review_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"))
    languages: Mapped[list[str]] = mapped_column(
        ARRAY(Text),
        nullable=False,
        server_default=text("'{en}'"),
    )
    default_language: Mapped[str] = mapped_column(Text, nullable=False, server_default=text("'en'"))
    menu_version: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    onboarding: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        server_default=text("'{}'::jsonb"),
    )
    payment_details: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        server_default=text("'{}'::jsonb"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    # Relationships
    tables: Mapped[list["DiningTable"]] = relationship(  # noqa: F821
        "DiningTable",
        back_populates="restaurant",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="raise",
    )
    menu_items: Mapped[list["MenuItem"]] = relationship(  # noqa: F821
        "MenuItem",
        back_populates="restaurant",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="raise",
    )
    guest_sessions: Mapped[list["GuestSession"]] = relationship(  # noqa: F821
        "GuestSession",
        back_populates="restaurant",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="raise",
    )
    orders: Mapped[list["Order"]] = relationship(  # noqa: F821
        "Order",
        back_populates="restaurant",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="raise",
    )
    audit_logs: Mapped[list["AuditLog"]] = relationship(  # noqa: F821
        "AuditLog",
        back_populates="restaurant",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="raise",
    )
