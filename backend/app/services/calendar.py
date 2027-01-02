import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from itertools import islice
from zoneinfo import ZoneInfo

from app.models.calendar import CalendarEvent, CalendarEventOverride

MAX_EVENT_OCCURRENCES = 2000
# Per request, because the per-event budget and the quotas multiply. Two numbers because the costs
# differ tenfold: a kept occurrence is memory and response, a walked candidate only CPU. Each is
# about half a second on the only worker (FDR-006 §1). Kept stays under asyncpg's 32,767 binds.
MAX_RESPONSE_OCCURRENCES = 20_000
MAX_RESPONSE_CANDIDATES = 200_000
MAX_OCCURRENCE_WINDOW = timedelta(days=366)
MAX_OCCURRENCE_DURATION = timedelta(days=31)
_RANGE_MESSAGE = "An event extends beyond the supported date range. Adjust its dates or timezone."
_DURATION_MESSAGE = "A repeating event's occurrence cannot be longer than 31 days. Shorten it, or make it a one-off event."
_BUDGET_MESSAGE = "An event produces too many occurrences. Shorten its duration or recurrence range."


class CalendarExpansionError(ValueError):
    """An event cannot be expanded safely within the requested window."""


class CalendarResponseTooLargeError(ValueError):
    """The whole listing, not one event, is more than a request may cost."""


class ExpansionBudget:
    """Candidates one request may still walk, shared across every event it expands.

    Counted where the walk happens rather than after it, since a series that ended before the
    window walks its whole `count` to find that out and keeps nothing a later check could see.
    """

    def __init__(self, candidates: int) -> None:
        self.remaining = candidates

    def spend(self, walked: int) -> None:
        self.remaining -= walked
        if self.remaining < 0:
            raise CalendarResponseTooLargeError


@dataclass(slots=True)
class ExpandedOccurrence:
    event_id: uuid.UUID
    occurrence_start: datetime
    occurrence_end: datetime
    original_start: datetime
    title: str
    description: str | None
    location: str | None
    timezone: str
    all_day: bool
    start_date: date | None
    end_date: date | None
    created_by: uuid.UUID
    recurring: bool
    is_exception: bool


def expand_event_occurrences(
    event: CalendarEvent,
    overrides_by_start: dict[datetime, CalendarEventOverride],
    window_start: datetime,
    window_end: datetime,
    budget: ExpansionBudget | None = None,
) -> list[ExpandedOccurrence]:
    """Expand a bounded series or raise CalendarExpansionError instead of exhausting the worker.

    With a `budget`, also raises CalendarResponseTooLargeError once the request as a whole has
    walked more than it may — and stops walking there, rather than finishing the series first.
    """
    duration = event.ends_at - event.starts_at
    # One past whichever bound is nearer, so the walk ends where the first refusal would.
    walk_limit = MAX_EVENT_OCCURRENCES if budget is None else min(MAX_EVENT_OCCURRENCES, budget.remaining)
    try:
        starts = [event.starts_at] if not event.recurrence else list(islice(_iter_recurrence_starts(event, window_start, window_end), walk_limit + 1))
    except OverflowError as exc:
        raise CalendarExpansionError(_RANGE_MESSAGE) from exc
    if budget is not None:
        budget.spend(len(starts) + len(overrides_by_start))
    if len(starts) > MAX_EVENT_OCCURRENCES or len(overrides_by_start) > MAX_EVENT_OCCURRENCES:
        raise CalendarExpansionError(_BUDGET_MESSAGE)

    # An override can retime an occurrence *into* this window from an original start outside it.
    # The iterator walks the window, so that start is never generated — but overrides key on it.
    generated = set(starts)
    starts = [*starts, *(start for start in overrides_by_start if start not in generated)]

    occurrences: list[ExpandedOccurrence] = []
    for start in starts:
        try:
            occurrence = _build_occurrence(event, overrides_by_start.get(start), start, duration)
        except OverflowError as exc:
            raise CalendarExpansionError(_RANGE_MESSAGE) from exc
        if occurrence is None:
            continue
        if _overlaps(occurrence.occurrence_start, occurrence.occurrence_end, window_start, window_end):
            occurrences.append(occurrence)

    return occurrences


