"""Calendar tags: a dashboard's own named, colored kinds of event (FDR-006 §7)."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import get_current_user, require_csrf
from app.config import settings
from app.database import get_db
from app.limiter import WRITE_LIMIT, limiter
from app.models.calendar import CalendarTag
from app.models.dashboard import Dashboard
from app.models.share import ResourceShare
from app.models.user import User
from app.schemas.calendar import CalendarTagCreate, CalendarTagResponse, CalendarTagUpdate
from app.services import permissions
from app.services.activity import EventType, commit_event
from app.services.quota import assert_under_quota, limit_message
from app.services.shares import load_dashboard_access
from app.sse.choreography import ClientIdHeader

router = APIRouter(prefix="/calendar/tags", tags=["calendar"])


async def _load_editable_tag(tag_id: uuid.UUID, user: User, db: AsyncSession) -> tuple[CalendarTag, Dashboard, list[ResourceShare]]:
    tag = await db.get(CalendarTag, tag_id)
    if tag is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found")
    dashboard, shares, role = await load_dashboard_access(tag.dashboard_id, user, db)
    permissions.assert_can_edit(role)
    return tag, dashboard, shares


async def _flush_unique_name(db: AsyncSession) -> None:
    """Flush the staged tag, turning the unique index's refusal into a 409."""
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This dashboard already has a tag with that name",
        ) from exc


@router.get("", response_model=list[CalendarTagResponse])
async def list_tags(
    dashboard_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CalendarTag]:
    """List a dashboard's tags by name."""
    await load_dashboard_access(dashboard_id, current_user, db)
    result = await db.execute(select(CalendarTag).where(CalendarTag.dashboard_id == dashboard_id).order_by(func.lower(CalendarTag.name)))
    return list(result.scalars().all())


@router.post("", status_code=status.HTTP_201_CREATED, response_model=CalendarTagResponse)
@limiter.limit(WRITE_LIMIT)
async def create_tag(
    request: Request,
    body: CalendarTagCreate,
    client_id: ClientIdHeader = None,
    _csrf: None = Depends(require_csrf),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarTagResponse:
    """Create a tag on a dashboard the caller can edit."""
    dashboard, shares, role = await load_dashboard_access(body.dashboard_id, current_user, db)
    permissions.assert_can_edit(role)
    await assert_under_quota(
        db,
        model=CalendarTag,
        resource="tags",
        cap=settings.quota_tags_per_dashboard,
        scope=CalendarTag.dashboard_id == dashboard.id,
        detail=limit_message("tags on this dashboard", settings.quota_tags_per_dashboard, reclaim="immediate"),
    )
    tag = CalendarTag(dashboard_id=dashboard.id, name=body.name, color=body.color)
    db.add(tag)
    await _flush_unique_name(db)
    response = CalendarTagResponse.model_validate(tag)
    await commit_event(
        db,
        event_type=EventType.calendar_tag_created,
        current_user=current_user,
        dashboard=dashboard,
        shares=shares,
        entity_type="calendar_tag",
        entity_id=tag.id,
        payload={"name": tag.name},
        client_id=client_id,
    )
    return response


@router.patch("/{tag_id}", response_model=CalendarTagResponse)
@limiter.limit(WRITE_LIMIT)
async def update_tag(
    request: Request,
    tag_id: uuid.UUID,
    body: CalendarTagUpdate,
    client_id: ClientIdHeader = None,
    _csrf: None = Depends(require_csrf),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarTagResponse:
    """Rename or recolor a tag; every event using it follows."""
    tag, dashboard, shares = await _load_editable_tag(tag_id, current_user, db)
    if body.name is not None:
        tag.name = body.name
    if body.color is not None:
        tag.color = body.color
    await _flush_unique_name(db)
    response = CalendarTagResponse(id=tag_id, name=tag.name, color=tag.color)
    await commit_event(
        db,
        event_type=EventType.calendar_tag_updated,
        current_user=current_user,
        dashboard=dashboard,
        shares=shares,
        entity_type="calendar_tag",
        entity_id=tag_id,
        payload={"name": response.name},
        client_id=client_id,
    )
    return response


@router.delete("/{tag_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(WRITE_LIMIT)
async def delete_tag(
    request: Request,
    tag_id: uuid.UUID,
    client_id: ClientIdHeader = None,
    _csrf: None = Depends(require_csrf),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete a tag outright. Its events stay, untagged, through the foreign key's SET NULL."""
    tag, dashboard, shares = await _load_editable_tag(tag_id, current_user, db)
    name = tag.name
    await db.delete(tag)
    await commit_event(
        db,
        event_type=EventType.calendar_tag_deleted,
        current_user=current_user,
        dashboard=dashboard,
        shares=shares,
        entity_type="calendar_tag",
        entity_id=tag_id,
        payload={"name": name},
        client_id=client_id,
    )
