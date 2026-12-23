"""Guest reviews and the venue's Google review link.

Revision ID: 0026_reviews
Revises: 0025_wifi
Create Date: 2026-12-22 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0026_reviews"
down_revision: str | None = "0025_wifi"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)


def upgrade() -> None:
    op.add_column("restaurant", sa.Column("google_review_url", sa.Text(), nullable=True))
    op.create_table(
        "review",
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "restaurant_id",
            UUID,
            sa.ForeignKey("restaurant.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("bill_id", UUID, sa.ForeignKey("bills.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "guest_session_id",
            UUID,
            sa.ForeignKey("guest_session.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("stars", sa.Integer(), nullable=False),
        sa.Column("comment", sa.Text(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint("stars BETWEEN 1 AND 5", name="chk_review_stars"),
        sa.CheckConstraint("char_length(comment) <= 500", name="chk_review_comment"),
        sa.UniqueConstraint("bill_id", "guest_session_id", name="uq_review_bill_session"),
    )
    op.create_index("idx_review_restaurant_created", "review", ["restaurant_id", "created_at"])
    op.create_table(
        "review_dish",
        sa.Column(
            "review_id", UUID, sa.ForeignKey("review.id", ondelete="CASCADE"), primary_key=True
        ),
        sa.Column(
            "menu_item_id",
            UUID,
            sa.ForeignKey("menu_item.id", ondelete="RESTRICT"),
            primary_key=True,
        ),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("liked", sa.Boolean(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("review_dish")
    op.drop_table("review")
    op.drop_column("restaurant", "google_review_url")
