"""Dishes read from a menu photo wait for the owner's check before guests see them.

Dishes already on a menu stay on it: the column defaults to false.

Revision ID: 0027_held_dish
Revises: 0026_reviews
Create Date: 2026-12-26 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0027_held_dish"
down_revision: str | None = "0026_reviews"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "menu_item",
        sa.Column("held", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )


def downgrade() -> None:
    # Without the column every live dish is shown, so an unchecked one must not survive it.
    op.execute("UPDATE menu_item SET deleted_at = now() WHERE held AND deleted_at IS NULL")
    op.drop_column("menu_item", "held")
