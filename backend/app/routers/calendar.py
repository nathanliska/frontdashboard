import logging
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import DateTime, and_, cast, delete, func, or_, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app import metrics
from app.auth.dependencies import get_current_user, require_csrf
from app.config import settings
from app.database import get_db
from app.limiter import WRITE_LIMIT, limiter
from app.models.calendar import CalendarEvent, CalendarEventOverride, CalendarEventParticipant, CalendarTag
from app.models.dashboard import Dashboard
from app.models.share import EffectiveRole, ResourceShare
from app.models.user import User
from app.schemas.calendar import (
    CalendarEventCreate,
    CalendarEventParticipantResponse,
    CalendarEventResponse,
    CalendarEventUpdate,
    CalendarOccurrenceMutationResponse,
    CalendarOccurrenceResponse,
    CalendarOccurrenceUpdate,
    CalendarTagResponse,
    RecurrenceRule,
    TrashedEventCursor,
    TrashedEventPage,
    TrashedEventSummary,
)
from app.schemas.shares import ResourceAccessResponse
from app.services import permissions
from app.services.activity import EventType, commit_event
from app.services.calendar import (
    MAX_OCCURRENCE_WINDOW,
    MAX_RESPONSE_CANDIDATES,
    MAX_RESPONSE_OCCURRENCES,
    CalendarExpansionError,
    CalendarResponseTooLargeError,
    ExpansionBudget,
    assert_expandable,
    build_changed_occurrence,
    covered_days,
    expand_event_occurrences,
    normalize_all_day_bounds,
    starts_in_series,
)
from app.services.quota import assert_under_quota, limit_message
from app.services.shares import (
    dashboard_audience_user_ids,
    dashboard_managed_permissions_response,
    list_accessible_dashboard_ids,
    load_dashboard_access,
    raise_dashboard_managed_permissions_error,
)
from app.sse.choreography import ClientIdHeader

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/calendar", tags=["calendar"])

# One page of the trash. Nothing on the client mirrors this — the response names the next cursor.
_TRASH_PAGE_SIZE = 200


async def _get_event_access(
    event_id: uuid.UUID,
    user: User,
    db: AsyncSession,
) -> tuple[CalendarEvent, Dashboard, list[ResourceShare], EffectiveRole]:
    result = await db.execute(select(CalendarEvent).where(CalendarEvent.id == event_id, CalendarEvent.deleted_at.is_(None)))
    event = result.scalar_one_or_none()
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    dashboard, shares, role = await load_dashboard_access(event.dashboard_id, user, db)
    return event, dashboard, shares, role


async def _replace_participants(
    db: AsyncSession,
    event: CalendarEvent,
    user_ids: list[uuid.UUID],
    dashboard: Dashboard,
    shares: list[ResourceShare],
) -> None:
    """Replace the event's participant set, refusing any newcomer who is not a member.

    Ids already on the event stay legal even after an unshare — otherwise the first edit after a
    departure would force dropping the departed member, the silent rewrite FDR-006 rules out.
    """
    existing_result = await db.execute(select(CalendarEventParticipant.user_id).where(CalendarEventParticipant.calendar_event_id == event.id))
    existing_ids = set(existing_result.scalars().all())
    outsiders = set(user_ids) - existing_ids - dashboard_audience_user_ids(dashboard, shares)
    if outsiders:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Participants must be members of the dashboard",
        )
    await db.execute(delete(CalendarEventParticipant).where(CalendarEventParticipant.calendar_event_id == event.id))
    db.add_all(CalendarEventParticipant(calendar_event_id=event.id, user_id=user_id) for user_id in dict.fromkeys(user_ids))


