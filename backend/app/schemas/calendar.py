import uuid
from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.models.calendar import TagColor
from app.schemas.common import PatchModel
from app.schemas.timezones import TimeZoneName


def _ensure_aware(dt: datetime, field_name: str) -> None:
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise ValueError(f"{field_name} must include timezone information")


class RecurrenceRule(BaseModel):
    frequency: Literal["daily", "weekly", "monthly", "yearly"]
    interval: int = Field(default=1, ge=1, le=366)
    by_weekday: list[int] | None = None
    until: datetime | None = None
    count: int | None = Field(default=None, ge=1, le=1000)

    @model_validator(mode="after")
    def check_rule(self) -> Self:
        if self.until is not None:
            _ensure_aware(self.until, "until")

        if self.frequency == "weekly":
            weekdays = self.by_weekday or []
            if not weekdays:
                raise ValueError("by_weekday is required for weekly recurrence")
            if any(day < 0 or day > 6 for day in weekdays):
                raise ValueError("by_weekday values must be between 0 and 6")
        elif self.by_weekday is not None:
            raise ValueError("by_weekday is only valid for weekly recurrence")

        return self


TagName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]


class CalendarTagCreate(BaseModel):
    dashboard_id: uuid.UUID
    name: TagName
    color: TagColor


class CalendarTagUpdate(PatchModel):
    name: TagName | None = None
    color: TagColor | None = None


class CalendarTagResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    color: TagColor


class CalendarEventBase(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    location: str | None = Field(default=None, max_length=200)
    starts_at: datetime
    ends_at: datetime
    timezone: TimeZoneName
    all_day: bool = False
    recurrence: RecurrenceRule | None = None

    @model_validator(mode="after")
    def check_event(self) -> Self:
        _ensure_aware(self.starts_at, "starts_at")
        _ensure_aware(self.ends_at, "ends_at")

        if self.ends_at <= self.starts_at:
            raise ValueError("ends_at must be after starts_at")

        if self.recurrence and self.recurrence.until and self.recurrence.until <= self.starts_at:
            raise ValueError("recurrence until must be after starts_at")

        return self


class CalendarEventCreate(CalendarEventBase):
    dashboard_id: uuid.UUID
    participants: list[uuid.UUID] = Field(default_factory=list, max_length=50)
    tag_id: uuid.UUID | None = None


class CalendarEventUpdate(PatchModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    # The full replacement set; absent leaves participants untouched, `[]` clears them.
    participants: list[uuid.UUID] | None = Field(default=None, max_length=50)
    # Absent leaves the tag alone; null removes it.
    tag_id: uuid.UUID | None = None
    description: str | None = Field(default=None, max_length=5000)
    location: str | None = Field(default=None, max_length=200)
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    timezone: TimeZoneName | None = None
    all_day: bool | None = None
    recurrence: RecurrenceRule | None = None
    # Agrees to lose the changes made to single dates that the new schedule no longer lands on.
    drop_changed_dates: bool = False

    @model_validator(mode="after")
    def check_event(self) -> Self:
        if self.starts_at is not None:
            _ensure_aware(self.starts_at, "starts_at")
        if self.ends_at is not None:
            _ensure_aware(self.ends_at, "ends_at")
        if self.starts_at is not None and self.ends_at is not None and self.ends_at <= self.starts_at:
            raise ValueError("ends_at must be after starts_at")
        return self


class CalendarOccurrenceUpdate(BaseModel):
    """The whole change to one date: a field left out follows the series, and none at all undoes it."""

    occurrence_start: datetime
    cancelled: bool = False
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    location: str | None = Field(default=None, max_length=200)
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    timezone: TimeZoneName | None = None
    all_day: bool | None = None

    @model_validator(mode="after")
    def check_override(self) -> Self:
        _ensure_aware(self.occurrence_start, "occurrence_start")
        if self.starts_at is not None:
            _ensure_aware(self.starts_at, "starts_at")
        if self.ends_at is not None:
            _ensure_aware(self.ends_at, "ends_at")
        if (self.starts_at is None) != (self.ends_at is None):
            raise ValueError("starts_at and ends_at must be provided together")
        if self.starts_at is not None and self.ends_at is not None and self.ends_at <= self.starts_at:
            raise ValueError("ends_at must be after starts_at")
        return self

    @property
    def follows_series(self) -> bool:
        """Whether nothing here sets this date apart from its series."""
        own = (self.title, self.description, self.location, self.starts_at, self.timezone, self.all_day)
        return not self.cancelled and all(value is None for value in own)


class CalendarEventParticipantResponse(BaseModel):
    """A participant with their name resolved, so rendering never needs a second request."""

    user_id: uuid.UUID
    display_name: str


class CalendarEventResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    dashboard_id: uuid.UUID
    title: str
    description: str | None
    location: str | None
    starts_at: datetime
    ends_at: datetime
    timezone: str
    all_day: bool
    # The days an all-day event covers in its own timezone, both inclusive; null when it is timed.
    start_date: date | None = None
    end_date: date | None = None
    created_by: uuid.UUID
    updated_by: uuid.UUID
    recurrence: RecurrenceRule | None
    participants: list[CalendarEventParticipantResponse] = []
    tag: CalendarTagResponse | None = None
    created_at: datetime
    updated_at: datetime


class CalendarOccurrenceResponse(BaseModel):
    event_id: uuid.UUID
    occurrence_start: datetime
    occurrence_end: datetime
    original_start: datetime
    title: str
    description: str | None
    location: str | None
    timezone: str
    all_day: bool
    # The days an all-day event covers in its own timezone, both inclusive; null when it is timed.
    start_date: date | None = None
    end_date: date | None = None
    created_by: uuid.UUID
    recurring: bool
    is_exception: bool
    participants: list[CalendarEventParticipantResponse] = []
    tag: CalendarTagResponse | None = None


class TrashedEventSummary(BaseModel):
    """An event in the trash: enough to recognise it and restore it. Mirrors the list trash.

    Carries `starts_at` because a title alone rarely identifies an event — several weeks of
    "Trash pickup" look identical without the date.
    """

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    dashboard_id: uuid.UUID
    title: str
    starts_at: datetime
    # Set for an all-day event, whose date is its own timezone's rather than the reader's.
    start_date: date | None = None
    recurring: bool
    deleted_at: datetime
    purge_at: datetime


class TrashedEventCursor(BaseModel):
    """Where the next page starts. Opaque to the client, which only hands it back."""

    deleted_at: datetime
    id: uuid.UUID


class TrashedEventPage(BaseModel):
    """A page of the trash, and how to ask for the one after it.

    `next_cursor` is null at the end. The server decides that rather than the client comparing the
    page against a page size it would have to keep in step with.
    """

    items: list[TrashedEventSummary]
    next_cursor: TrashedEventCursor | None = None


class CalendarOccurrenceMutationResponse(BaseModel):
    cancelled: bool
    occurrence: CalendarOccurrenceResponse | None = None
