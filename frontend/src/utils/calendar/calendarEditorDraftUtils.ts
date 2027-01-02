import type {
  CalendarEvent,
  CalendarOccurrence,
  UpdateCalendarEventInput,
} from '../../api/calendar'
import type { CalendarOccurrenceUpdate, RecurrenceRule } from '../../api/generated/contract'
import { getDurationMinutes } from './calendarEditorDurationUtils'
import { dateKey, defaultLocalDateTime, toLocalInputValue } from './calendarUtils'

// Derived, so a frequency added backend-side reaches the editor instead of diverging quietly.
export type RecurrenceMode = RecurrenceRule['frequency'] | 'none'
export type EditorMode = 'create' | 'edit'
export type CalendarEditorDraft = {
  title: string
  description: string
  eventLocation: string
  startsAt: string
  endsAt: string
  allDay: boolean
  recurrenceMode: RecurrenceMode
  recurrenceInterval: string
  recurrenceWeekdays: number[]
  recurrenceEndsOn: string
  participants: string[]
  tagId: string | null
}

export const WEEKDAY_PICKER_OPTIONS = [
  { label: 'Su', name: 'Sun', long: 'Sunday', value: 6 },
  { label: 'Mo', name: 'Mon', long: 'Monday', value: 0 },
  { label: 'Tu', name: 'Tue', long: 'Tuesday', value: 1 },
  { label: 'We', name: 'Wed', long: 'Wednesday', value: 2 },
  { label: 'Th', name: 'Thu', long: 'Thursday', value: 3 },
  { label: 'Fr', name: 'Fri', long: 'Friday', value: 4 },
  { label: 'Sa', name: 'Sat', long: 'Saturday', value: 5 },
] as const

export type RepeatRule = Pick<
  CalendarEditorDraft,
  'recurrenceMode' | 'recurrenceInterval' | 'recurrenceWeekdays'
>

const REPEAT_PRESETS = [
  'none',
  'daily',
  'weekdays',
  'weekly',
  'biweekly',
  'monthly',
  'yearly',
] as const
export type RepeatPreset = (typeof REPEAT_PRESETS)[number]
/** What the repeat menu holds: a ready-made rule, or `custom` for one set by hand. */
export type RepeatChoice = RepeatPreset | 'custom'

const WORKWEEK = [0, 1, 2, 3, 4]

/** The rule a ready-made repeat stands for. One named after its weekday takes `startDate`'s. */
export function repeatPresetRule(preset: RepeatPreset, startDate: string): RepeatRule {
  const weekday = getLocalInputWeekday(`${startDate}T00:00`)
  const ownDay = weekday == null ? [] : [weekday]
  const rule = (mode: RecurrenceMode, interval = '1', weekdays: number[] = []): RepeatRule => ({
    recurrenceMode: mode,
    recurrenceInterval: interval,
    recurrenceWeekdays: weekdays,
  })
  switch (preset) {
    case 'weekdays':
      return rule('weekly', '1', WORKWEEK)
    case 'weekly':
      return rule('weekly', '1', ownDay)
    case 'biweekly':
      return rule('weekly', '2', ownDay)
    default:
      return rule(preset)
  }
}

/** The menu entry a draft opens on: the preset with exactly its rule, else `custom`. */
export function repeatChoiceFromDraft(draft: CalendarEditorDraft): RepeatChoice {
  const match = REPEAT_PRESETS.find((preset) => {
    const rule = repeatPresetRule(preset, draft.startsAt.slice(0, 10))
    return (
      rule.recurrenceMode === draft.recurrenceMode &&
      rule.recurrenceInterval === draft.recurrenceInterval &&
      rule.recurrenceWeekdays.join() === draft.recurrenceWeekdays.join()
    )
  })
  return match ?? 'custom'
}

