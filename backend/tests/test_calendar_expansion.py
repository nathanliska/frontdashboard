"""Occurrence expansion, per frequency.

Unit tests — `expand_event_occurrences` takes plain objects, so none of this needs a database.
That matters because the integration tests in `test_calendar.py` only ever exercise **daily**
recurrence, leaving the weekly, monthly and yearly branches of `_iter_recurrence_starts`
unexercised. Those branches decide whether an event appears on someone's calendar at all, and
getting one wrong is silent: the event is simply absent, and nobody files a bug for something
they cannot see.
"""

import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.models.calendar import CalendarEvent, CalendarEventOverride
from app.schemas.calendar import CalendarOccurrenceResponse
from app.services import calendar as calendar_service
from app.services.calendar import (
    MAX_EVENT_OCCURRENCES,
    CalendarExpansionError,
    CalendarResponseTooLargeError,
    ExpansionBudget,
    expand_event_occurrences,
    starts_in_series,
)


def _event(
    *,
    starts_at: datetime,
    ends_at: datetime,
    recurrence: dict | None = None,
    timezone: str = "UTC",
    title: str = "Event",
    all_day: bool = False,
) -> CalendarEvent:
    actor = uuid.uuid4()
    return CalendarEvent(
        id=uuid.uuid4(),
        dashboard_id=uuid.uuid4(),
        created_by=actor,
        updated_by=actor,
        title=title,
        description=None,
        location=None,
        starts_at=starts_at,
        ends_at=ends_at,
        timezone=timezone,
        all_day=all_day,
        recurrence=recurrence,
    )


def _override(occurrence_start: datetime, **kwargs) -> CalendarEventOverride:
    actor = uuid.uuid4()
    return CalendarEventOverride(
        id=uuid.uuid4(),
        calendar_event_id=uuid.uuid4(),
        created_by=actor,
        updated_by=actor,
        occurrence_start=occurrence_start,
        **kwargs,
    )


def _starts(event, overrides, window_start, window_end) -> list[str]:
    occurrences = expand_event_occurrences(event, overrides, window_start, window_end)
    return sorted(occurrence.occurrence_start.isoformat() for occurrence in occurrences)


def _utc(value: str) -> datetime:
    return datetime.fromisoformat(value).astimezone(UTC)


def test_weekly_expands_every_selected_weekday() -> None:
    event = _event(
        starts_at=_utc("2026-04-06T09:00:00+00:00"),  # a Monday
        ends_at=_utc("2026-04-06T09:30:00+00:00"),
        recurrence={"frequency": "weekly", "interval": 1, "by_weekday": [0, 2, 4]},
    )

    assert _starts(event, {}, _utc("2026-04-06T00:00:00+00:00"), _utc("2026-04-13T00:00:00+00:00")) == [
        "2026-04-06T09:00:00+00:00",  # Mon
        "2026-04-08T09:00:00+00:00",  # Wed
        "2026-04-10T09:00:00+00:00",  # Fri
    ]


def test_weekly_does_not_emit_a_weekday_earlier_in_the_starting_week() -> None:
    """A weekly series must not produce occurrences before it began.

    Weekly expansion anchors on the Monday of the week containing `starts_at`, so the first
    step generates candidates that precede the event itself. Only the start guard stops them,
    and without it a series would appear to have begun before it did.
    """
    event = _event(
        starts_at=_utc("2026-04-08T09:00:00+00:00"),  # a Wednesday
        ends_at=_utc("2026-04-08T09:30:00+00:00"),
        recurrence={"frequency": "weekly", "interval": 1, "by_weekday": [0, 4]},
    )

    assert _starts(event, {}, _utc("2026-04-06T00:00:00+00:00"), _utc("2026-04-18T00:00:00+00:00")) == [
        "2026-04-10T09:00:00+00:00",  # Fri of the starting week — the Mon before it is skipped
        "2026-04-13T09:00:00+00:00",
        "2026-04-17T09:00:00+00:00",
    ]