async def _participants_by_event(
    db: AsyncSession,
    event_ids: set[uuid.UUID],
) -> dict[uuid.UUID, list[CalendarEventParticipantResponse]]:
    """Resolve participants with display names, ordered by name, for a batch of events."""
    participants: dict[uuid.UUID, list[CalendarEventParticipantResponse]] = {}
    if not event_ids:
        return participants
    rows = await db.execute(
        select(CalendarEventParticipant.calendar_event_id, User.id, User.display_name)
        .join(User, User.id == CalendarEventParticipant.user_id)
        .where(CalendarEventParticipant.calendar_event_id.in_(event_ids))
        .order_by(func.lower(User.display_name))
    )
    for event_id, user_id, display_name in rows.all():
        participants.setdefault(event_id, []).append(CalendarEventParticipantResponse(user_id=user_id, display_name=display_name))
    return participants


async def _assert_tag_on_dashboard(db: AsyncSession, tag_id: uuid.UUID, dashboard_id: uuid.UUID) -> None:
    """Refuse a tag belonging to another dashboard with a 422, the same as one that doesn't exist."""
    found = await db.scalar(select(CalendarTag.id).where(CalendarTag.id == tag_id, CalendarTag.dashboard_id == dashboard_id))
    if found is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="Tag not found on this dashboard")


async def _tags_by_id(db: AsyncSession, tag_ids: set[uuid.UUID | None]) -> dict[uuid.UUID | None, CalendarTagResponse]:
    wanted = tag_ids - {None}
    if not wanted:
        return {}
    result = await db.execute(select(CalendarTag).where(CalendarTag.id.in_(wanted)))
    return {tag.id: CalendarTagResponse.model_validate(tag) for tag in result.scalars().all()}


async def _load_event_response(db: AsyncSession, event: CalendarEvent) -> CalendarEventResponse:
    participants = await _participants_by_event(db, {event.id})
    tags = await _tags_by_id(db, {event.tag_id})
    return _event_response(event, participants.get(event.id, []), tags.get(event.tag_id))


def _event_response(
    event: CalendarEvent,
    participants: list[CalendarEventParticipantResponse],
    tag: CalendarTagResponse | None,
) -> CalendarEventResponse:
    start_date, end_date = covered_days(event.starts_at, event.ends_at, event.timezone) if event.all_day else (None, None)
    return CalendarEventResponse(
        id=event.id,
        dashboard_id=event.dashboard_id,
        title=event.title,
        description=event.description,
        location=event.location,
        starts_at=event.starts_at,
        ends_at=event.ends_at,
        timezone=event.timezone,
        all_day=event.all_day,
        start_date=start_date,
        end_date=end_date,
        created_by=event.created_by,
        updated_by=event.updated_by,
        recurrence=RecurrenceRule.model_validate(event.recurrence) if event.recurrence else None,
        participants=participants,
        tag=tag,
        created_at=event.created_at,
        updated_at=event.updated_at,
    )


def _occurrence_response(
    occurrence,
    participants: list[CalendarEventParticipantResponse],
    tag: CalendarTagResponse | None,
) -> CalendarOccurrenceResponse:
    return CalendarOccurrenceResponse(
        event_id=occurrence.event_id,
        occurrence_start=occurrence.occurrence_start,
        occurrence_end=occurrence.occurrence_end,
        original_start=occurrence.original_start,
        title=occurrence.title,
        description=occurrence.description,
        location=occurrence.location,
        timezone=occurrence.timezone,
        all_day=occurrence.all_day,
        start_date=occurrence.start_date,
        end_date=occurrence.end_date,
        created_by=occurrence.created_by,
        recurring=occurrence.recurring,
        is_exception=occurrence.is_exception,
        participants=participants,
        tag=tag,
    )