/** The repeat menu, worded for the date picked; in general terms while that date is cleared. */
export function repeatMenuOptions(startDate: string): { value: RepeatChoice; label: string }[] {
  const date = new Date(`${startDate}T00:00`)
  const known = !Number.isNaN(date.getTime())
  const weekday = known
    ? WEEKDAY_PICKER_OPTIONS.find((option) => option.value === toMondayWeekday(date.getDay()))?.long
    : 'week'
  const monthDay = new Intl.DateTimeFormat('en', { month: 'long', day: 'numeric' })
  const labels: Record<RepeatChoice, string> = {
    none: "Doesn't repeat",
    daily: 'Every day',
    weekdays: 'Every weekday, Monday to Friday',
    weekly: `Every ${weekday}`,
    biweekly: `Every other ${weekday}`,
    monthly: known ? `Every month on the ${ordinal(date.getDate())}` : 'Every month',
    yearly: known ? `Every year on ${monthDay.format(date)}` : 'Every year',
    custom: 'Custom',
  }
  return [...REPEAT_PRESETS, 'custom' as const].map((value) => ({ value, label: labels[value] }))
}

const ORDINAL_RULES = new Intl.PluralRules('en', { type: 'ordinal' })
const ORDINAL_SUFFIX: Partial<Record<Intl.LDMLPluralRule, string>> = {
  one: 'st',
  two: 'nd',
  few: 'rd',
}

function ordinal(day: number): string {
  return `${day}${ORDINAL_SUFFIX[ORDINAL_RULES.select(day)] ?? 'th'}`
}

/** Whether closing would lose something: the two drafts would save as different events. */
export function draftsDiffer(a: CalendarEditorDraft, b: CalendarEditorDraft): boolean {
  return JSON.stringify(savedShape(a)) !== JSON.stringify(savedShape(b))
}

/** A draft without what never reaches the server: stray spaces, pick order, unused repeat fields. */
function savedShape(draft: CalendarEditorDraft) {
  const repeats = draft.recurrenceMode !== 'none'
  return {
    ...draft,
    title: draft.title.trim(),
    description: draft.description.trim(),
    eventLocation: draft.eventLocation.trim(),
    participants: [...draft.participants].sort(),
    recurrenceInterval: repeats ? Number(draft.recurrenceInterval) || 1 : null,
    recurrenceWeekdays:
      draft.recurrenceMode === 'weekly'
        ? [...draft.recurrenceWeekdays].sort((a, b) => a - b)
        : null,
    recurrenceEndsOn: repeats ? draft.recurrenceEndsOn : null,
  }
}

export function createDefaultCalendarEditorDraft(baseDate?: Date): CalendarEditorDraft {
  const { startsAt, endsAt } = createDefaultEventWindow(baseDate)
  return {
    title: '',
    description: '',
    eventLocation: '',
    startsAt,
    endsAt,
    allDay: false,
    recurrenceMode: 'none',
    recurrenceInterval: '1',
    recurrenceWeekdays: [],
    recurrenceEndsOn: '',
    participants: [],
    tagId: null,
  }
}

export function createCalendarEditorDraftFromEvent(event: CalendarEvent): CalendarEditorDraft {
  // An all-day event opens on its own dates; read as instants, its midnights fall on the viewer's
  // clock at another hour, and saving would store the wrong days.
  const startsAt = event.start_date ? `${event.start_date}T00:00` : event.starts_at
  const endsAt = event.end_date ? exclusiveAllDayEnd(event.end_date) : event.ends_at
  return {
    title: event.title,
    description: event.description ?? '',
    eventLocation: event.location ?? '',
    startsAt: toLocalInputValue(new Date(startsAt)),
    endsAt: toLocalInputValue(new Date(endsAt)),
    allDay: event.all_day,
    recurrenceMode: event.recurrence?.frequency ?? 'none',
    recurrenceInterval: String(event.recurrence?.interval ?? 1),
    recurrenceWeekdays: getInitialWeeklySelection(startsAt, event.recurrence),
    recurrenceEndsOn: event.recurrence
      ? deriveRecurrenceEndDate(
          startsAt,
          event.recurrence,
          event.all_day ? event.timezone : undefined,
        )
      : '',
    participants: event.participants.map((participant) => participant.user_id),
    tagId: event.tag?.id ?? null,
  }
}