def test_weekly_interval_skips_the_weeks_between() -> None:
    event = _event(
        starts_at=_utc("2026-04-06T09:00:00+00:00"),
        ends_at=_utc("2026-04-06T09:30:00+00:00"),
        recurrence={"frequency": "weekly", "interval": 2, "by_weekday": [0]},
    )

    assert _starts(event, {}, _utc("2026-04-06T00:00:00+00:00"), _utc("2026-05-04T00:00:00+00:00")) == [
        "2026-04-06T09:00:00+00:00",
        "2026-04-20T09:00:00+00:00",
    ]


def test_weekly_skips_ahead_to_a_distant_window_without_walking_every_week() -> None:
    """A years-old weekly series asked for one week in 2026 must land on the right days.

    The skip-ahead arithmetic jumps `week_index` forward rather than iterating; an off-by-one
    there shows up as occurrences on the wrong dates, not as an error.
    """
    event = _event(
        starts_at=_utc("2019-01-07T09:00:00+00:00"),  # a Monday
        ends_at=_utc("2019-01-07T09:30:00+00:00"),
        recurrence={"frequency": "weekly", "interval": 1, "by_weekday": [0, 4]},
    )

    assert _starts(event, {}, _utc("2026-04-06T00:00:00+00:00"), _utc("2026-04-13T00:00:00+00:00")) == [
        "2026-04-06T09:00:00+00:00",
        "2026-04-10T09:00:00+00:00",
    ]


def test_monthly_skips_months_that_have_no_such_day() -> None:
    """The 31st of every month cannot mean the 30th of April.

    `_safe_date` returns None for an impossible date and the month is skipped rather than
    silently sliding to the last valid day — a choice worth pinning, because both behaviours
    are defensible and only one is implemented.
    """
    event = _event(
        starts_at=_utc("2026-01-31T09:00:00+00:00"),
        ends_at=_utc("2026-01-31T10:00:00+00:00"),
        recurrence={"frequency": "monthly", "interval": 1},
    )

    assert _starts(event, {}, _utc("2026-01-01T00:00:00+00:00"), _utc("2026-06-01T00:00:00+00:00")) == [
        "2026-01-31T09:00:00+00:00",
        "2026-03-31T09:00:00+00:00",
        "2026-05-31T09:00:00+00:00",
    ]


def test_yearly_on_a_leap_day_only_lands_on_leap_years() -> None:
    event = _event(
        starts_at=_utc("2024-02-29T09:00:00+00:00"),
        ends_at=_utc("2024-02-29T10:00:00+00:00"),
        recurrence={"frequency": "yearly", "interval": 1},
    )

    assert _starts(event, {}, _utc("2024-01-01T00:00:00+00:00"), _utc("2029-01-01T00:00:00+00:00")) == [
        "2024-02-29T09:00:00+00:00",
        "2028-02-29T09:00:00+00:00",
    ]


def test_count_stops_the_series_even_with_window_left_to_fill() -> None:
    event = _event(
        starts_at=_utc("2026-04-06T09:00:00+00:00"),
        ends_at=_utc("2026-04-06T09:30:00+00:00"),
        recurrence={"frequency": "daily", "interval": 1, "count": 3},
    )

    assert _starts(event, {}, _utc("2026-04-06T00:00:00+00:00"), _utc("2026-05-01T00:00:00+00:00")) == [
        "2026-04-06T09:00:00+00:00",
        "2026-04-07T09:00:00+00:00",
        "2026-04-08T09:00:00+00:00",
    ]