@router.post("/events", status_code=status.HTTP_201_CREATED, response_model=CalendarEventResponse)
@limiter.limit(WRITE_LIMIT)
async def create_event(
    request: Request,
    body: CalendarEventCreate,
    client_id: ClientIdHeader = None,
    _csrf: None = Depends(require_csrf),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarEventResponse:
    """Create a calendar event on an accessible dashboard."""
    dashboard, shares, role = await load_dashboard_access(body.dashboard_id, current_user, db)
    permissions.assert_can_edit(role)
    await assert_under_quota(
        db,
        model=CalendarEvent,
        resource="events",
        cap=settings.quota_events_per_user,
        scope=CalendarEvent.created_by == current_user.id,
        detail=limit_message("calendar events", settings.quota_events_per_user, reclaim="expiry"),
    )
    await assert_under_quota(
        db,
        model=CalendarEvent,
        resource="events",
        cap=settings.quota_events_per_dashboard,
        scope=CalendarEvent.dashboard_id == dashboard.id,
        detail=limit_message("events on this dashboard", settings.quota_events_per_dashboard, reclaim="expiry"),
    )

    if body.tag_id is not None:
        await _assert_tag_on_dashboard(db, body.tag_id, dashboard.id)

    starts_at = body.starts_at.astimezone(UTC)
    ends_at = body.ends_at.astimezone(UTC)
    if body.all_day:
        starts_at, ends_at = normalize_all_day_bounds(starts_at, ends_at, body.timezone)

    event = CalendarEvent(
        dashboard_id=dashboard.id,
        created_by=current_user.id,
        updated_by=current_user.id,
        tag_id=body.tag_id,
        title=body.title,
        description=body.description,
        location=body.location,
        starts_at=starts_at,
        ends_at=ends_at,
        timezone=body.timezone,
        all_day=body.all_day,
        recurrence=body.recurrence.model_dump(mode="json") if body.recurrence else None,
    )
    try:
        assert_expandable(event)
    except CalendarExpansionError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    db.add(event)
    await db.flush()
    await _replace_participants(db, event, body.participants, dashboard, shares)

    await commit_event(
        db,
        event_type=EventType.calendar_event_created,
        current_user=current_user,
        dashboard=dashboard,
        shares=shares,
        entity_type="calendar_event",
        entity_id=event.id,
        payload={"title": event.title, "recurring": event.recurrence is not None},
        client_id=client_id,
    )
    await db.refresh(event)
    return await _load_event_response(db, event)


def _too_many_occurrences() -> HTTPException:
    """A refusal rather than a truncation: a calendar missing events it never mentions is worse than one that asks."""
    metrics.CALENDAR_LISTING_REFUSALS.inc()
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail="Too many events in this window; request a shorter one or a single dashboard",
    )