/** A draft of one date of a series. It never repeats; people and tag are its series' own. */
export function createDraftFromOccurrence(occurrence: CalendarOccurrence): CalendarEditorDraft {
  // All-day dates are read as dates, for the reason `createCalendarEditorDraftFromEvent` gives.
  const startsAt = occurrence.start_date
    ? `${occurrence.start_date}T00:00`
    : occurrence.occurrence_start
  const endsAt = occurrence.end_date
    ? exclusiveAllDayEnd(occurrence.end_date)
    : occurrence.occurrence_end
  return {
    ...createDefaultCalendarEditorDraft(),
    title: occurrence.title,
    description: occurrence.description ?? '',
    eventLocation: occurrence.location ?? '',
    startsAt: toLocalInputValue(new Date(startsAt)),
    endsAt: toLocalInputValue(new Date(endsAt)),
    allDay: occurrence.all_day,
    participants: occurrence.participants.map((participant) => participant.user_id),
    tagId: occurrence.tag?.id ?? null,
  }
}

export function syncCreateDraftToSelectedDate({
  selectedDate,
  startsAt,
  endsAt,
  recurrenceMode,
  recurrenceWeekdays,
}: {
  selectedDate: Date
  startsAt: string
  endsAt: string
  recurrenceMode: RecurrenceMode
  recurrenceWeekdays: number[]
}): Pick<CalendarEditorDraft, 'startsAt' | 'endsAt' | 'recurrenceWeekdays'> {
  const fallbackDraft = createDefaultCalendarEditorDraft(selectedDate)
  const nextStartsAt = applyDateToDateTimeInput(startsAt, selectedDate) ?? fallbackDraft.startsAt
  const durationToPreserve =
    getDurationMinutes(startsAt, endsAt) ??
    getDurationMinutes(fallbackDraft.startsAt, fallbackDraft.endsAt) ??
    60

  const nextStartDate = new Date(nextStartsAt)
  const nextEndDate = new Date(nextStartDate)
  nextEndDate.setMinutes(nextEndDate.getMinutes() + durationToPreserve)

  return {
    startsAt: nextStartsAt,
    endsAt: toLocalInputValue(nextEndDate),
    recurrenceWeekdays: syncWeeklySelectionWithStartDate(
      recurrenceMode,
      startsAt,
      nextStartsAt,
      recurrenceWeekdays,
    ),
  }
}

function toMondayWeekday(jsDay: number): number {
  return (jsDay + 6) % 7
}

export function getRecurringOverlapWarning(
  startsAt: string,
  endsAt: string,
  mode: RecurrenceMode,
  intervalValue: string,
): string | null {
  const start = new Date(startsAt)
  const end = new Date(endsAt)
  const interval = Math.max(1, Number(intervalValue) || 1)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null

  const nextStart = new Date(start)
  switch (mode) {
    case 'daily':
      nextStart.setDate(nextStart.getDate() + interval)
      break
    case 'weekly':
      nextStart.setDate(nextStart.getDate() + interval * 7)
      break
    case 'monthly':
      nextStart.setMonth(nextStart.getMonth() + interval)
      break
    case 'yearly':
      nextStart.setFullYear(nextStart.getFullYear() + interval)
      break
    default:
      return null
  }

  if (end <= nextStart) return null
  return 'This event lasts longer than the repeat interval, so repeated occurrences will overlap each other.'
}

export function repeatUnitLabel(mode: RecurrenceMode, interval: number): string {
  const plural = interval === 1 ? '' : 's'
  switch (mode) {
    case 'daily':
      return `day${plural}`
    case 'weekly':
      return `week${plural}`
    case 'monthly':
      return `month${plural}`
    case 'yearly':
      return `year${plural}`
    default:
      return 'time'
  }
}

