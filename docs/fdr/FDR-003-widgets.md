# FDR-003: Widgets

**Status:** Active
**Last reviewed:** 2026-12-28

## Overview

Widgets are the tiles inside a dashboard grid. There are four types — **list**, **clock**,
**calendar**, and **agenda** — added through a wizard and rendered by type. This FDR covers what each
widget does and how a widget binds to (or creates) a resource. The grid and layout mechanics are
[FDR-002](FDR-002-dashboards-and-layout.md).

## Behavior

- **Add-widget wizard.** Pick a type, then — for a list — pick or create the list it shows, or —
  for a calendar — pick its view.
- **List widget.** Shows a list; on add, bind an existing list or auto-create a new one. Deliberately
  **not** drag-reorderable inside the grid (its own drag would fight react-grid-layout's).
- **Clock widget.** Shows the current time. No bound resource. On a shared dashboard it shows one
  saved zone for everyone, UTC when none is set; a zone the browser cannot format reads as unset
  rather than breaking the dashboard. Which names it accepts is [FDR-006](FDR-006-calendar-and-events.md)'s rule.
- **Calendar widget.** Shows a calendar view of events. Re-derives "today" at local midnight so an
  always-on display doesn't stick on yesterday. Week/month day cells link to the full calendar at
  the selected local date and dashboard. The whole day is keyboard-accessible and exposes its date
  and event count. A cell fills every pill row it has room for; the "+N" for the rest sits on the
  date's line rather than in a row of its own, so a day never shows a count in place of an event
  it had room to name. Below about 80px of width a pill drops its time and stacks its participant
  dots, so the title keeps nearly all of it. The title is cut at the edge with a short fade rather
  than an ellipsis, which would cost one of the few letters that fit; this holds on the calendar
  page too. The month view picks its cell layout
  from the measured grid: the date has one small size that fits every cell, and only a cell too
  short for a pill under it folds into one line — date, first title, "+N" — with a dot standing in for the title where even that
  will not fit beside the count. Every week of the month stays in view at any widget size; the
  grid never scrolls. The week view keeps seven columns down to 460px of widget width; below that
  it lists one row per day, as tall as its events up to four and a "+N", and the list scrolls.
- **Agenda widget.** Shows today / overdue / upcoming items; background-refetches on a day rollover.
  Its reminders come from `GET /lists/details` — one dashboard-scoped batch of every list with its
  items — rather than composing summaries plus one detail request per list client-side. The batch
  always reads the network, never a client cache, so SSE handler order is not load-bearing.
  Someone else's item add, check, edit or delete patches the reminders from the event; only a change
  the event cannot describe, or one to a list this tab does not hold, reads the batch again. So
  does a patch, this tab's own included, that lands while the reminders are being read: that
  response may predate it, so it is never shown.
- **Lists load once per dashboard.** A list widget's first load, the agenda and the add-widget
  list picker all share that one batch while it is in flight, and it fills the list caches without
  overwriting an entry already loaded. So a dashboard opens on one list request however many list
  widgets it has, and a list bound from a picker that loaded the batch needs no fetch. A batch that
  a list event or this tab's own write overtakes seeds no list cache, since it predates the change;
  its callers still receive it, and re-read if the change reached them. A caller that asks after it
  makes the batch read again, and that newer answer is what everyone waiting receives and what
  seeds the caches. A refetch of one held list still asks for that list alone.
- Widgets update live: a change to the underlying list or calendar patches the widget in place via
  SSE rather than requiring a manual refresh.

## Design Decisions

### 1. Four fixed widget types, bound to resources where relevant

**Decision:** `WidgetType` is `'calendar' | 'agenda' | 'list' | 'clock'`. Only the list widget binds
a resource row (`list_id`); calendar and agenda show the dashboard's own events and lists, and clock
binds nothing.
**Why:** A small, explicit set keeps the add-wizard, renderer, and resource wiring tractable.
**Tradeoff:** Adding a type is a cross-cutting change — it touches the `WidgetType` union, the
`WidgetRenderer` switch, the add-widget type step (plus a step of its own if it needs one), and
the resource fetch/SSE wiring.

### 2. List widget can bind-or-create on add

**Decision:** Adding a list widget either binds an existing list or auto-creates one.
**Why:** Removes a two-step "make the list first, then add the widget" dance for the common case of a
fresh list.
**Tradeoff:** Two code paths (bind vs. create) in the add flow.
**Binding:** The widget row names its list in `list_id`, a foreign key to `lists`, so the database
refuses a widget whose list does not exist, and a unique index on dashboard plus `list_id` allows
a list one widget per dashboard. It is the only binding: the generic type-and-id pair it replaced
is gone from the table and the API.
A second bound type would get its own key column rather than share a generic pair that cannot
carry a foreign key.

### 3. Day-dependent widgets refresh at local midnight

**Decision:** Calendar and agenda widgets re-derive "today" from a shared `useLocalDay()` hook that
ticks at the next local midnight (DST-safe) and on tab wake.
**Why:** FrontDashboard is built for always-on wall displays; without this, a widget shows
yesterday's agenda after midnight until manually refreshed. See [FDR-006](FDR-006-calendar-and-events.md).
**Tradeoff:** Day-dependent widgets carry a time-tick dependency instead of being purely data-driven.

### 4. List widget is intentionally not reorderable

**Decision:** The dashboard `ListWidget` does not support drag-reorder of its items.
**Why:** It lives inside react-grid-layout, whose own drag gesture would conflict with an
item-reorder drag. Reordering is available in the full Lists UI instead. See
[FDR-005](FDR-005-lists.md).
**Tradeoff:** Item reorder isn't available from the dashboard tile.

### 5. A widget config change patches other tabs rather than reloading them

**Decision:** `PATCH /dashboards/{id}/widgets/{wid}` broadcasts the new config, and other viewers
patch that widget in place. The patch deliberately leaves `dashboard.version` alone.
**Why:** Toggling a calendar widget between week and month is a cheap action that cost every other
viewer a full dashboard GET. Only layout writes move the version, and `PUT /layout` compares it to
detect a concurrent edit — advancing it from a config event would let a stale layout save claim to
be current.
**Tradeoff:** The discriminator is `changed_fields` being exactly `['widgets']`, since add and
delete both carry `'layout'`; a future write that touches widgets *and* the version must not reuse
that shape. The vocabulary and its full refetch table are in
[FDR-008 §10](FDR-008-realtime-sse.md). Events that still reload are debounced, so a widget drag
costs one GET per tab rather than one per event.

## Access

Widgets inherit the access of the dashboard that contains them and the resource they bind. Editors
can add/remove widgets; viewers see them read-only. A viewer's list tile has no add box or
toggles and never rewrites its own config; a calendar tile's view tabs switch on their screen
only, since the saved view is everyone's. See [FDR-004](FDR-004-sharing-and-access.md).

## Related

- **ADRs:** ADR-006 (REST fetch + SSE patch), ADR-001 (per-resource sharing)
- **FDRs:** FDR-002 (Dashboards & Layout), FDR-005 (Lists), FDR-006 (Calendar & Events)