def test_count_stops_each_frequency_at_its_own_limit() -> None:
    """Every branch tracks `emitted` separately, so each needs its own stop.

    Weekly is the one worth having: it emits several occurrences per step, so its limit has to
    break out of an inner loop mid-week rather than at a step boundary.
    """
    weekly = _event(
        starts_at=_utc("2026-04-06T09:00:00+00:00"),  # a Monday
        ends_at=_utc("2026-04-06T09:30:00+00:00"),
        recurrence={"frequency": "weekly", "interval": 1, "by_weekday": [0, 2, 4], "count": 4},
    )
    assert _starts(weekly, {}, _utc("2026-04-06T00:00:00+00:00"), _utc("2026-06-01T00:00:00+00:00")) == [
        "2026-04-06T09:00:00+00:00",
        "2026-04-08T09:00:00+00:00",
        "2026-04-10T09:00:00+00:00",
        "2026-04-13T09:00:00+00:00",  # stops mid-week, not at the end of one
    ]

    monthly = _event(
        starts_at=_utc("2026-01-15T09:00:00+00:00"),
        ends_at=_utc("2026-01-15T10:00:00+00:00"),
        recurrence={"frequency": "monthly", "interval": 1, "count": 2},
    )
    assert _starts(monthly, {}, _utc("2026-01-01T00:00:00+00:00"), _utc("2027-01-01T00:00:00+00:00")) == [
        "2026-01-15T09:00:00+00:00",
        "2026-02-15T09:00:00+00:00",
    ]

    yearly = _event(
        starts_at=_utc("2026-01-15T09:00:00+00:00"),
        ends_at=_utc("2026-01-15T10:00:00+00:00"),
        recurrence={"frequency": "yearly", "interval": 1, "count": 2},
    )
    assert _starts(yearly, {}, _utc("2026-01-01T00:00:00+00:00"), _utc("2032-01-01T00:00:00+00:00")) == [
        "2026-01-15T09:00:00+00:00",
        "2027-01-15T09:00:00+00:00",
    ]


def test_until_also_accepts_an_aware_datetime_not_only_a_string() -> None:
    """Defensive, and cheap to keep honest.

    Everything the app writes goes through `model_dump(mode="json")`, so `until` is a string in
    every stored row. `_to_utc` handles a real datetime anyway — a test fixture or a rule built
    in memory produces one, and silently ignoring it would drop the bound entirely.
    """
    event = _event(
        starts_at=_utc("2026-04-06T09:00:00+00:00"),
        ends_at=_utc("2026-04-06T09:30:00+00:00"),
        recurrence={"frequency": "daily", "interval": 1, "until": _utc("2026-04-07T09:00:00+00:00")},
    )

    assert _starts(event, {}, _utc("2026-04-06T00:00:00+00:00"), _utc("2026-05-01T00:00:00+00:00")) == [
        "2026-04-06T09:00:00+00:00",
        "2026-04-07T09:00:00+00:00",
    ]


def test_until_is_read_from_the_json_string_the_rule_is_stored_as() -> None:
    """`until` arrives as an ISO *string*, because the rule round-trips through JSONB.

    The router's SQL bound casts the same string; this pins the Python side agreeing with it.
    """
    event = _event(
        starts_at=_utc("2026-04-06T09:00:00+00:00"),
        ends_at=_utc("2026-04-06T09:30:00+00:00"),
        recurrence={"frequency": "daily", "interval": 1, "until": "2026-04-08T09:00:00+00:00"},
    )

    assert _starts(event, {}, _utc("2026-04-06T00:00:00+00:00"), _utc("2026-05-01T00:00:00+00:00")) == [
        "2026-04-06T09:00:00+00:00",
        "2026-04-07T09:00:00+00:00",
        "2026-04-08T09:00:00+00:00",
    ]


def test_a_cancelled_occurrence_leaves_a_hole_in_the_series() -> None:
    event = _event(
        starts_at=_utc("2026-04-06T09:00:00+00:00"),
        ends_at=_utc("2026-04-06T09:30:00+00:00"),
        recurrence={"frequency": "daily", "interval": 1},
    )
    overrides = {_utc("2026-04-07T09:00:00+00:00"): _override(_utc("2026-04-07T09:00:00+00:00"), cancelled=True)}

    assert _starts(event, overrides, _utc("2026-04-06T00:00:00+00:00"), _utc("2026-04-09T00:00:00+00:00")) == [
        "2026-04-06T09:00:00+00:00",
        "2026-04-08T09:00:00+00:00",
    ]


