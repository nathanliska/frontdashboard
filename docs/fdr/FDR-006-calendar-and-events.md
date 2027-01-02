# FDR-006: Calendar & Events

**Status:** Active
**Last reviewed:** 2027-01-02

## Overview

The shared household calendar: create events, view them by day/week/month, handle weekly recurrence
with per-occurrence overrides, and keep day-dependent views correct on an always-on display. Events
are surfaced on dashboards via the calendar and agenda widgets ([FDR-003](FDR-003-widgets.md)).

## Behavior

- **Date links.** A calendar link can select a local `YYYY-MM-DD` date and dashboard. Invalid dates
  fall back to today. Selection waits for dashboard access to resolve before fetching, and changing
  dashboards preserves the date.
- **Bounded expansion.** A repeating event's occurrence may not be longer than 31 days, a series
  takes at most 1,000 edited occurrences, and a rule's `count` and `interval` are bounded; each is
  refused with 422 when written. Together they keep any listing's walk to a few hundred candidates,
  so no write has to predict what a listing would do. The expander still refuses past 2,000
  candidates or overrides, and a stored event that trips that is left out of the listing and
  counted (`frontdashboard_calendar_expansion_skips_total`) rather than failing the shared
  calendar. Unrepresentable date or timezone arithmetic is refused the same way.
- **Zone names.** Every field that stores one — an event, an occurrence override, a clock widget
  ([FDR-003](FDR-003-widgets.md)) — takes only names on the `tzdata` package's list, so every host
  gives the same answer, and the legacy names browsers still send are on it. Host files that load
  but are not zones (`localtime`, `posixrules`) and the `Factory` placeholder are refused: a
  browser's date formatter throws on them.
- **Bounded responses.** One listing may keep 20,000 occurrences and walk 200,000 candidates to find
  them; it also loads at most that many event rows and edited occurrences, and only the edits that
  can land in the window. Past any of those it answers 422 asking for a shorter window or a single
  dashboard, rather than returning a calendar with events missing from it, and counts the refusal
  (`frontdashboard_calendar_listing_refusals_total`).
- **Views.** Day, week, and month.
- **Day list and event details.** On the Calendar page the picked day lists its events as cards of
  one height: title, tag, time, an icon if it repeats and another if it has notes, place (only a pin
  where the card is narrow), and participants. Picking another day starts its list at the top.
  Pressing a card opens the event details, a bottom sheet on a phone and a centred panel on a wider
  screen: the days and hours written out, how it repeats, place, participants by name, and the notes
  in full. **Edit** and **Delete** are there, for people who can edit. The details follow the
  calendar, so an edit made elsewhere shows in them, and they close if the event is deleted or this
  occurrence moves. An occurrence edited on its own says that its date was changed.
- **One date, or every date.** Editing or deleting a repeating event first asks which: only that
  date, or the whole series. One date has its own title, day, times, place and notes; repeat,
  people and tag belong to the series. Deleting one date skips it, with Undo on the toast. A date
  set back to match its series is no longer marked as changed. An edit to the series that would
  lose dates changed on their own says how many and asks before saving.
- **Event editor.** A bottom sheet on a phone and a narrow centred panel on a wider screen, top to
  bottom: title; a date with an All day switch beside it; start and end times; a Repeat menu, with an
  end of Never or a date once repeating; participants; a tag menu; then Location and Notes, which
  stay links until used or already filled. Cancel and Save sit in a
  footer that stays pinned while the sheet scrolls. It is a real dialog: Escape closes it, Tab stays
  within it, the page behind neither scrolls nor reaches assistive technology, and focus opens in
  the title field rather than on the close button. An existing event on a touch screen is the
  exception: there a focused title would raise the keyboard over half the sheet, whichever field the
  edit is for.