@router.get("/events", response_model=list[CalendarOccurrenceResponse])
async def list_occurrences(
    window_start: datetime,
    window_end: datetime,
    dashboard_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[CalendarOccurrenceResponse]:
    """List expanded event occurrences for the requested window."""
    if window_start.tzinfo is None or window_start.utcoffset() is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="window_start must be timezone-aware")
    if window_end.tzinfo is None or window_end.utcoffset() is None:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="window_end must be timezone-aware")
    if window_end <= window_start:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="window_end must be after window_start")
    if window_end - window_start > MAX_OCCURRENCE_WINDOW:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="window cannot exceed 366 days")

    accessible_dashboard_ids = await list_accessible_dashboard_ids(current_user, db)
    if not accessible_dashboard_ids:
        return []

    if dashboard_id is not None and dashboard_id not in accessible_dashboard_ids:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dashboard not found")

    dashboard_ids = [dashboard_id] if dashboard_id is not None else accessible_dashboard_ids
    window_start = window_start.astimezone(UTC)
    window_end = window_end.astimezone(UTC)

    # Load only what could land in the window: a series is bounded by `starts_at` and, when the rule
    # carries `until`, `until + duration`. Duration is in seconds, not a days-and-time interval,
    # which lands an hour off across a DST change and drops an edit (FDR-006).
    series_duration = func.make_interval(0, 0, 0, 0, 0, 0, func.extract("epoch", CalendarEvent.ends_at - CalendarEvent.starts_at))
    series_until = cast(CalendarEvent.recurrence["until"].astext, DateTime(timezone=True))
    # `jsonb_typeof` rather than IS NOT NULL: JSONB can hold the scalar 'null', which passes an
    # IS NOT NULL test and would read as an unbounded series.
    recurring_in_window = and_(
        func.jsonb_typeof(CalendarEvent.recurrence) == "object",
        CalendarEvent.starts_at < window_end,
        or_(
            CalendarEvent.recurrence["until"].astext.is_(None),
            series_until + series_duration > window_start,
        ),
    )
    # Only the edits that can touch this window: one whose original slot falls in it (so a cancelled
    # or moved-away occurrence is still suppressed) or whose retimed slot does. Unwindowed, every edited
    # event would cost every request, and one editor's edits could refuse a whole dashboard.
    edit_start = func.coalesce(CalendarEventOverride.starts_at, CalendarEventOverride.occurrence_start)
    edit_end = func.coalesce(CalendarEventOverride.ends_at, edit_start + series_duration)
    edit_in_window = or_(
        (CalendarEventOverride.occurrence_start < window_end) & (CalendarEventOverride.occurrence_start + series_duration > window_start),
        (edit_start < window_end) & (edit_end > window_start),
    )
    has_override = select(CalendarEventOverride.id).where(CalendarEventOverride.calendar_event_id == CalendarEvent.id, edit_in_window).exists()
    result = await db.execute(
        select(CalendarEvent)
        .where(
            CalendarEvent.deleted_at.is_(None),
            CalendarEvent.dashboard_id.in_(dashboard_ids),
            or_(
                recurring_in_window,
                (CalendarEvent.starts_at < window_end) & (CalendarEvent.ends_at > window_start),
                # What makes the bounds above safe: an override can move an occurrence outside
                # its event's own times, so an edit landing in the window loads its event.
                has_override,
            ),
        )
        # One past the cap, to tell "too many" from "exactly enough" without loading the rest. No
        # ORDER BY on purpose: the extra row only ever triggers a refusal, never a truncation.
        .limit(MAX_RESPONSE_OCCURRENCES + 1)
    )
    events = list(result.scalars().all())
    if not events:
        return []
    if len(events) > MAX_RESPONSE_OCCURRENCES:
        raise _too_many_occurrences()

    event_ids = [event.id for event in events]
    overrides_result = await db.execute(
        select(CalendarEventOverride)
        .join(CalendarEvent, CalendarEvent.id == CalendarEventOverride.calendar_event_id)
        .where(CalendarEventOverride.calendar_event_id.in_(event_ids), edit_in_window)
        .limit(MAX_RESPONSE_OCCURRENCES + 1)
    )
    overrides = list(overrides_result.scalars().all())
    if len(overrides) > MAX_RESPONSE_OCCURRENCES:
        raise _too_many_occurrences()
    overrides_by_event: dict[uuid.UUID, dict[datetime, CalendarEventOverride]] = {event.id: {} for event in events}
    for override in overrides:
        overrides_by_event.setdefault(override.calendar_event_id, {})[override.occurrence_start] = override

    occurrences = []
    budget = ExpansionBudget(MAX_RESPONSE_CANDIDATES)
    for event in events:
        try:
            occurrences.extend(expand_event_occurrences(event, overrides_by_event.get(event.id, {}), window_start, window_end, budget))
        except CalendarResponseTooLargeError:
            raise _too_many_occurrences() from None
        except CalendarExpansionError as exc:
            # One event the write-time check did not exist for cannot take the shared calendar
            # down with it. The counter is the signal to go and find it.
            metrics.CALENDAR_EXPANSION_SKIPS.inc()
            logger.warning("calendar event %s left out of a listing: %s", event.id, exc)
        # Checked per event rather than after the loop: the expansion is the cost being refused.
        if len(occurrences) > MAX_RESPONSE_OCCURRENCES:
            raise _too_many_occurrences()

    occurrences.sort(key=lambda occurrence: (occurrence.occurrence_start, occurrence.title.lower()))
    participants = await _participants_by_event(db, {occurrence.event_id for occurrence in occurrences})
    tag_ids = {event.id: event.tag_id for event in events}
    tags = await _tags_by_id(db, set(tag_ids.values()))
    return [
        _occurrence_response(occurrence, participants.get(occurrence.event_id, []), tags.get(tag_ids[occurrence.event_id]))
        for occurrence in occurrences
    ]


