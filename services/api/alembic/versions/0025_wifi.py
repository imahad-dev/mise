"""Venue Wi-Fi for the waiter (waiter extras).

Revision ID: 0025_wifi
Revises: 0024_spice_level
Create Date: 2026-12-21 09:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0025_wifi"
down_revision: str | None = "0024_spice_level"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("restaurant", sa.Column("wifi_name", sa.Text(), nullable=True))
    op.add_column("restaurant", sa.Column("wifi_password", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("restaurant", "wifi_password")
    op.drop_column("restaurant", "wifi_name")
