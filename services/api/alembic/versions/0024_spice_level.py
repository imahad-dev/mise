"""Spice level per dish (smart waiter).

Revision ID: 0024_spice_level
Revises: 0023_serves
Create Date: 2026-12-13 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0024_spice_level"
down_revision: str | None = "0023_serves"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 0 none, 1 mild, 2 medium, 3 hot; NULL = the venue has not said.
    op.add_column("menu_item", sa.Column("spice_level", sa.SmallInteger(), nullable=True))
    op.create_check_constraint(
        "chk_menu_item_spice_level",
        "menu_item",
        "spice_level IS NULL OR spice_level BETWEEN 0 AND 3",
    )


def downgrade() -> None:
    op.drop_constraint("chk_menu_item_spice_level", "menu_item", type_="check")
    op.drop_column("menu_item", "spice_level")
