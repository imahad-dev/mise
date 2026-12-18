"""Serving size per dish and per size (voice waiter).

Revision ID: 0023_serves
Revises: 0022_label_translations
Create Date: 2026-12-07 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0023_serves"
down_revision: str | None = "0022_label_translations"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Both null = unknown; a max needs a min and is never below it.
RULE = (
    "(serves_min IS NULL AND serves_max IS NULL) OR "
    "(serves_min IS NOT NULL AND serves_min >= 1 AND "
    "(serves_max IS NULL OR serves_max >= serves_min))"
)
CONSTRAINTS = {
    "menu_item": "chk_menu_item_serves",
    "menu_item_option": "chk_menu_item_option_serves",
}


def upgrade() -> None:
    for table, name in CONSTRAINTS.items():
        op.add_column(table, sa.Column("serves_min", sa.Integer(), nullable=True))
        op.add_column(table, sa.Column("serves_max", sa.Integer(), nullable=True))
        op.create_check_constraint(name, table, RULE)


def downgrade() -> None:
    for table, name in CONSTRAINTS.items():
        op.drop_constraint(name, table, type_="check")
        op.drop_column(table, "serves_max")
        op.drop_column(table, "serves_min")