/** A repeat rule in plain words: "Every other Monday and Thursday until Jan 1, 2027". */
export function formatRecurrenceSummary(
  mode: RecurrenceMode,
  interval: number,
  weekdays: number[],
  endsOn: string,
): string {
  if (mode === 'none') return ''
  const unit = repeatUnitLabel(mode, interval === 2 ? 1 : interval)
  const isWorkweek = mode === 'weekly' && [...weekdays].sort().join() === WORKWEEK.join()
  const days =
    isWorkweek && interval === 1
      ? 'weekday'
      : new Intl.ListFormat('en', { type: 'conjunction' }).format(
          mode === 'weekly'
            ? WEEKDAY_PICKER_OPTIONS.filter((option) => weekdays.includes(option.value)).map(
                (option) => option.long,
              )
            : [],
        )
  const every = interval === 1 ? 'Every' : interval === 2 ? 'Every other' : `Every ${interval}`
  // "Every other Monday" reads naturally; "Every 3 Mondays" does not, so a larger gap names weeks.
  const cadence =
    days && interval <= 2 ? `${every} ${days}` : `${every} ${unit}${days ? ` on ${days}` : ''}`
  return endsOn ? `${cadence} until ${formatEndDateLabel(endsOn)}` : cadence
}

/** How a series repeats, in the editor's own words; '' for an event that doesn't. */
export function describeRecurrence(event: CalendarEvent): string {
  const draft = createCalendarEditorDraftFromEvent(event)
  return formatRecurrenceSummary(
    draft.recurrenceMode,
    Number(draft.recurrenceInterval),
    draft.recurrenceWeekdays,
    draft.recurrenceEndsOn,
  )
}

function getInitialWeeklySelection(startsAt: string, recurrence: RecurrenceRule | null): number[] {
  if (recurrence?.frequency === 'weekly' && recurrence.by_weekday?.length) {
    return [...new Set(recurrence.by_weekday)].sort((a, b) => a - b)
  }
  return recurrence?.frequency === 'weekly' ? [toMondayWeekday(new Date(startsAt).getDay())] : []
}

/** The date a rule stops on, reading its `until` in `timeZone`, or the viewer's when omitted. */
function deriveRecurrenceEndDate(
  startsAt: string,
  recurrence: RecurrenceRule,
  timeZone?: string,
): string {
  // Swedish is the locale that writes a date as `YYYY-MM-DD`.
  if (recurrence.until) {
    return new Date(recurrence.until).toLocaleDateString('sv-SE', { timeZone })
  }
  if (!recurrence.count || recurrence.count <= 1) return ''

  const date = new Date(startsAt)
  const repeatsToAdvance = recurrence.count - 1
  const interval = recurrence.interval
  for (let index = 0; index < repeatsToAdvance; index += 1) {
    switch (recurrence.frequency) {
      case 'daily':
        date.setDate(date.getDate() + interval)
        break
      case 'weekly':
        date.setDate(date.getDate() + interval * 7)
        break
      case 'monthly':
        date.setMonth(date.getMonth() + interval)
        break
      case 'yearly':
        date.setFullYear(date.getFullYear() + interval)
        break
      default:
        return ''
    }
  }
  return dateKey(date)
}

function toRecurrenceUntilIso(value: string): string {
  return new Date(`${value}T23:59:59`).toISOString()
}

function createDefaultEventWindow(baseDate?: Date): {
  startsAt: string
  endsAt: string
} {
  if (!baseDate || dateKey(baseDate) === dateKey(new Date())) {
    return {
      startsAt: defaultLocalDateTime(1),
      endsAt: defaultLocalDateTime(2),
    }
  }

  const start = new Date(baseDate)
  start.setHours(9, 0, 0, 0)

  const end = new Date(baseDate)
  end.setHours(10, 0, 0, 0)

  return {
    startsAt: toLocalInputValue(start),
    endsAt: toLocalInputValue(end),
  }
}