def test_an_occurrence_moved_into_the_window_is_found_for_every_frequency() -> None:
    """The override-collection fix has to hold for all four branches, not just daily.

    The iterator walks the requested window, so an override whose *original* start sits outside
    it is never generated by any of the four. Daily is covered by an integration test; monthly
    and yearly reach the window through completely separate code paths, and a series that only
    steps once a year is exactly where a moved occurrence is most likely to be the only thing
    the user expects to see.
    """
    for frequency, original in (
        ("weekly", "2026-01-05T09:00:00+00:00"),
        ("monthly", "2026-01-05T09:00:00+00:00"),
        ("yearly", "2026-01-05T09:00:00+00:00"),
    ):
        rule: dict = {"frequency": frequency, "interval": 1}
        if frequency == "weekly":
            rule["by_weekday"] = [0]
        event = _event(
            starts_at=_utc("2026-01-05T09:00:00+00:00"),  # a Monday
            ends_at=_utc("2026-01-05T10:00:00+00:00"),
            recurrence=rule,
        )
        overrides = {
            _utc(original): _override(
                _utc(original),
                starts_at=_utc("2026-04-10T14:00:00+00:00"),
                ends_at=_utc("2026-04-10T15:00:00+00:00"),
            )
        }

        occurrences = expand_event_occurrences(
            event,
            overrides,
            _utc("2026-04-10T00:00:00+00:00"),
            _utc("2026-04-11T00:00:00+00:00"),
        )
        moved = [o for o in occurrences if o.original_start == _utc(original)]
        assert len(moved) == 1, f"{frequency}: the moved occurrence went missing"
        assert moved[0].occurrence_start == _utc("2026-04-10T14:00:00+00:00")
        assert moved[0].is_exception is True


def test_a_moved_occurrence_is_not_also_shown_at_its_original_time() -> None:
    """Collecting the override must not duplicate an occurrence the window already generated."""
    event = _event(
        starts_at=_utc("2026-04-06T09:00:00+00:00"),
        ends_at=_utc("2026-04-06T09:30:00+00:00"),
        recurrence={"frequency": "daily", "interval": 1},
    )
    original = _utc("2026-04-07T09:00:00+00:00")
    overrides = {
        original: _override(
            original,
            starts_at=_utc("2026-04-07T15:00:00+00:00"),
            ends_at=_utc("2026-04-07T15:30:00+00:00"),
        )
    }

    assert _starts(event, overrides, _utc("2026-04-06T00:00:00+00:00"), _utc("2026-04-09T00:00:00+00:00")) == [
        "2026-04-06T09:00:00+00:00",
        "2026-04-07T15:00:00+00:00",  # retimed, and present exactly once
        "2026-04-08T09:00:00+00:00",
    ]


def test_a_daylight_saving_shift_keeps_the_local_wall_time() -> None:
    """Occurrences are generated from a local date + local time, not by adding 24h in UTC.

    A 09:00 standup stays at 09:00 across a DST boundary, which means its UTC offset moves. The
    whole reason `_iter_recurrence_starts` works in the event's own zone.
    """
    event = _event(
        starts_at=_utc("2026-03-06T14:00:00+00:00"),  # 09:00 America/New_York, EST
        ends_at=_utc("2026-03-06T14:30:00+00:00"),
        recurrence={"frequency": "daily", "interval": 1},
        timezone="America/New_York",
    )

    starts = _starts(event, {}, _utc("2026-03-06T00:00:00+00:00"), _utc("2026-03-11T00:00:00+00:00"))
    # US DST began 2026-03-08, so the last two are 13:00Z rather than 14:00Z.
    assert starts == [
        "2026-03-06T14:00:00+00:00",
        "2026-03-07T14:00:00+00:00",
        "2026-03-08T13:00:00+00:00",
        "2026-03-09T13:00:00+00:00",
        "2026-03-10T13:00:00+00:00",
    ]


def test_a_long_occurrence_straddling_the_window_start_is_kept() -> None:
    """`_overlaps` compares the occurrence's *end*, so an overnight shift already underway shows."""
    event = _event(
        starts_at=_utc("2026-04-06T22:00:00+00:00"),
        ends_at=_utc("2026-04-07T06:00:00+00:00"),
        recurrence={"frequency": "daily", "interval": 1},
    )

    starts = _starts(event, {}, _utc("2026-04-08T00:00:00+00:00"), _utc("2026-04-08T12:00:00+00:00"))
    assert starts == ["2026-04-07T22:00:00+00:00"]


