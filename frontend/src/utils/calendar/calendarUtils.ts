import type { CalendarOccurrence } from '../../api/calendar'
import { formatDuration, getDurationMinutes } from './calendarEditorDurationUtils'

export const DEFAULT_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export const CALENDAR_WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
export const CALENDAR_WEEKDAY_LABELS_COMPACT = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const

export function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

export function startOfDay(date: Date): Date {
  const next = new Date(date)
  next.setHours(0, 0, 0, 0)
  return next
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

export function startOfWeek(date: Date): Date {
  const next = startOfDay(date)
  return addDays(next, -next.getDay())
}

export function calendarWindow(monthDate: Date): { start: string; end: string } {
  const monthStart = startOfMonth(monthDate)
  const gridStart = startOfWeek(monthStart)
  const gridEnd = addDays(gridStart, 42)
  return {
    start: gridStart.toISOString(),
    end: gridEnd.toISOString(),
  }
}

export function dateKey(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * A bare `YYYY-MM-DD` calendar day as this browser's midnight on it, the inverse of `dateKey`.
 *
 * Split by hand: `new Date(day)` reads a bare date as UTC midnight, which anywhere west of
 * Greenwich is the *previous* day.
 */
export function parseCalendarDay(day: string): Date {
  const [year, month, dayOfMonth] = day.split('-').map(Number)
  return new Date(year, month - 1, dayOfMonth)
}

/** Format a bare `YYYY-MM-DD` calendar day (a list item's `due_date`) as e.g. "Jul 25". */
export function formatCalendarDay(day: string): string {
  return DAY_FORMAT.format(parseCalendarDay(day))
}

export function formatMonthLabel(date: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'long',
    year: 'numeric',
  }).format(date)
}

export function formatHeadingDate(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(date)
}

/** A date as a sentence names it: "January 18". */
export function formatMonthDay(date: Date): string {
  return new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' }).format(date)
}

export function formatDayNumber(date: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
  }).format(date)
}

// Built once: a formatter is costly to construct, and these run for every pill on every render.
const TIME_FORMAT = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const DATE_TIME_FORMAT = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})
const DAY_FORMAT = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

function formatOccurrenceTime(start: string, end: string, allDay: boolean): string {
  if (allDay) return 'All day'
  return `${TIME_FORMAT.format(new Date(start))} - ${TIME_FORMAT.format(new Date(end))}`
}

/** An occurrence's time, or its dates when it runs past one day. */
export function formatOccurrenceSpan(occurrence: CalendarOccurrence): string {
  const { occurrence_start: start, occurrence_end: end, all_day: allDay } = occurrence
  if (!isMultiDayOccurrence(occurrence)) return formatOccurrenceTime(start, end, allDay)
  if (allDay) {
    const { first, last } = occurrenceDays(occurrence)
    return `${formatCalendarDay(first)} - ${formatCalendarDay(last)}`
  }
  return `${DATE_TIME_FORMAT.format(new Date(start))} - ${DATE_TIME_FORMAT.format(new Date(end))}`
}

/** An occurrence's days written out, and under them its hours and how long it runs. */
export function describeOccurrenceWhen(occurrence: CalendarOccurrence): {
  days: string
  time: string
} {
  const { occurrence_start: start, occurrence_end: end, all_day: allDay } = occurrence
  const first = parseCalendarDay(occurrenceDays(occurrence).first)
  const last = parseCalendarDay(occurrenceDays(occurrence).last)
  const multiDay = isMultiDayOccurrence(occurrence)
  const days = multiDay
    ? `${formatHeadingDate(first)} to ${formatHeadingDate(last)}`
    : formatHeadingDate(first)
  if (allDay) {
    // Counted in days, since one that holds a clock change isn't 24 hours long.
    const count = Math.round((last.getTime() - first.getTime()) / 86_400_000) + 1
    return { days, time: multiDay ? `All day · ${formatDuration(count * 60 * 24)}` : 'All day' }
  }
  const minutes = getDurationMinutes(start, end)
  const duration = minutes ? ` · ${formatDuration(minutes)}` : ''
  return { days, time: `${formatOccurrenceTime(start, end, false)}${duration}` }
}

type CalendarOccurrenceCellLabelVariant = 'full' | 'compact'

function formatCellTime(value: string, variant: CalendarOccurrenceCellLabelVariant): string {
  if (variant === 'compact') {
    const d = new Date(value)
    let h = d.getHours()
    const m = d.getMinutes()
    const ampm = h >= 12 ? 'PM' : 'AM'
    h = h % 12 || 12
    return m === 0 ? `${h}${ampm}` : `${h}:${String(m).padStart(2, '0')}${ampm}`
  }

  return TIME_FORMAT.format(new Date(value))
}