# Declared above `/events/{event_id}`: FastAPI matches in definition order, so below it "trash"
# is read as an event id and answers 422 instead of this listing. A test pins the ordering.
@router.get("/events/trash", response_model=TrashedEventPage)
async def event_trash(
    dashboard_id: uuid.UUID | None = Query(default=None),
    before: datetime | None = Query(default=None),
    before_id: uuid.UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TrashedEventPage:
    """One page of trashed events the caller can see, newest first, with their purge deadline.

    Scoped by dashboard access, not authorship: whoever can edit the dashboard put it there and can
    take it back. Events under a trashed dashboard are excluded — they return with it.

    Paged by cursor, not offset: the caller restores and purges from this very list, so an offset
    would slide rows across the page boundary and skip them. `before`/`before_id` are the last row
    of the previous page and must be given together.
    """
    if (before is None) != (before_id is None):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="before and before_id must be given together",
        )
    # A naive value would be read as UTC and page from the wrong instant, skipping rows — the one
    # failure a recovery list may not have. The window params above reject naive for the same reason.
    if before is not None and (before.tzinfo is None or before.utcoffset() is None):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="before must be timezone-aware")

    accessible_dashboard_ids = await list_accessible_dashboard_ids(current_user, db)
    if not accessible_dashboard_ids:
        return TrashedEventPage(items=[])

    if dashboard_id is not None:
        if dashboard_id not in accessible_dashboard_ids:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dashboard not found")
        dashboard_ids = [dashboard_id]
    else:
        dashboard_ids = accessible_dashboard_ids

    # `id` breaks ties on identical deleted_at — without it the sort is not total and a cursor can
    # step over or repeat rows deleted in the same transaction.
    stmt = (
        select(CalendarEvent)
        .where(CalendarEvent.deleted_at.is_not(None), CalendarEvent.dashboard_id.in_(dashboard_ids))
        .order_by(CalendarEvent.deleted_at.desc(), CalendarEvent.id.desc())
        # One past the page: whether the extra row came back is what decides `next_cursor`, so the
        # client is told there is more rather than inferring it from a page size it has to mirror.
        .limit(_TRASH_PAGE_SIZE + 1)
    )
    if before is not None and before_id is not None:
        stmt = stmt.where(tuple_(CalendarEvent.deleted_at, CalendarEvent.id) < (before, before_id))

    result = await db.execute(stmt)
    events = list(result.scalars().all())
    has_more = len(events) > _TRASH_PAGE_SIZE
    del events[_TRASH_PAGE_SIZE:]

    retention = timedelta(days=settings.trash_retention_days)
    summaries: list[TrashedEventSummary] = []
    for event in events:
        # The WHERE guarantees deleted_at; the assert narrows the Optional for the type checker.
        assert event.deleted_at is not None
        summaries.append(
            TrashedEventSummary(
                id=event.id,
                dashboard_id=event.dashboard_id,
                title=event.title,
                starts_at=event.starts_at,
                start_date=covered_days(event.starts_at, event.ends_at, event.timezone)[0] if event.all_day else None,
                recurring=event.recurrence is not None,
                deleted_at=event.deleted_at,
                purge_at=event.deleted_at + retention,
            )
        )

    last = summaries[-1] if summaries else None
    next_cursor = TrashedEventCursor(deleted_at=last.deleted_at, id=last.id) if has_more and last else None
    return TrashedEventPage(items=summaries, next_cursor=next_cursor)