def test_a_one_off_event_expands_to_exactly_itself() -> None:
    event = _event(
        starts_at=_utc("2026-04-10T09:00:00+00:00"),
        ends_at=_utc("2026-04-10T10:00:00+00:00"),
    )

    occurrences = expand_event_occurrences(
        event,
        {},
        _utc("2026-04-10T00:00:00+00:00"),
        _utc("2026-04-11T00:00:00+00:00"),
    )
    assert len(occurrences) == 1
    assert occurrences[0].recurring is False
    assert occurrences[0].is_exception is False
    assert occurrences[0].occurrence_end - occurrences[0].occurrence_start == timedelta(hours=1)


def test_every_serialized_datetime_is_utc_z_form() -> None:
    """The client parses these with `z.iso.datetime()`, which accepts `Z` and rejects offset form.

    Expansion is the only place doing timezone arithmetic, so it is the only place a local-zone
    datetime could reach Pydantic — where it serializes as `+HH:MM` and fails validation at the
    boundary for the whole response, rather than showing a wrong time (ADR-018).
    """
    event = _event(
        starts_at=_utc("2026-03-06T15:00:00+00:00"),
        ends_at=_utc("2026-03-06T15:30:00+00:00"),
        timezone="America/Chicago",
        recurrence={"frequency": "weekly", "interval": 1, "by_weekday": [4]},
    )

    occurrences = expand_event_occurrences(event, {}, _utc("2026-03-01T00:00:00+00:00"), _utc("2026-03-31T00:00:00+00:00"))
    # Spans the 8 March transition, so the event's local offset is not the same for every occurrence.
    assert len(occurrences) >= 3

    for occurrence in occurrences:
        body = json.loads(CalendarOccurrenceResponse.model_validate(occurrence, from_attributes=True).model_dump_json())
        for field in ("occurrence_start", "occurrence_end", "original_start"):
            assert body[field].endswith("Z"), f"{field} serialized as {body[field]}, which the client rejects"


def test_an_all_day_series_covers_the_same_number_of_days_across_a_clock_change() -> None:
    """Occurrences repeat a fixed duration, so on a 23-hour day the end instant lands on the next one."""
    event = _event(
        starts_at=_utc("2026-03-07T05:00:00+00:00"),  # midnight America/New_York, EST
        ends_at=_utc("2026-03-08T05:00:00+00:00"),
        recurrence={"frequency": "daily", "interval": 1},
        timezone="America/New_York",
        all_day=True,
    )

    occurrences = expand_event_occurrences(event, {}, _utc("2026-03-07T05:00:00+00:00"), _utc("2026-03-09T04:00:00+00:00"))
    days = [(str(occurrence.start_date), str(occurrence.end_date)) for occurrence in occurrences]
    assert days == [("2026-03-07", "2026-03-07"), ("2026-03-08", "2026-03-08")]


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        pytest.param({"title": "Renamed"}, ("2026-07-05", "2026-07-06"), id="inherited-times"),
        # Inherited times are midnights in the event's zone, whatever zone the edit names.
        pytest.param({"timezone": "Asia/Tokyo"}, ("2026-07-05", "2026-07-06"), id="zone-only"),
        pytest.param(
            {"starts_at": _utc("2026-07-07T15:00:00+00:00"), "ends_at": _utc("2026-07-08T15:00:00+00:00"), "timezone": "Asia/Tokyo"},
            ("2026-07-08", "2026-07-08"),
            id="retimed",
        ),
        pytest.param({"all_day": False}, (None, None), id="made-timed"),
    ],
)
def test_an_edited_all_day_occurrence_names_the_days_it_covers(changes: dict, expected: tuple) -> None:
    start = _utc("2026-07-05T04:00:00+00:00")  # midnight America/New_York, EDT
    event = _event(
        starts_at=start,
        ends_at=start + timedelta(days=2),
        recurrence={"frequency": "weekly", "interval": 1, "by_weekday": [6], "count": 1},
        timezone="America/New_York",
        all_day=True,
    )

    [occurrence] = expand_event_occurrences(event, {start: _override(start, **changes)}, start, start + timedelta(days=7))
    assert (occurrence.start_date and str(occurrence.start_date), occurrence.end_date and str(occurrence.end_date)) == expected