- **Ready-made repeats.** The Repeat menu is worded for the event's date: every day, every weekday,
  every or every other Thursday, every month on the 31st, every year on December 31. Changing the
  date changes the wording and the rule together. **Custom** opens on the rule it was chosen over
  and adds "Every [N] [weeks]" and, for weekly, a Su–Sa row; its weekdays stay as picked when the
  date moves. A one-line summary ("Every other Monday and Thursday") shows there for picked weekdays
  or an end date, and never beside a validation error. An event whose rule matches no ready-made
  repeat opens on Custom.
- **Closing asks before losing an edit.** Escape, a press outside, Close and Cancel all ask
  "Discard your changes?" when the event would save differently from how it opened; an untouched
  editor, or one changed and changed back, closes at once. While a save is under way they do
  nothing: it closes the editor itself, or leaves it open to try again.
- **An edit keeps the schedule it didn't touch.** Saving sends the times, all-day flag, repeat rule
  and timezone only when one of those fields changed, so renaming an event from another timezone
  sends none of them. A change to any of them saves the schedule in the editor's timezone.
- **Duration is read out, not set.** The end time is what you edit; the gap beside it ("1 hr 30
  min") is derived, and moving the start carries it along. Typed by keyboard, a start is blank or in
  the year 0002 between keys: the end waits for a whole one, and a year before 1000 is refused. An
  all-day end is likewise left as typed until it is whole and not before the start. A separate
  duration control was dropped: as a second way to set the end, with its own units and partly typed
  states, it cost more than it saved. The end date shows only when an event ends on another day, or
  on request, so the single-day common case is one date and two times. With it, the times split into
  Start and End rows, each holding its own date and time. A start-time edit that carries the end
  across midnight switches layouts mid-edit; the field keeps focus but returns to its hour segment.
  Accepted: nothing is lost, and keeping one element across both layouts would mean a CSS-ordered
  grid for a rare edit.
- **A repeat cannot end before it starts.** An end date earlier than the start date is refused on
  the field and blocks saving, rather than being sent for the server to reject.
- **All-day means whole local days.** The editor takes a start and end date (shown inclusive —
  "ends on the 16th" — while the stored end stays exclusive), and toggling a timed event to
  all-day keeps the days it covered. Setting `all_day` snaps `starts_at` to local midnight and
  `ends_at` to local midnight after the last covered day, in the event's *own* timezone, so a day
  that runs 23 or 25 hours across a DST boundary is still exactly one day. The end is **exclusive**.
  The flag used to be a passthrough — whatever times the client sent were stored, which left
  "all-day" events starting at 09:00; they still appeared on the right days, but the agenda sorts by
  `starts_at` and so filed them among the timed events. Normalization is idempotent: re-saving an
  all-day event must not extend it, which is why the end steps back a microsecond before truncating.
  The step is taken in UTC: where clocks skip local midnight (Santiago, Havana), the end sits at
  01:00, and stepping back in local time would keep that day.
  Displayed, an all-day event spanning days names them ("Sep 23 - Sep 27", the last covered day,
  not the exclusive end); one covering a single day reads "All day".
- **An all-day event is on the same dates for everyone.** Its days are read in its own timezone, by
  the server, which sends them as `start_date` and `end_date` (inclusive, null for a timed event).
  Placement, badges, labels, sorting, the trash and the editor all use those, so September 5 made in
  New York is September 5 in Paris. A timed event's days stay the viewer's. A listing window is
  still a pair of instants, so a client drops an all-day event whose dates fall outside its days;
  zones about a day apart can miss one at the window's edge. A series counts its days from the
  event rather than from an occurrence's end, which a 23-hour day would push into the next.
- **Recurrence with overrides.** A recurring event expands into occurrences over a requested window
  (max 366 days); individual occurrences can be overridden or cancelled.
- **Midnight correctness.** Day-dependent views re-derive "today" at local midnight (DST-safe) and on
  tab wake, so an always-on wall display never shows yesterday's calendar/agenda after midnight.
- **Live updates.** Event create/update/delete and occurrence override/cancel propagate over SSE.
- **Participants.** An event can name dashboard members it is *about* — a visual label, not an
  invitation: no notification is sent and no access is granted or implied. Adding someone new
  requires current membership (422 otherwise); reads return participants with display names on
  events and on every expanded occurrence. A member who later loses dashboard access stays named
  on the event, and later edits may keep them — only newcomers are membership-checked. They show
  as toggle-chips in the editor, colored initial-dots on cards and agenda rows, and bare micro-dots
  on month and week pills — up to three, stacked where the pill is narrow, so a phone shows them
  too. A small month widget whose cells fold to one line has no room and shows none. A color is
  hashed from the user id, so there is nothing to configure.
- **Tags.** Each dashboard keeps its own list of tags, a name (unique there, ignoring case) and one
  of nine preset colors, and an event may wear one. It is picked from a menu in the event editor,
  which scrolls the tags and keeps **New tag** and **Edit tags** in reach below them. Anyone who can
  edit the dashboard creates, renames, recolors or deletes them there; under Edit tags each change
  saves as it is made. Deleting asks first; its events stay, untagged. The tag colors the event's
  month and week pills, the dot that stands in for a pill, and a bar on day-view and agenda rows; an
  untagged event is gray. Its name shows on the day list's cards and on hover, and screen readers
  hear it on cards and rows but not on month and week pills, whose day speaks as one label. A new
  tag typed but not added holds the event's save back rather than being dropped by it.

## Design Decisions

### 1. Occurrences are expanded over a bounded window

**Decision:** Recurring events expand into occurrences over a required window capped at 366 days.
**Why:** A bounded window keeps expansion cost predictable and avoids unbounded/infinite recurrence
materialization; a year covers every realistic view.
**Tradeoff:** Callers must always pass a window, and views spanning more than a year need multiple
requests.

**What bounds a whole response:** the bounds above are per event, and the quotas are per creator and
per dashboard — they multiply, and nothing capped the product. Measured on one worker, one account
at its 5,000-event quota, every series daily, asked for the full window: 1.8 million occurrences, a
666 MB body, memory from 250 MiB to 4.2 GiB, and nothing else answered for 24 seconds, because
expansion is synchronous work on the event loop. Capping what a listing *keeps* was not enough: the
same 5,000 series given a `count` and an end years before the window keep nothing, yet each walks
its whole count to find that out — 13 seconds for an empty answer. So two running totals are checked
inside the walk itself, which stops where the first would be exceeded: 20,000 occurrences kept and
200,000 candidates walked. They differ because the costs do — a kept occurrence is memory and
response, about ten times a candidate that is walked and dropped — and each is about half a second
of the worker at its limit. Both attacks now answer 422, in 0.12 s and 0.59 s, with memory flat; a
household of fifteen daily series and 150 one-off events costs 13 ms for a month and 47 ms for a
year, as before. It refuses rather than truncates: a calendar that silently omits events is worse
than one that asks for a narrower window.

Edited occurrences are loaded only when their original or their retimed slot can overlap the window
— the original so that a cancelled or moved-away occurrence still leaves its slot empty. Loading
every edit of every matched event, whatever the window, makes an event cost every request once a
single occurrence is edited, and would turn a bound on them into a lever: one editor's 21 series of
1,000 edits refusing every member's calendar in every window, with no narrower window to retreat to.
The series' length enters that comparison as a count of seconds rather than the days-and-time
interval a timestamp subtraction yields, because adding days happens in the database session's zone
and lands an hour off across a clock change — enough to miss an edit and let a cancelled occurrence
reappear. The kept bound stays under 32,767, the driver's limit on bind parameters, since the loaded
event ids are bound one by one. One consequence is accepted: a stored event that alone exceeds the
per-event budget is normally left out and counted, but met when fewer candidates remain than that
budget, it refuses the listing instead — the safe direction, since the alternative is guessing which
of the two limits it would have hit.

Which events are *loaded* for a window is a separate, SQL-level question (#16). One-off events are
bounded by their own times. Recurring ones are bounded by two facts already on the row — a series
yields nothing before its `starts_at`, and a rule carrying `until` yields nothing after
`until + duration` — both read from the row and the JSONB rule directly. **A denormalized
"last occurrence" column was considered and rejected**: it would have to be recomputed whenever
`starts_at`, `ends_at`, `timezone` or `recurrence` changes, and a single missed recomputation makes
events silently vanish from the calendar. Series with a `count` limit and no `until` therefore still
load unbounded — finding their end means expanding the rule, which is the work the predicate exists
to avoid.

### 2. Per-occurrence overrides and cancellations, not series edits only

**Decision:** A single occurrence can be overridden or cancelled independently of its series
(`calendar_event_overrides`; `calendar.event.occurrence.updated` / `...cancelled` events).
**Why:** Real household events need "move just this week's occurrence" without detaching the series.
**Tradeoff:** Read/expansion must reconcile the base series with its overrides. The database enforces
what it can — one override per `(event, occurrence_start)`, and `ends_at > starts_at` when an
override retimes an occurrence — but **that `occurrence_start` names a real instance of the parent's
recurrence rule cannot be a CHECK**, since deciding it requires expanding the RRULE. That invariant
is application-level by nature, not by omission, so an override written directly to the database
can point at an occurrence that does not exist.

Expansion reconciles in **both** directions, which is easy to get wrong in one. Overrides are keyed
by the occurrence's *original* start, and the expander walks the requested window rather than the
whole series — so an override that retimes an occurrence into the window from a date outside it has
no generated start to attach to. Those overrides are collected explicitly (`services/calendar.py`),
or "move next Tuesday's meeting to next month" would disappear from every window that did not also
contain the date it came from. This is also what makes the window predicate's deliberately
unbounded `has_override` clause mean something rather than load rows the expander discards.

A date stores only what it does differently, so the rest still follows later edits to the series.
Each save replaces the whole of it, and one that differs in nothing deletes the row. A field's null
means "as the series has it", so notes emptied for one date are stored as an empty string.

Because an override is found by its original start, rescheduling the series can strand it: a skipped
date would come back, and an edited one would show beside the date that replaced it. So a series
edit deletes the overrides its new rule no longer lands on and keeps the rest. It answers 409 until
the request agrees to that (`drop_changed_dates`), since only the server can tell which they are. A
date the rule does not produce cannot be overridden either, which a stale tab would otherwise do.
**Tradeoff:** The changes are not carried to the new time, which has no clear meaning once the
weekday or the rule changes too. Once the toast is gone a skipped date is not listed anywhere; a
one-off event fills it. There is no "this date and all later ones". A date changed in the same
instant someone else reschedules the series can still be stranded. A series with an end
can have every date skipped: it then shows nowhere, Trash included, since it was never deleted.

### 3. Day-dependent views refresh at local midnight via `useLocalDay()`

**Decision:** A shared `useLocalDay()` hook re-renders at the next local midnight and on
visibility/focus; the calendar widget and page re-derive "today" from it, and the agenda derives its
window from it — so the occurrence store reloads on rollover on its own, while reminders, which
classify overdue/today at fetch time, still background-refetch explicitly.
**Why:** The app targets always-on wall displays, where a naive "today" computed once at mount goes
stale overnight. See CONTEXT.md.
**Tradeoff:** Day-dependent UI carries a time-tick dependency; midnight/DST edge cases need care.

### 4. Occurrences are cached by covered interval, not by request window

**Decision:** One occurrence store per dashboard records which time ranges it has loaded and fetches
only the gaps; every reader — calendar page, calendar widget, agenda widget — subscribes to it and
filters to its own window. Windows requested in the same tick are coalesced into one span.
**Why:** A cache keyed on the request window makes two overlapping windows two unrelated entries, so
the same days were fetched two or three times per mount — measured at 723 of 730 days redundant
between the agenda's `today → today+8` and the widget's 42-day grid, which contains it structurally
because the widget cannot be paged.
**Tradeoff:** Readers no longer own their data, so invalidation has to know which windows are on
screen — mounted windows are registered as well as fetched, or an SSE event would clear coverage
that nothing reloads. Retained coverage is capped at 366 days (the backend's own window ceiling),
dropping ranges furthest from what is displayed.

### 5. Deleting an event is undoable, and recoverable after that

**Decision:** `CalendarEvent` carries `deleted_at`, filtered in every query, and the deletion toast
offers Restore — a real restore, so recurrence, per-occurrence overrides and participants come back
with the event rather than being retyped.
**Why:** An event is expensive to reconstruct by hand, which is the test for recoverability in
[ADR-007](../adr/ADR-007-soft-delete-boundary.md). Undo alone is not enough, because it expires with
the toast while the tombstone lasts 30 days — a row recoverable in principle and unreachable in fact.
**Tradeoff:** Every event query must filter the tombstone. A trashed event keeps occupying the
owner's quota until it is purged ([ADR-020](../adr/ADR-020-resource-quotas.md)).

The calendar panel has a **Trash** view listing deleted events with their purge deadline, offering
Restore and a confirmed Delete permanently — the same shape the dashboard and list trashes have. The
undo on the toast covers the seconds after a misclick; the trash is what can still be found a week
later.

Unlike those two, the event trash **pages**: their quotas cap them at 100 and 200 rows, small enough
to list whole, while a dashboard may hold 10,000 events. Paging is by cursor rather than offset,
because the user restores and purges from this very list — under an offset, a row that crossed the
page boundary between requests would never be shown again, which is the one failure a recovery list
may not have. Nothing is hidden behind a cap.

Each page carries the cursor for the next one, or null at the end. The client hands that value back
untouched and never derives it: a client that decided "there is more" by measuring the page against
a page size would have to keep that number in step with the server, and would silently truncate
again the day the two disagreed.

Restore takes edit access on the parent dashboard, so a viewer cannot undo someone else's delete,
and an event whose dashboard is itself trashed cannot be restored alone — restore the dashboard.

### 6. Participants are series-level labels, validated against membership at write time

**Decision:** One participant set per event, never per-occurrence; rows cascade with the event.
A *newcomer* to the set must be a current dashboard member ([FDR-004](FDR-004-sharing-and-access.md));
ids already on the event stay legal even after an unshare, so an edit never forces dropping a
departed member, and readers render them from the user row.
**Why:** "Whose thing is this" rarely varies by week, and revoking access should not silently
rewrite what past or future events say about who they are for. Access continues to flow from the
dashboard alone — a participant row grants nothing.
**Tradeoff:** Naming one occurrence's stand-in needs a separate mechanism if it is ever wanted,
and the picker must distinguish current members (from `/members`) from former ones (named only on
the event).

### 7. Color says what kind of event it is, through a shared list of tags

**Decision:** The tag owns an event's color. A tag is a row belonging to the dashboard, an event
points at no more than one, and it covers the whole series. Whether an event repeats has no color:
day-list cards, day-view and agenda rows say so in a small icon, and month and week pills only on
hover, since an icon there would sit on most of them and cost titles already cut short.
**Why:** Most household events repeat, so coloring by repetition painted a whole month one color
while bills, paydays and birthdays could only be told apart by reading them. A pill can show one
color, hence one tag. A shared row means renaming or recoloring once restyles every event; a color
stored per event would keep its meaning in people's heads, and free text would split "Bill" from
"Bills". The palette is fixed so that every choice stays readable on the dark theme.
**Tradeoff:** No second tag, no different tag for one occurrence, no filtering, and no tagging in
bulk. A deleted tag is gone, along with which events wore it: the confirmation is the safeguard,
since a tag is quick to recreate ([ADR-007](../adr/ADR-007-soft-delete-boundary.md)). Reads carry
the resolved tag, so a rename makes every open calendar refetch its occurrences. The editor drops
a picked tag that is deleted while it is open, and sends the tag only when it changed, so a tag
deleted meanwhile does not refuse the save.

A dashboard holds at most 50 tags, which bounds the picker rather than storage.

### 8. Creating events is capped

Creating an event is refused once the creator holds the configured ceiling, or once the dashboard
does. Trashed events count until the reaper purges them ([ADR-020](../adr/ADR-020-resource-quotas.md));
editing and deleting are never gated.

### 9. The day list is an index; the details hold the rest

**Decision:** A card shows what tells one event from another and never grows with its content.
Everything else, editing and deleting included, is one press away in the event details.
**Why:** A card that prints its notes lets one event with a long list in them push the rest of the
day off the screen. People's full names and the repeat pattern have no room on a card, and the
editor, the other place they show, is closed to a viewer.
**Tradeoff:** Editing and deleting each take one press more. How a series repeats is on the event
rather than its occurrences, so the details read it when they open; until it arrives, or if it
can't be read, they say only "Repeats". The pattern names weekdays in the event's own timezone, as
the editor does, so for a timed event far from the viewer's zone they can differ from the date
shown above them. The agenda and the calendar widget do not open the details.

### 10. Repeats are picked ready-made; building a rule is the exception

**Decision:** One menu of whole rules, and the controls that build one only behind Custom. Which
entry is showing is the editor's own state rather than the event's: it is matched from the stored
rule on opening, so nothing new is saved.
**Why:** Nearly every household repeat is one of a handful, and assembling "every other Thursday"
from a number, a unit and a weekday takes three controls to say what one line can.
**Tradeoff:** A monthly repeat on the 29th, 30th or 31st skips the months without that day, a
yearly one on February 29 the years without it, and "every weekday" on an event dated to a weekend
first appears on the Monday; the menu says none of this. Picking a ready-made repeat replaces a
custom rule, and going back to Custom does not bring it back; discarding the edit does.

### 11. Unsaved changes are found by comparing, and guarded only inside the editor

**Decision:** The editor compares what would be saved with what it opened on, rather than noting
that something was touched, and asks through the app's own confirm dialog.
**Why:** A question that appears when nothing would be lost teaches people to dismiss it.
**Tradeoff:** Leaving the page, reloading and closing the tab still drop the draft, and so does a
tag name typed but never added. If the event's tag is deleted while the editor is open, the editor
lets go of it and then asks, though nothing of the person's own is at stake. On a stalled connection
the editor stays shut to every way out until the browser gives up on the save: closing sooner would
drop the draft before anyone knows whether it was stored.

## Access

Events inherit access from the dashboard they belong to (owner / editor / viewer). Their own
`/shares` endpoints are 409 stubs. See [FDR-004](FDR-004-sharing-and-access.md).

A viewer sees the calendar with no **Add event**, no edit or delete in the event details, and the trash
without its actions; the panel says **View only**. Until the dashboard's role is known the page
offers no edits. An editor already open when access is withdrawn stays open; the server refuses
its save.

## Open Questions

- **Reminders are unbuilt, and the schema for them is kept on purpose (decided 2026-07-25).** The
  `CalendarReminder` table — `calendar_event_id` + `minutes_before`, cascading on event delete — has
  no router, service or reader, and nothing has ever written a row to it. It is reserved for a
  future "notify me N minutes before" feature, not leftover from a removed one, so leave it in place
  rather than re-flagging it as dead code. Building it needs a scheduler, notification delivery,
  per-user opt-in and timezone handling — none of which exist. Its `minutes_before` CHECK constraint
  (#30) lands with the feature, not before.
- Not to be confused with the agenda widget's **list reminders**, which are list items carrying a due
  date and have nothing to do with this table. See [FDR-005](FDR-005-lists.md).

## Related

- **ADRs:** ADR-006 (REST fetch + SSE patch), ADR-007 (the delete boundary), ADR-015 (SSE write choreography),
  ADR-020 (resource quotas)
- **FDRs:** FDR-003 (Widgets), FDR-004 (Sharing & Access)