function applyDateToDateTimeInput(value: string, targetDate: Date): string | null {
  const current = new Date(value)
  if (Number.isNaN(current.getTime())) return null

  const next = new Date(targetDate)
  next.setHours(current.getHours(), current.getMinutes(), 0, 0)
  return toLocalInputValue(next)
}

/** `date` shifted by whole days, in local time — month/year rollover handled by Date itself. */
export function shiftDateValue(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number)
  return dateKey(new Date(year, month - 1, day + days))
}

export function daysBetweenDateValues(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  const ms = new Date(ty, tm - 1, td).getTime() - new Date(fy, fm - 1, fd).getTime()
  return Math.round(ms / 86_400_000)
}

/**
 * The last date an all-day span covers, for display: the stored end is exclusive, so the day
 * before it is what a person means by "ends on". Clamped to the start date so an unusable end
 * (mid-edit, or an inverted timed pair the toggle inherited) reads as a one-day event.
 */
export function inclusiveAllDayEndDate(startsAt: string, endsAt: string): string {
  const startDate = startsAt.slice(0, 10)
  const end = new Date(endsAt)
  if (Number.isNaN(end.getTime())) return startDate
  const lastCoveredDate = dateKey(new Date(end.getTime() - 1))
  // Clamp only against a real start — a mid-edit cleared start must not eat a valid end.
  const startIsDate = /^\d{4}-\d{2}-\d{2}$/.test(startDate)
  return startIsDate && lastCoveredDate < startDate ? startDate : lastCoveredDate
}

/** The exclusive midnight end the wire wants, from the inclusive date the input shows. */
export function exclusiveAllDayEnd(inclusiveEndDate: string): string {
  return `${shiftDateValue(inclusiveEndDate, 1)}T00:00`
}

function syncWeeklySelectionWithStartDate(
  recurrenceMode: RecurrenceMode,
  previousStartsAt: string,
  nextStartsAt: string,
  recurrenceWeekdays: number[],
): number[] {
  if (recurrenceMode !== 'weekly') return recurrenceWeekdays

  const nextStartWeekday = getLocalInputWeekday(nextStartsAt)
  if (nextStartWeekday == null) return recurrenceWeekdays
  if (recurrenceWeekdays.length === 0) return [nextStartWeekday]

  const previousStartWeekday = getLocalInputWeekday(previousStartsAt)
  if (
    previousStartWeekday != null &&
    recurrenceWeekdays.length === 1 &&
    recurrenceWeekdays[0] === previousStartWeekday
  ) {
    return recurrenceWeekdays[0] === nextStartWeekday ? recurrenceWeekdays : [nextStartWeekday]
  }

  return recurrenceWeekdays
}

function getLocalInputWeekday(value: string): number | null {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return toMondayWeekday(date.getDay())
}

function formatEndDateLabel(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(`${value}T12:00:00`))
}

/** The recurrence rule a draft describes, or null when it does not repeat. */
function buildRecurrenceFromDraft(
  draft: CalendarEditorDraft,
): UpdateCalendarEventInput['recurrence'] {
  if (draft.recurrenceMode === 'none') return null
  return {
    frequency: draft.recurrenceMode,
    interval: Number(draft.recurrenceInterval) || 1,
    until: draft.recurrenceEndsOn ? toRecurrenceUntilIso(draft.recurrenceEndsOn) : undefined,
    ...(draft.recurrenceMode === 'weekly'
      ? { by_weekday: [...draft.recurrenceWeekdays].sort((a, b) => a - b) }
      : {}),
  }
}

/** The schedule a draft describes — one builder for create and edit, so the two cannot drift. */
export function buildScheduleFromDraft(draft: CalendarEditorDraft) {
  // The editor writes all-day bounds as its own midnights, whatever time was stored.
  const startsAt = draft.allDay ? `${draft.startsAt.slice(0, 10)}T00:00` : draft.startsAt
  const endsAt = draft.allDay
    ? exclusiveAllDayEnd(inclusiveAllDayEndDate(draft.startsAt, draft.endsAt))
    : draft.endsAt
  return {
    starts_at: new Date(startsAt).toISOString(),
    ends_at: new Date(endsAt).toISOString(),
    all_day: draft.allDay,
    recurrence: buildRecurrenceFromDraft(draft),
  }
}