@pytest.mark.parametrize("frequency", ["daily", "weekly", "monthly", "yearly"])
def test_a_non_advancing_interval_cannot_hang_the_expander(frequency: str) -> None:
    """Every branch advances by `interval`, so a stored 0 never reaches `window_end`.

    `RecurrenceRule` bounds it to 1..366, which is why this is reachable only through a row the API
    did not write — a migration, a direct write, an import. The cost of being wrong is not a wrong
    series but a worker wedged in a `while True` on the event loop, so the clamp lives here too.
    """
    rule: dict = {"frequency": frequency, "interval": 0}
    if frequency == "weekly":
        rule["by_weekday"] = [4]
    event = _event(
        starts_at=_utc("2026-03-06T15:00:00+00:00"),
        ends_at=_utc("2026-03-06T15:30:00+00:00"),
        recurrence=rule,
    )

    occurrences = expand_event_occurrences(event, {}, _utc("2026-03-01T00:00:00+00:00"), _utc("2026-03-31T00:00:00+00:00"))

    assert occurrences, "the clamp should still produce a series, not an empty one"
    starts = [o.occurrence_start for o in occurrences]
    assert len(starts) == len(set(starts)), "a non-advancing interval repeated the same start"


@pytest.mark.parametrize("frequency", ["daily", "weekly", "monthly", "yearly"])
def test_recurrence_stops_at_the_last_representable_year(frequency: str, monkeypatch: pytest.MonkeyPatch) -> None:
    """Skipping an invalid date must never turn year overflow into an infinite loop."""
    safe_date = calendar_service._safe_date

    def bounded_date(year: int, month: int, day: int):
        assert year <= 9999, "An exhausted year range must terminate before skipping invalid dates"
        return safe_date(year, month, day)

    monkeypatch.setattr(calendar_service, "_safe_date", bounded_date)
    start = datetime(9999, 12, 30, 9, tzinfo=UTC)
    rule = {"frequency": frequency, "interval": 2}
    if frequency == "weekly":
        rule["by_weekday"] = [start.weekday()]
    event = _event(starts_at=start, ends_at=start + timedelta(hours=1), recurrence=rule)
    occurrences = expand_event_occurrences(event, {}, start, datetime(9999, 12, 31, tzinfo=UTC))
    assert [occurrence.occurrence_start for occurrence in occurrences] == [start]


def test_expansion_stops_consuming_a_large_series(monkeypatch: pytest.MonkeyPatch) -> None:
    """Bound actual iterator consumption, not only the size of the returned response."""
    original = calendar_service._iter_recurrence_starts
    consumed = 0

    def counted(*args):
        nonlocal consumed
        for start in original(*args):
            consumed += 1
            assert consumed <= MAX_EVENT_OCCURRENCES + 1, "Expansion consumed beyond its work budget"
            yield start

    monkeypatch.setattr(calendar_service, "_iter_recurrence_starts", counted)
    event = _event(starts_at=datetime(1, 1, 1, tzinfo=UTC), ends_at=datetime(2027, 1, 1, tzinfo=UTC), recurrence={"frequency": "daily"})
    with pytest.raises(CalendarExpansionError, match="too many occurrences"):
        expand_event_occurrences(event, {}, datetime(2026, 9, 6, tzinfo=UTC), datetime(2026, 9, 7, tzinfo=UTC))
    assert consumed == MAX_EVENT_OCCURRENCES + 1


@pytest.mark.parametrize(
    ("start", "end", "timezone"),
    [
        ("9999-12-30T00:00:00+00:00", "9999-12-31T12:00:00+00:00", "UTC"),
        ("9999-12-31T23:00:00+00:00", "9999-12-31T23:30:00+00:00", "Pacific/Kiritimati"),
    ],
)
def test_unrepresentable_occurrences_raise_a_handled_error(start: str, end: str, timezone: str) -> None:
    event = _event(starts_at=_utc(start), ends_at=_utc(end), timezone=timezone, recurrence={"frequency": "daily"})
    with pytest.raises(CalendarExpansionError, match="supported date range"):
        expand_event_occurrences(event, {}, _utc(start), datetime(9999, 12, 31, 23, 59, tzinfo=UTC))