@router.get("/events/{event_id}", response_model=CalendarEventResponse)
async def get_event(
    event_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarEventResponse:
    """Return a single calendar event the caller can access."""
    event, _dashboard, _shares, _role = await _get_event_access(event_id, current_user, db)
    return await _load_event_response(db, event)


@router.patch("/events/{event_id}", response_model=CalendarEventResponse)
@limiter.limit(WRITE_LIMIT)
async def update_event(
    request: Request,
    event_id: uuid.UUID,
    body: CalendarEventUpdate,
    client_id: ClientIdHeader = None,
    _csrf: None = Depends(require_csrf),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarEventResponse:
    """Update calendar event metadata and broadcast the change."""
    event, dashboard, shares, role = await _get_event_access(event_id, current_user, db)
    permissions.assert_can_edit(role)
    old_slots = (event.starts_at, event.timezone, event.recurrence)

    if body.title is not None:
        event.title = body.title
    if "description" in body.model_fields_set:
        event.description = body.description
    if "location" in body.model_fields_set:
        event.location = body.location
    if body.starts_at is not None:
        event.starts_at = body.starts_at.astimezone(UTC)
    if body.ends_at is not None:
        event.ends_at = body.ends_at.astimezone(UTC)
    if event.ends_at <= event.starts_at:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="ends_at must be after starts_at")
    if body.timezone is not None:
        event.timezone = body.timezone
    if body.all_day is not None:
        event.all_day = body.all_day
    if event.all_day:
        # After every field is settled: the snap depends on the timezone, which this same request
        # may have just changed. Turning all_day *off* deliberately leaves the times alone.
        event.starts_at, event.ends_at = normalize_all_day_bounds(event.starts_at, event.ends_at, event.timezone)
    if "recurrence" in body.model_fields_set:
        if body.recurrence and body.recurrence.until and body.recurrence.until <= event.starts_at:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail="recurrence until must be after starts_at")
        event.recurrence = body.recurrence.model_dump(mode="json") if body.recurrence else None
    if "tag_id" in body.model_fields_set:
        if body.tag_id is not None:
            await _assert_tag_on_dashboard(db, body.tag_id, dashboard.id)
        event.tag_id = body.tag_id
    if body.participants is not None:
        await _replace_participants(db, event, body.participants, dashboard, shares)
    event.updated_by = current_user.id

    try:
        assert_expandable(event)
        if (event.starts_at, event.timezone, event.recurrence) != old_slots:
            await _drop_stranded_overrides(db, event, agreed=body.drop_changed_dates)
    except CalendarExpansionError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    await commit_event(
        db,
        event_type=EventType.calendar_event_updated,
        current_user=current_user,
        dashboard=dashboard,
        shares=shares,
        entity_type="calendar_event",
        entity_id=event.id,
        payload={"title": event.title, "recurring": event.recurrence is not None},
        client_id=client_id,
    )
    await db.refresh(event)
    return await _load_event_response(db, event)


async def _drop_stranded_overrides(db: AsyncSession, event: CalendarEvent, *, agreed: bool) -> None:
    """Delete the overrides whose occurrence the event's new schedule no longer has.

    Left in place, a skipped date would come back and an edited one would show beside the date that
    replaced it. Raises 409 with the number of them unless the caller `agreed` to lose them.
    """
    result = await db.execute(select(CalendarEventOverride.occurrence_start).where(CalendarEventOverride.calendar_event_id == event.id))
    starts = set(result.scalars().all())
    stranded = starts - starts_in_series(event, starts)
    if not stranded:
        return
    if not agreed:
        one = "1 date was skipped or changed on its own. Saving this loses that change."
        many = f"{len(stranded):,} dates were skipped or changed on their own. Saving this loses those changes."
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=one if len(stranded) == 1 else many)
    await db.execute(
        delete(CalendarEventOverride).where(
            CalendarEventOverride.calendar_event_id == event.id,
            CalendarEventOverride.occurrence_start.in_(stranded),
        )
    )


