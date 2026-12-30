"""add calendar tags

Revision ID: i4k6m8o0q2s4
Revises: h3j5l7n9p1s3
Create Date: 2026-12-28

Additive: a new table and a nullable column. See docs/runbooks/rollback.md to roll back past it.
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "i4k6m8o0q2s4"
down_revision: str | Sequence[str] | None = "h3j5l7n9p1s3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create the tags table and point events at it."""
    op.create_table(
        "calendar_tags",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "dashboard_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("dashboards.id", ondelete="CASCADE", name="fk_calendar_tags_dashboard"),
            nullable=False,
        ),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("color", sa.String(20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("uq_calendar_tags_dashboard_name", "calendar_tags", ["dashboard_id", sa.text("lower(name)")], unique=True)
    op.add_column("calendar_events", sa.Column("tag_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key("fk_calendar_events_tag", "calendar_events", "calendar_tags", ["tag_id"], ["id"], ondelete="SET NULL")
    op.create_index("ix_calendar_events_tag_id", "calendar_events", ["tag_id"])


def downgrade() -> None:
    """Drop the column and the table."""
    op.drop_index("ix_calendar_events_tag_id", table_name="calendar_events")
    op.drop_constraint("fk_calendar_events_tag", "calendar_events", type_="foreignkey")
    op.drop_column("calendar_events", "tag_id")
    op.drop_index("uq_calendar_tags_dashboard_name", table_name="calendar_tags")
    op.drop_table("calendar_tags")