@pytest.mark.parametrize("frequency", ["daily", "weekly", "monthly", "yearly"])
def test_until_stops_work_even_when_a_long_duration_rewinds_the_window(frequency: str, monkeypatch: pytest.MonkeyPatch) -> None:
    """Rejected candidates cost CPU too, so counting only yielded starts misses this boundary."""
    original = calendar_service._local_to_utc
    conversions = 0

    def counted(*args):
        nonlocal conversions
        conversions += 1
        assert conversions <= 2, "Recurrence continued scanning after its until bound"
        return original(*args)

    monkeypatch.setattr(calendar_service, "_local_to_utc", counted)
    rule = {"frequency": frequency, "until": "0001-01-01T01:00:00+00:00"}
    if frequency == "weekly":
        rule["by_weekday"] = [0]
    event = _event(starts_at=datetime(1, 1, 1, tzinfo=UTC), ends_at=datetime(9999, 1, 1, tzinfo=UTC), recurrence=rule)
    assert len(expand_event_occurrences(event, {}, datetime(2026, 9, 6, tzinfo=UTC), datetime(2026, 9, 7, tzinfo=UTC))) == 1


def test_a_spent_budget_stops_the_walk_rather_than_finishing_the_series() -> None:
    """A thousand candidates were available and eleven were walked: the refusal has to precede the work."""
    event = _event(
        starts_at=datetime(2020, 1, 1, 9, tzinfo=UTC),
        ends_at=datetime(2020, 1, 1, 10, tzinfo=UTC),
        recurrence={"frequency": "daily", "interval": 1, "count": 1000},
    )
    budget = ExpansionBudget(10)

    with pytest.raises(CalendarResponseTooLargeError):
        expand_event_occurrences(event, {}, datetime(2026, 1, 1, tzinfo=UTC), datetime(2026, 2, 1, tzinfo=UTC), budget)

    assert budget.remaining == -1


@pytest.mark.parametrize("bound", [{}, {"count": 40}, {"until": "2040-01-01T00:00:00+00:00"}])
@pytest.mark.parametrize(
    ("rule", "on", "off"),
    [
        ({"frequency": "daily", "interval": 3}, "2026-01-16", "2026-01-15"),
        ({"frequency": "weekly", "interval": 2, "by_weekday": [3]}, "2026-01-29", "2026-01-22"),
        ({"frequency": "monthly", "interval": 1}, "2026-03-01", "2026-03-02"),
        ({"frequency": "yearly", "interval": 1}, "2028-01-01", "2028-02-01"),
    ],
)
def test_a_start_belongs_to_a_series_only_where_its_rule_lands(rule: dict, bound: dict, on: str, off: str) -> None:
    event = _event(starts_at=_utc("2026-01-01T09:00:00+00:00"), ends_at=_utc("2026-01-01T10:00:00+00:00"), recurrence={**rule, **bound})
    lands = _utc(f"{on}T09:00:00+00:00")
    misses = {
        _utc(f"{off}T09:00:00+00:00"),
        lands + timedelta(minutes=1),
        event.starts_at - timedelta(days=42),
        _utc("2100-01-02T08:00:00+00:00"),
    }

    assert starts_in_series(event, {event.starts_at, lands, *misses}) == {event.starts_at, lands}


def test_a_start_keeps_its_local_hour_across_a_clock_change() -> None:
    event = _event(
        starts_at=_utc("2026-03-02T09:00:00-05:00"),
        ends_at=_utc("2026-03-02T10:00:00-05:00"),
        recurrence={"frequency": "weekly", "interval": 1, "by_weekday": [0]},
        timezone="America/New_York",
    )
    after = _utc("2026-03-09T09:00:00-04:00")

    assert starts_in_series(event, {after, after + timedelta(hours=1)}) == {after}


def test_checking_a_far_future_start_does_not_walk_the_years_before_it() -> None:
    event = _event(
        starts_at=_utc("2026-01-01T09:00:00+00:00"), ends_at=_utc("2026-01-01T10:00:00+00:00"), recurrence={"frequency": "daily", "interval": 1}
    )
    starts = {_utc("2026-01-05T09:00:00+00:00"), _utc("9000-01-05T09:00:00+00:00")}
    walked = 0
    original = calendar_service._local_to_utc

    def counting(*args):
        nonlocal walked
        walked += 1
        return original(*args)

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(calendar_service, "_local_to_utc", counting)
        assert starts_in_series(event, starts) == starts
    assert walked < 20