/**
 * The PATCH body for an edited event, with its schedule and zone only if that changed (FDR-006).
 *
 * `null` is the only way to say "clear this": `JSON.stringify` drops `undefined`, which the server
 * reads as "leave unchanged".
 */
export function buildEventUpdateFromDraft(
  draft: CalendarEditorDraft,
  initial: CalendarEditorDraft,
  timezone: string,
): UpdateCalendarEventInput {
  const schedule = buildScheduleFromDraft(draft)
  const rescheduled = JSON.stringify(schedule) !== JSON.stringify(buildScheduleFromDraft(initial))
  return {
    title: draft.title.trim(),
    description: draft.description.trim() || null,
    location: draft.eventLocation.trim() || null,
    ...(rescheduled && { ...schedule, timezone }),
    participants: draft.participants,
    // Only when changed: a tag someone deleted while this was open would refuse the whole save.
    ...(draft.tagId !== initial.tagId && { tag_id: draft.tagId }),
  }
}

/**
 * What one date does differently from its series, as the PATCH body that replaces its last one.
 *
 * Only what differs is sent, so the date goes on following the series in everything else. Text
 * emptied for this date is sent as '', since null is how a field says "as the series has it".
 */
export function buildOccurrenceUpdate(
  draft: CalendarEditorDraft,
  occurrence: CalendarOccurrence,
  event: CalendarEvent,
  timezone: string,
): CalendarOccurrenceUpdate {
  const title = draft.title.trim()
  const description = draft.description.trim()
  const location = draft.eventLocation.trim()
  return {
    occurrence_start: occurrence.original_start,
    cancelled: false,
    title: title === event.title ? null : title,
    description: description === (event.description ?? '').trim() ? null : description,
    location: location === (event.location ?? '').trim() ? null : location,
    ...buildOccurrenceSchedule(draft, occurrence, event, timezone),
  }
}

/** A date's own times, or nothing when they are the series'. Untouched ones go back as stored. */
function buildOccurrenceSchedule(
  draft: CalendarEditorDraft,
  occurrence: CalendarOccurrence,
  event: CalendarEvent,
  timezone: string,
) {
  const { recurrence: _, ...schedule } = buildScheduleFromDraft(draft)
  const matches = (other: CalendarOccurrence) => {
    const { starts_at, ends_at, all_day } = buildScheduleFromDraft(createDraftFromOccurrence(other))
    return (
      starts_at === schedule.starts_at && ends_at === schedule.ends_at && all_day === draft.allDay
    )
  }
  if (matches(seriesSlot(occurrence, event))) return {}
  if (!matches(occurrence)) return { ...schedule, timezone }
  return {
    starts_at: occurrence.occurrence_start,
    ends_at: occurrence.occurrence_end,
    all_day: occurrence.all_day,
    timezone: occurrence.timezone,
  }
}

/** An occurrence as its series alone would place it. */
function seriesSlot(occurrence: CalendarOccurrence, event: CalendarEvent): CalendarOccurrence {
  const start = new Date(occurrence.original_start)
  const duration = new Date(event.ends_at).getTime() - new Date(event.starts_at).getTime()
  const startDate = event.start_date
    ? start.toLocaleDateString('sv-SE', { timeZone: event.timezone })
    : null
  return {
    ...occurrence,
    occurrence_start: occurrence.original_start,
    occurrence_end: new Date(start.getTime() + duration).toISOString(),
    all_day: event.all_day,
    start_date: startDate,
    end_date:
      startDate && event.start_date && event.end_date
        ? shiftDateValue(startDate, daysBetweenDateValues(event.start_date, event.end_date))
        : null,
  }
}