def _build_occurrence(
    event: CalendarEvent,
    override: CalendarEventOverride | None,
    original_start: datetime,
    duration: timedelta,
) -> ExpandedOccurrence | None:
    if override and override.cancelled:
        return None

    occurrence_start = override.starts_at if override and override.starts_at is not None else original_start
    occurrence_end = override.ends_at if override and override.ends_at is not None else occurrence_start + duration
    timezone = override.timezone if override and override.timezone is not None else event.timezone
    all_day = override.all_day if override and override.all_day is not None else event.all_day

    start_date = end_date = None
    if all_day and override and override.starts_at is not None:
        start_date, end_date = covered_days(occurrence_start, occurrence_end, timezone)
    elif all_day:
        # Inherited times count days from the event, in its zone: `duration` is a fixed length, so
        # on a 23-hour day the end instant falls on the day after.
        first_day, last_day = covered_days(event.starts_at, event.ends_at, event.timezone)
        start_date = original_start.astimezone(ZoneInfo(event.timezone)).date()
        end_date = start_date + (last_day - first_day)

    return ExpandedOccurrence(
        event_id=event.id,
        occurrence_start=occurrence_start,
        occurrence_end=occurrence_end,
        original_start=original_start,
        title=override.title if override and override.title is not None else event.title,
        description=override.description if override and override.description is not None else event.description,
        location=override.location if override and override.location is not None else event.location,
        timezone=timezone,
        all_day=all_day,
        start_date=start_date,
        end_date=end_date,
        created_by=event.created_by,
        recurring=event.recurrence is not None,
        is_exception=override is not None,
    )


def assert_expandable(event: CalendarEvent) -> None:
    """Raise CalendarExpansionError for a recurring event whose occurrence outlasts a month.

    With `count` and `interval` bounded by the schema, this one bound keeps the longest walk any
    listing can make at a few hundred candidates, so nothing has to predict the walk.
    """
    if event.recurrence is not None and event.ends_at - event.starts_at > MAX_OCCURRENCE_DURATION:
        raise CalendarExpansionError(_DURATION_MESSAGE)


def build_changed_occurrence(event: CalendarEvent, override: CalendarEventOverride | None, original_start: datetime) -> ExpandedOccurrence | None:
    """Build only the changed occurrence before its write commits, raising on unsupported dates."""
    try:
        return _build_occurrence(event, override, original_start, event.ends_at - event.starts_at)
    except OverflowError as exc:
        raise CalendarExpansionError(_RANGE_MESSAGE) from exc


def starts_in_series(event: CalendarEvent, starts: set[datetime]) -> set[datetime]:
    """Return which of `starts` the event's rule still produces, raising on unsupported dates."""
    if not starts or event.recurrence is None:
        return set()
    instant = timedelta(microseconds=1)
    try:
        # A rule with a count is walked from its beginning whatever the window, so it is walked once.
        # Any other skips ahead, and one walk from first to last could cross centuries of days.
        if event.recurrence.get("count") is not None:
            return starts & set(_iter_recurrence_starts(event, min(starts), max(starts) + instant))
        return {start for start in starts if start in _iter_recurrence_starts(event, start, start + instant)}
    except OverflowError as exc:
        raise CalendarExpansionError(_RANGE_MESSAGE) from exc