@router.patch("/events/{event_id}/occurrences", response_model=CalendarOccurrenceMutationResponse)
@limiter.limit(WRITE_LIMIT)
async def update_occurrence(
    request: Request,
    event_id: uuid.UUID,
    body: CalendarOccurrenceUpdate,
    client_id: ClientIdHeader = None,
    _csrf: None = Depends(require_csrf),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarOccurrenceMutationResponse:
    """Set what one date of a series does differently, replacing what it did before."""
    event, dashboard, shares, role = await _get_event_access(event_id, current_user, db)
    if event.recurrence is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only recurring events support occurrence overrides")
    permissions.assert_can_edit(role)

    original_start = body.occurrence_start.astimezone(UTC)
    try:
        in_series = starts_in_series(event, {original_start})
    except CalendarExpansionError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    if not in_series:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This date is no longer part of the series. It may have been rescheduled.")

    result = await db.execute(
        select(CalendarEventOverride).where(
            CalendarEventOverride.calendar_event_id == event.id,
            CalendarEventOverride.occurrence_start == original_start,
        )
    )
    override = result.scalar_one_or_none()
    if body.follows_series:
        if override is not None:
            await db.delete(override)
            override = None
    elif override is None:
        await assert_under_quota(
            db,
            model=CalendarEventOverride,
            resource="overrides",
            cap=settings.quota_overrides_per_event,
            scope=CalendarEventOverride.calendar_event_id == event.id,
            detail=(
                f"This series already has {settings.quota_overrides_per_event:,} edited occurrences. Change one of those, or create a separate event."
            ),
        )
        override = CalendarEventOverride(
            calendar_event_id=event.id,
            created_by=current_user.id,
            updated_by=current_user.id,
            occurrence_start=original_start,
        )
        db.add(override)

    if override is not None:
        override.cancelled = body.cancelled
        override.title = body.title
        override.description = body.description
        override.location = body.location
        override.starts_at = body.starts_at.astimezone(UTC) if body.starts_at is not None else None
        override.ends_at = body.ends_at.astimezone(UTC) if body.ends_at is not None else None
        override.timezone = body.timezone
        override.all_day = body.all_day
        override.updated_by = current_user.id
    try:
        occurrence = build_changed_occurrence(event, override, original_start)
    except CalendarExpansionError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    await commit_event(
        db,
        event_type=EventType.calendar_event_occurrence_cancelled if body.cancelled else EventType.calendar_event_occurrence_updated,
        current_user=current_user,
        dashboard=dashboard,
        shares=shares,
        entity_type="calendar_event",
        entity_id=event.id,
        payload={"title": event.title, "occurrence_start": original_start.isoformat()},
        client_id=client_id,
    )

    if not occurrence:
        return CalendarOccurrenceMutationResponse(cancelled=True, occurrence=None)
    return CalendarOccurrenceMutationResponse(
        cancelled=False,
        occurrence=_occurrence_response(
            occurrence,
            (await _participants_by_event(db, {event.id})).get(event.id, []),
            (await _tags_by_id(db, {event.tag_id})).get(event.tag_id),
        ),
    )


@router.delete("/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(WRITE_LIMIT)
async def delete_event(
    request: Request,
    event_id: uuid.UUID,
    client_id: ClientIdHeader = None,
    _csrf: None = Depends(require_csrf),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Soft-delete a calendar event and notify dashboard subscribers.

    Recoverable through `restore_event` until the reaper purges it; the client surfaces that as an
    undo on the confirmation toast.
    """
    event, dashboard, shares, role = await _get_event_access(event_id, current_user, db)
    permissions.assert_can_edit(role)

    event.deleted_at = datetime.now(UTC)
    event.updated_by = current_user.id
    await commit_event(
        db,
        event_type=EventType.calendar_event_deleted,
        current_user=current_user,
        dashboard=dashboard,
        shares=shares,
        entity_type="calendar_event",
        entity_id=event.id,
        payload={"title": event.title},
        client_id=client_id,
    )


@router.post("/events/{event_id}/restore", response_model=CalendarEventResponse)
@limiter.limit(WRITE_LIMIT)
async def restore_event(
    request: Request,
    event_id: uuid.UUID,
    client_id: ClientIdHeader = None,
    _csrf: None = Depends(require_csrf),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarEventResponse:
    """Bring a deleted event back until the reaper purges it.

    Restores rather than recreates, so recurrence, per-occurrence overrides and participants return
    with it — the reason an event is tombstoned where a list item is not (ADR-007). Loaded here
    rather than through `_get_event_access`, which cannot see a deleted row.
    """
    result = await db.execute(select(CalendarEvent).where(CalendarEvent.id == event_id, CalendarEvent.deleted_at.is_not(None)))
    event = result.scalar_one_or_none()
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    dashboard, shares, role = await load_dashboard_access(event.dashboard_id, current_user, db)
    permissions.assert_can_edit(role)

    event.deleted_at = None
    event.updated_by = current_user.id
    await commit_event(
        db,
        event_type=EventType.calendar_event_created,
        current_user=current_user,
        dashboard=dashboard,
        shares=shares,
        entity_type="calendar_event",
        entity_id=event.id,
        payload={"title": event.title, "restored": True},
        client_id=client_id,
    )
    await db.refresh(event)
    return await _load_event_response(db, event)


@router.delete("/events/{event_id}/trash", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(WRITE_LIMIT)
async def purge_trashed_event(
    request: Request,
    event_id: uuid.UUID,
    _csrf: None = Depends(require_csrf),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete a trashed event outright, ahead of the reaper.

    One statement, unlike `purge_dashboard`: overrides, participants and reminders all carry
    ON DELETE CASCADE, so the row takes them with it. Needs edit on the live parent dashboard, and
    broadcasts nothing — the event is already invisible outside the trash view.
    """
    result = await db.execute(select(CalendarEvent).where(CalendarEvent.id == event_id, CalendarEvent.deleted_at.is_not(None)))
    event = result.scalar_one_or_none()
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")

    _dashboard, _shares, role = await load_dashboard_access(event.dashboard_id, current_user, db)
    permissions.assert_can_edit(role)

    await db.delete(event)
    await db.commit()


@router.get("/events/{event_id}/shares", response_model=ResourceAccessResponse)
async def list_event_shares(
    event_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResourceAccessResponse:
    """Show that event access is inherited from the parent dashboard."""
    _event, dashboard, _shares, _role = await _get_event_access(event_id, current_user, db)
    return dashboard_managed_permissions_response(dashboard)


@router.post("/events/{event_id}/shares", status_code=status.HTTP_201_CREATED)
@limiter.limit(WRITE_LIMIT)
async def add_event_share(
    request: Request,
    event_id: uuid.UUID,
    _csrf: None = Depends(require_csrf),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Reject direct event sharing because dashboards own permissions."""
    await _get_event_access(event_id, current_user, db)
    raise_dashboard_managed_permissions_error("Event")


@router.patch("/events/{event_id}/shares/{share_id}")
@limiter.limit(WRITE_LIMIT)
async def update_event_share(
    request: Request,
    event_id: uuid.UUID,
    share_id: uuid.UUID,  # noqa: ARG001
    _csrf: None = Depends(require_csrf),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Reject direct event share updates because dashboards own permissions."""
    await _get_event_access(event_id, current_user, db)
    raise_dashboard_managed_permissions_error("Event")


@router.delete("/events/{event_id}/shares/{share_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(WRITE_LIMIT)
async def delete_event_share(
    request: Request,
    event_id: uuid.UUID,
    share_id: uuid.UUID,  # noqa: ARG001
    _csrf: None = Depends(require_csrf),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Reject direct event share deletion because dashboards own permissions."""
    await _get_event_access(event_id, current_user, db)
    raise_dashboard_managed_permissions_error("Event")