export function formatCalendarOccurrenceCellLabel(
  occurrence: CalendarOccurrence,
  day: Date,
  variant: CalendarOccurrenceCellLabelVariant = 'full',
): string {
  const prefix = calendarOccurrenceCellPrefix(occurrence, day, variant)
  return prefix ? `${prefix} ${occurrence.title}` : occurrence.title
}

/** What a cell says before the title: the time, or where in a multi-day span this day falls. */
export function calendarOccurrenceCellPrefix(
  occurrence: CalendarOccurrence,
  day: Date,
  variant: CalendarOccurrenceCellLabelVariant = 'full',
): string {
  if (occurrence.all_day) {
    return variant === 'compact' ? '' : 'All day'
  }

  if (!isMultiDayOccurrence(occurrence)) {
    return formatCellTime(occurrence.occurrence_start, variant)
  }

  const dayId = dateKey(day)
  const { first, last } = occurrenceDays(occurrence)
  if (dayId === first) {
    return `${variant === 'compact' ? 'Start' : 'Starts'} ${formatCellTime(occurrence.occurrence_start, variant)}`
  }
  if (dayId === last) {
    return `${variant === 'compact' ? 'End' : 'Ends'} ${formatCellTime(occurrence.occurrence_end, variant)}`
  }
  return variant === 'compact' ? 'Cont.' : 'Continues'
}

/** How hover text ends: the tag its color stands for, and whether it repeats. */
export function formatOccurrenceMarks({ tag, recurring }: CalendarOccurrence): string {
  return `${tag ? ` · ${tag.name}` : ''}${recurring ? ' · repeats' : ''}`
}

/** A pill's hover text: all of what it has no room to show, and what its color stands for. */
export function formatCalendarOccurrenceCellTitle(
  occurrence: CalendarOccurrence,
  day: Date,
): string {
  const marks = formatOccurrenceMarks(occurrence)
  if (!isMultiDayOccurrence(occurrence)) {
    return `${occurrence.title}: ${formatOccurrenceTime(
      occurrence.occurrence_start,
      occurrence.occurrence_end,
      occurrence.all_day,
    )}${marks}`
  }

  return `${formatCalendarOccurrenceCellLabel(occurrence, day)} (${formatOccurrenceSpan(occurrence)})${marks}`
}

export function toLocalInputValue(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${year}-${month}-${day}T${hours}:${minutes}`
}

export function defaultLocalDateTime(hoursFromNow: number): string {
  const date = new Date()
  date.setMinutes(0, 0, 0)
  date.setHours(date.getHours() + hoursFromNow)
  return toLocalInputValue(date)
}

export function occursOnDate(occurrence: CalendarOccurrence, day: Date): boolean {
  const { first, last } = occurrenceDays(occurrence)
  const dayId = dateKey(day)
  return first <= dayId && dayId <= last
}

/**
 * The first and last calendar days an occurrence covers, as inclusive `YYYY-MM-DD` keys.
 *
 * An all-day event's are its own dates, the same for everyone; a timed event's are the viewer's.
 * Placement, badges, labels and sorting all read days from here, so they cannot disagree.
 */
export function occurrenceDays(occurrence: CalendarOccurrence): { first: string; last: string } {
  if (occurrence.start_date && occurrence.end_date) {
    return { first: occurrence.start_date, last: occurrence.end_date }
  }
  return {
    first: dateKey(occurrence.occurrence_start),
    // The end is exclusive, and may sit exactly on a midnight.
    last: dateKey(new Date(Date.parse(occurrence.occurrence_end) - 1)),
  }
}

/** Where an occurrence sorts on this viewer's calendar: an all-day one leads its first day. */
export function occurrenceSortTime(occurrence: CalendarOccurrence): number {
  return occurrence.start_date
    ? parseCalendarDay(occurrence.start_date).getTime()
    : Date.parse(occurrence.occurrence_start)
}

export function isMultiDayOccurrence(occurrence: CalendarOccurrence): boolean {
  const { first, last } = occurrenceDays(occurrence)
  return first !== last
}

export function occurrencesForDate(
  occurrences: CalendarOccurrence[],
  day: Date,
): CalendarOccurrence[] {
  return occurrences.filter((occurrence) => occursOnDate(occurrence, day))
}

export function monthGridDays(monthDate: Date): Date[] {
  const monthStart = startOfMonth(monthDate)
  const gridStart = startOfWeek(monthStart)
  return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index))
}

export function monthWeeksInView(monthDate: Date): Date[] {
  const month = monthDate.getMonth()
  const days = monthGridDays(monthDate)

  for (let end = days.length; end > 0; end -= 7) {
    const week = days.slice(end - 7, end)
    if (week.some((day) => day.getMonth() === month)) {
      return days.slice(0, end)
    }
  }

  return days
}

/** "1 event" or "3 events", for a label a screen reader will read aloud. */
export function formatEventCount(count: number): string {
  return `${count} ${count === 1 ? 'event' : 'events'}`
}
