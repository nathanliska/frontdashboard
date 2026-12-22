"""Activity event logging service.

log_event() adds an ActivityEvent to the current DB session without committing.
The caller is responsible for committing — this keeps the event in the same
transaction as the mutation that triggered it.
"""

import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import ActivityEvent, EventType
from app.models.dashboard import Dashboard
from app.models.share import ResourceShare
from app.models.user import User
from app.services.shares import dashboard_fanout
from app.sse.choreography import commit_and_broadcast
from app.sse.events import build_activity_sse_dict


async def build_event_message(
    db: AsyncSession,
    *,
    event_type: EventType,
    current_user: User,
    dashboard: Dashboard,
    entity_type: str,
    entity_id: uuid.UUID,
    payload: dict[str, Any] | None = None,
    client_id: str | None = None,
    entity_version: int = 1,
) -> dict:
    """Log an activity row for a dashboard-scoped write and return the frame that announces it."""
    event_payload = {"dashboard_id": str(dashboard.id), **(payload or {})}
    if client_id is not None:
        event_payload["origin_client_id"] = client_id
    activity = log_event(
        db,
        event_type=event_type,
        actor_id=current_user.id,
        actor_display_name=current_user.display_name,
        entity_type=entity_type,
        entity_id=entity_id,
        entity_version=entity_version,
        payload=event_payload,
    )
    return await build_activity_sse_dict(db, activity)


async def commit_event(
    db: AsyncSession,
    *,
    event_type: EventType,
    current_user: User,
    dashboard: Dashboard,
    shares: list[ResourceShare],
    entity_type: str,
    entity_id: uuid.UUID,
    payload: dict[str, Any] | None = None,
    client_id: str | None = None,
    entity_version: int = 1,
) -> None:
    """Commit a dashboard-scoped write with its activity row, then announce it to the dashboard's audience.

    Stage every change first: this is the transaction's one commit. A write that also notifies
    someone builds its frames and calls `commit_and_broadcast` itself.
    """
    message = await build_event_message(
        db,
        event_type=event_type,
        current_user=current_user,
        dashboard=dashboard,
        entity_type=entity_type,
        entity_id=entity_id,
        payload=payload,
        client_id=client_id,
        entity_version=entity_version,
    )
    await commit_and_broadcast(db, actor_id=current_user.id, fanouts=[dashboard_fanout(message, dashboard, shares)])


def log_event(
    db: AsyncSession,
    *,
    event_type: EventType | str,
    actor_id: uuid.UUID,
    actor_display_name: str,
    entity_type: str,
    entity_id: uuid.UUID,
    entity_version: int = 1,
    payload: dict | None = None,
) -> ActivityEvent:
    """Stage an ActivityEvent. Must be followed by db.commit() in the caller."""
    event = ActivityEvent(
        event_type=str(event_type),
        actor_id=actor_id,
        actor_display_name=actor_display_name,
        entity_type=entity_type,
        entity_id=entity_id,
        entity_version=entity_version,
        payload=payload or {},
    )
    db.add(event)
    return event


async def entity_types_changed_since(
    db: AsyncSession,
    last_event_id: int,
    visible_dashboard_ids: set[uuid.UUID],
    *,
    limit: int = 500,
) -> set[str] | None:
    """Return which kinds of thing changed on visible dashboards since the mark.

    None means "more than `limit` events happened", so the answer is unknown and the caller must
    fall back to resyncing everything. The scan is bounded rather than indexed on purpose: an
    expression index on the payload would tax every write to serve reconnects.
    """
    rows = (
        await db.execute(
            select(ActivityEvent.entity_type, ActivityEvent.payload)
            .where(ActivityEvent.event_id > last_event_id)
            .order_by(ActivityEvent.event_id)
            .limit(limit + 1)
        )
    ).all()

    if len(rows) > limit:
        return None

    visible = {str(dashboard_id) for dashboard_id in visible_dashboard_ids}
    return {entity_type for entity_type, payload in rows if (payload or {}).get("dashboard_id") in visible}


async def current_event_id(db: AsyncSession) -> int | None:
    """Return the log's high-water mark, or None when nothing has been logged yet.

    Uncommitted rows are invisible, so this is the newest event any client could have been sent.
    `event_id` is indexed, so the aggregate resolves to a single-row index scan.
    """
    return await db.scalar(select(func.max(ActivityEvent.event_id)))