def _iter_recurrence_starts(event: CalendarEvent, window_start: datetime, window_end: datetime):
    rule = event.recurrence or {}
    frequency = str(rule["frequency"])
    # Clamped, not trusted: every loop below advances by `interval`, so a stored 0 or negative never
    # reaches `window_end` and hangs the worker. `RecurrenceRule` rejects both, but this column has
    # held shapes the API never wrote before, and one bad row must cost a wrong series, not a worker.
    interval = max(1, int(rule.get("interval", 1)))
    count_limit = int(rule["count"]) if rule.get("count") is not None else None
    until = _to_utc(rule.get("until"))

    tz = ZoneInfo(event.timezone)
    base_local = event.starts_at.astimezone(tz)
    local_time = time(
        hour=base_local.hour,
        minute=base_local.minute,
        second=base_local.second,
        microsecond=base_local.microsecond,
    )

    emitted = 0

    def should_emit(candidate_utc: datetime) -> bool:
        nonlocal emitted
        if candidate_utc < event.starts_at:
            return False
        if until is not None and candidate_utc > until:
            return False
        if count_limit is not None and emitted >= count_limit:
            return False
        emitted += 1
        return True

    if frequency == "daily":
        # Skip ahead to near window_start when there's no count limit (count-limited
        # events must iterate from the beginning to track emitted correctly).
        if count_limit is None and window_start > event.starts_at:
            days_ahead = (window_start.date() - base_local.date()).days
            # Step back enough intervals to cover the event duration, so occurrences
            # that started before window_start but extend into it are not missed.
            duration_days = (event.ends_at - event.starts_at).days
            intervals_back = max(1, (duration_days + interval - 1) // interval)
            intervals_to_skip = max(0, (days_ahead // interval) - intervals_back)
            current_date = base_local.date() + timedelta(days=intervals_to_skip * interval)
        else:
            current_date = base_local.date()
        while True:
            candidate_utc = _local_to_utc(tz, current_date, local_time)
            if candidate_utc >= window_end or (until is not None and candidate_utc > until):
                break
            if should_emit(candidate_utc):
                yield candidate_utc
            elif count_limit is not None and emitted >= count_limit:
                break
            if current_date.toordinal() + interval > date.max.toordinal():
                return
            current_date += timedelta(days=interval)
        return

    if frequency == "weekly":
        weekdays = sorted(set(int(day) for day in rule.get("by_weekday", [base_local.weekday()])))
        week_start = base_local.date() - timedelta(days=base_local.weekday())
        # Skip ahead to near window_start when there's no count limit.
        if count_limit is None and window_start > event.starts_at:
            days_ahead = max(0, (window_start.date() - week_start).days)
            duration_days = (event.ends_at - event.starts_at).days
            intervals_back = max(1, (duration_days + 7 * interval - 1) // (7 * interval))
            week_index = max(0, (days_ahead // (7 * interval)) - intervals_back)
        else:
            week_index = 0
        while True:
            week_ordinal = week_start.toordinal() + 7 * week_index * interval
            if week_ordinal > date.max.toordinal():
                return
            current_week_start = date.fromordinal(week_ordinal)
            for weekday in weekdays:
                if week_ordinal + weekday > date.max.toordinal():
                    return
                candidate_date = current_week_start + timedelta(days=weekday)
                candidate_utc = _local_to_utc(tz, candidate_date, local_time)
                if candidate_utc >= window_end or (until is not None and candidate_utc > until):
                    return
                if should_emit(candidate_utc):
                    yield candidate_utc
                elif count_limit is not None and emitted >= count_limit:
                    return
            week_index += 1

    if frequency == "monthly":
        months_added = 0
        if count_limit is None and window_start > event.starts_at:
            months_ahead = (window_start.year - base_local.year) * 12 + window_start.month - base_local.month
            months_back = (event.ends_at - event.starts_at).days // 28 + interval + 1
            months_added = max(0, (months_ahead - months_back) // interval) * interval
        while True:
            year, month = _add_months(base_local.year, base_local.month, months_added)
            # An impossible day can be skipped; an exhausted year range can never recover.
            if year > date.max.year:
                return
            candidate_date = _safe_date(year, month, base_local.day)
            months_added += interval
            if candidate_date is None:
                continue
            candidate_utc = _local_to_utc(tz, candidate_date, local_time)
            if candidate_utc >= window_end or (until is not None and candidate_utc > until):
                break
            if should_emit(candidate_utc):
                yield candidate_utc
            elif count_limit is not None and emitted >= count_limit:
                break
        return

    if frequency == "yearly":
        years_added = 0
        if count_limit is None and window_start > event.starts_at:
            years_back = (event.ends_at - event.starts_at).days // 365 + interval + 1
            years_added = max(0, (window_start.year - base_local.year - years_back) // interval) * interval
        while True:
            year = base_local.year + years_added
            if year > date.max.year:
                return
            candidate_date = _safe_date(year, base_local.month, base_local.day)
            years_added += interval
            if candidate_date is None:
                continue
            candidate_utc = _local_to_utc(tz, candidate_date, local_time)
            if candidate_utc >= window_end or (until is not None and candidate_utc > until):
                break
            if should_emit(candidate_utc):
                yield candidate_utc
            elif count_limit is not None and emitted >= count_limit:
                break


def covered_days(starts_at: datetime, ends_at: datetime, timezone: str) -> tuple[date, date]:
    """Return the first and last local days a span touches in `timezone`, both inclusive."""
    tz = ZoneInfo(timezone)
    first_day = starts_at.astimezone(tz).date()
    # An end already at local midnight belongs to the previous day; stepping back keeps it there.
    # The step is taken in UTC: where midnight is skipped, the end sits at 01:00 local instead.
    last_day = (ends_at - timedelta(microseconds=1)).astimezone(tz).date()
    return first_day, max(first_day, last_day)


def normalize_all_day_bounds(starts_at: datetime, ends_at: datetime, timezone: str) -> tuple[datetime, datetime]:
    """Snap an all-day event to whole local days.

    The end is **exclusive** — one day ends at local midnight on the next, matching existing rows.
    The sub-microsecond step back before truncating makes it idempotent; without it, re-normalizing
    extends the event by a day each time. Conversion runs through the event's own timezone, so a
    23- or 25-hour DST day still maps to exactly one local day.
    """
    tz = ZoneInfo(timezone)
    first_day, last_day = covered_days(starts_at, ends_at, timezone)
    return (
        _local_to_utc(tz, first_day, time.min),
        _local_to_utc(tz, last_day + timedelta(days=1), time.min),
    )


def _local_to_utc(tz: ZoneInfo, local_date: date, local_time: time) -> datetime:
    return datetime.combine(local_date, local_time, tzinfo=tz).astimezone(UTC)


def _safe_date(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _add_months(year: int, month: int, months_added: int) -> tuple[int, int]:
    total_months = (month - 1) + months_added
    return year + (total_months // 12), (total_months % 12) + 1


def _overlaps(start: datetime, end: datetime, window_start: datetime, window_end: datetime) -> bool:
    return start < window_end and end > window_start


def _to_utc(value: object | None) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, str):
        return datetime.fromisoformat(value).astimezone(UTC)
    if isinstance(value, datetime):
        return value.astimezone(UTC)
    return None
