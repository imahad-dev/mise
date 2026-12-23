"""A guest's private review of one settled bill, and their thumbs per dish."""

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base


class Review(Base):
    __tablename__ = "review"
    __table_args__ = (
        CheckConstraint("stars BETWEEN 1 AND 5", name="chk_review_stars"),
        CheckConstraint("char_length(comment) <= 500", name="chk_review_comment"),
        UniqueConstraint("bill_id", "guest_session_id", name="uq_review_bill_session"),
        Index("idx_review_restaurant_created", "restaurant_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    restaurant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("restaurant.id", ondelete="CASCADE"), nullable=False
    )
    bill_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("bills.id", ondelete="CASCADE"), nullable=False
    )
    # Only to allow one review per phone; never shown to anyone.
    guest_session_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("guest_session.id", ondelete="SET NULL"), nullable=True
    )
    stars: Mapped[int] = mapped_column(Integer, nullable=False)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class ReviewDish(Base):
    __tablename__ = "review_dish"

    review_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("review.id", ondelete="CASCADE"), primary_key=True
    )
    menu_item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("menu_item.id", ondelete="RESTRICT"), primary_key=True
    )
    # The order line's kitchen_name, so the owner reads one language and old reviews never change.
    name: Mapped[str] = mapped_column(Text, nullable=False)
    liked: Mapped[bool] = mapped_column(Boolean, nullable=False)
