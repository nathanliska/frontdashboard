import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from '../../api/calendar'
import { RecurrenceRule } from '../../api/generated/contract'
import { makeForeignAllDay, makeOccurrence } from '../../test/fixtures'
import {
  buildEventUpdateFromDraft,
  buildOccurrenceUpdate,
  type CalendarEditorDraft,
  createCalendarEditorDraftFromEvent,
  createDefaultCalendarEditorDraft,
  createDraftFromOccurrence,
  daysBetweenDateValues,
  draftsDiffer,
  exclusiveAllDayEnd,
  formatRecurrenceSummary,
  inclusiveAllDayEndDate,
  repeatChoiceFromDraft,
  repeatMenuOptions,
  repeatPresetRule,
  shiftDateValue,
  syncCreateDraftToSelectedDate,
} from './calendarEditorDraftUtils'

describe('calendar editor draft utils', () => {
  it('moves the draft to the selected date while preserving time and duration', () => {
    const synced = syncCreateDraftToSelectedDate({
      selectedDate: new Date(2026, 3, 20, 12),
      startsAt: '2026-04-13T11:00',
      endsAt: '2026-04-13T12:30',
      recurrenceMode: 'none',
      recurrenceWeekdays: [],
    })

    expect(synced.startsAt).toBe('2026-04-20T11:00')
    expect(synced.endsAt).toBe('2026-04-20T12:30')
    expect(synced.recurrenceWeekdays).toEqual([])
  })

  it('derives a repeat end date from a count-based rule', () => {
    const event = {
      id: 'e1',
      dashboard_id: 'd1',
      title: 'Standup',
      description: null,
      location: null,
      starts_at: '2026-04-13T09:00',
      ends_at: '2026-04-13T09:30',
      timezone: 'UTC',
      all_day: false,
      created_by: 'u1',
      updated_by: 'u1',
      created_at: '2026-04-01T00:00',
      updated_at: '2026-04-01T00:00',
      recurrence: { frequency: 'daily' as const, interval: 1, count: 3 },
      participants: [],
    } satisfies CalendarEvent

    const draft = createCalendarEditorDraftFromEvent(event)

    expect(draft.recurrenceEndsOn).toBe('2026-04-15')
  })

  it("opens an all-day event on its own dates, whatever the viewer's clock says", () => {
    // Jun 5 in Auckland, repeating until Jun 19 there: earlier dates for most viewers.
    const draft = createCalendarEditorDraftFromEvent({
      id: 'e1',
      dashboard_id: 'd1',
      title: 'Holiday',
      description: null,
      location: null,
      starts_at: '2026-06-04T12:00:00Z',
      ends_at: '2026-06-05T12:00:00Z',
      timezone: 'Pacific/Auckland',
      all_day: true,
      start_date: '2026-06-05',
      end_date: '2026-06-05',
      created_by: 'u1',
      updated_by: 'u1',
      created_at: '2026-04-01T00:00:00Z',
      updated_at: '2026-04-01T00:00:00Z',
      recurrence: { frequency: 'daily', interval: 7, until: '2026-06-19T11:59:59Z' },
      participants: [],
    })

    expect(draft).toMatchObject({
      startsAt: '2026-06-05T00:00',
      endsAt: '2026-06-06T00:00',
      recurrenceEndsOn: '2026-06-19',
    })
  })

  it('fills an omitted interval at the network boundary', () => {
    // Arithmetic against an absent interval yields an Invalid Date, which renders as an empty
    // field rather than a wrong one. The contract's default is what makes that unreachable.
    expect(RecurrenceRule.parse({ frequency: 'daily', count: 3 }).interval).toBe(1)
  })

  it('keeps weekly weekday selection in sync when it only followed the old start day', () => {
    const synced = syncCreateDraftToSelectedDate({
      selectedDate: new Date(2026, 3, 16, 12),
      startsAt: '2026-04-14T09:00',
      endsAt: '2026-04-14T10:00',
      recurrenceMode: 'weekly',
      recurrenceWeekdays: [1],
    })

    expect(synced.startsAt).toBe('2026-04-16T09:00')
    expect(synced.endsAt).toBe('2026-04-16T10:00')
    expect(synced.recurrenceWeekdays).toEqual([3])
  })
})

describe('buildEventUpdateFromDraft', () => {
  function draft(overrides: Partial<CalendarEditorDraft> = {}): CalendarEditorDraft {
    return {
      title: 'Dentist',
      description: 'Bring the referral',
      eventLocation: '12 High Street',
      startsAt: '2026-04-13T11:00',
      endsAt: '2026-04-13T12:30',
      allDay: false,
      recurrenceMode: 'none',
      recurrenceInterval: '1',
      recurrenceWeekdays: [],
      recurrenceEndsOn: '',
      participants: [],
      tagId: 'tag-1',
      ...overrides,
    }
  }

  it('sends the entered values', () => {
    const body = buildEventUpdateFromDraft(draft(), draft(), 'Europe/London')

    expect(body.description).toBe('Bring the referral')
    expect(body.location).toBe('12 High Street')
  })

  it('sends the tag only when it changed, and null to clear it', () => {
    expect(buildEventUpdateFromDraft(draft(), draft(), 'UTC')).not.toHaveProperty('tag_id')
    expect(buildEventUpdateFromDraft(draft({ tagId: null }), draft(), 'UTC').tag_id).toBeNull()
  })

  const weekly = draft({ recurrenceMode: 'weekly', recurrenceWeekdays: [0, 2] })

  it.each<[string, Partial<CalendarEditorDraft>]>([
    ['start', { startsAt: '2026-04-13T10:59' }],
    ['end', { endsAt: '2026-04-13T12:31' }],
    ['all-day', { allDay: true }],
    ['frequency', { recurrenceMode: 'none' }],
    ['interval', { recurrenceInterval: '2' }],
    ['weekdays', { recurrenceWeekdays: [0, 3] }],
    ['repeat end', { recurrenceEndsOn: '2026-05-01' }],
  ])('sends the whole schedule and the zone when the %s changes', (_, change) => {
    const body = buildEventUpdateFromDraft({ ...weekly, ...change }, weekly, 'Europe/London')

    expect(Object.keys(body)).toEqual(
      expect.arrayContaining(['starts_at', 'ends_at', 'all_day', 'recurrence', 'timezone']),
    )
    expect(body.timezone).toBe('Europe/London')
  })

  it('leaves the schedule out when an all-day start was moved and put back', () => {
    const original = draft({
      allDay: true,
      startsAt: '2026-04-13T05:00',
      endsAt: '2026-04-14T05:00',
    })
    // The date field rewrites the time to midnight.
    const body = buildEventUpdateFromDraft(
      { ...original, startsAt: '2026-04-13T00:00' },
      original,
      'Europe/London',
    )

    expect(body).not.toHaveProperty('timezone')
  })

  it('leaves the schedule out when only the order of the weekdays differs', () => {
    const body = buildEventUpdateFromDraft(
      { ...weekly, recurrenceWeekdays: [2, 0] },
      weekly,
      'Europe/London',
    )

    expect(body).not.toHaveProperty('timezone')
    expect(body).not.toHaveProperty('recurrence')
  })

  it('sends null for a cleared location and description, never undefined', () => {
    // `undefined` is dropped by JSON.stringify, so the key never reaches the server, which reads an
    // absent key as "leave unchanged" — making the old value impossible to remove.
    const body = buildEventUpdateFromDraft(
      draft({ eventLocation: '', description: '' }),
      draft(),
      'UTC',
    )

    expect(body.location).toBeNull()
    expect(body.description).toBeNull()
    // The property that actually matters: the keys survive serialisation.
    expect(JSON.parse(JSON.stringify(body))).toMatchObject({ location: null, description: null })
    expect(Object.keys(JSON.parse(JSON.stringify(body)))).toContain('location')
  })

  it('treats whitespace as cleared', () => {
    const body = buildEventUpdateFromDraft(draft({ eventLocation: '   ' }), draft(), 'UTC')

    expect(body.location).toBeNull()
  })
})

describe('formatRecurrenceSummary', () => {
  it('says the rule in words rather than echoing the controls', () => {
    expect(formatRecurrenceSummary('weekly', 1, [0, 3], '')).toBe('Every Monday and Thursday')
    expect(formatRecurrenceSummary('weekly', 2, [0, 3], '')).toBe('Every other Monday and Thursday')
    expect(formatRecurrenceSummary('weekly', 3, [0], '')).toBe('Every 3 weeks on Monday')
    expect(formatRecurrenceSummary('daily', 2, [], '')).toBe('Every other day')
    expect(formatRecurrenceSummary('monthly', 1, [], '2027-01-01')).toBe(
      'Every month until Jan 1, 2027',
    )
  })
})

describe('all-day end date conversion', () => {
  it('round-trips the exclusive end through the inclusive display value', () => {
    // Stored Aug 14–17(excl) = covers the 14th through the 16th.
    expect(inclusiveAllDayEndDate('2026-08-14T00:00', '2026-08-17T00:00')).toBe('2026-08-16')
    expect(exclusiveAllDayEnd('2026-08-16')).toBe('2026-08-17T00:00')
  })

  it('derives the covered day from a timed end, midnight-exclusive', () => {
    // A timed end mid-day covers its own day; one exactly at midnight does not.
    expect(inclusiveAllDayEndDate('2026-08-05T09:00', '2026-08-07T13:00')).toBe('2026-08-07')
    expect(inclusiveAllDayEndDate('2026-08-05T09:00', '2026-08-07T00:00')).toBe('2026-08-06')
  })

  it('clamps an inverted or unusable end to a one-day event', () => {
    expect(inclusiveAllDayEndDate('2026-08-14T00:00', '2026-08-10T00:00')).toBe('2026-08-14')
    expect(inclusiveAllDayEndDate('2026-08-14T00:00', 'not-a-date')).toBe('2026-08-14')
    // And never the reverse: a cleared start must not eat a valid end.
    expect(inclusiveAllDayEndDate('T00:00', '2026-08-17T00:00')).toBe('2026-08-16')
  })

  it('does whole-day math across month ends', () => {
    expect(shiftDateValue('2026-08-31', 1)).toBe('2026-09-01')
    expect(shiftDateValue('2026-03-01', -1)).toBe('2026-02-28')
    expect(daysBetweenDateValues('2026-08-30', '2026-09-02')).toBe(3)
  })
})

it('calls Monday to Friday "every weekday", but not at a longer interval', () => {
  const workweek = [0, 1, 2, 3, 4]
  expect(formatRecurrenceSummary('weekly', 1, workweek, '')).toBe('Every weekday')
  expect(formatRecurrenceSummary('weekly', 2, workweek, '')).toMatch(/^Every other Monday, /)
})

describe('the repeat menu', () => {
  const labels = (date: string) => repeatMenuOptions(date).map((option) => option.label)

  it('is worded for the date picked, and in general terms without one', () => {
    expect(labels('2026-12-31')).toEqual([
      "Doesn't repeat",
      'Every day',
      'Every weekday, Monday to Friday',
      'Every Thursday',
      'Every other Thursday',
      'Every month on the 31st',
      'Every year on December 31',
      'Custom',
    ])
    expect(labels('').slice(3, 7)).toEqual([
      'Every week',
      'Every other week',
      'Every month',
      'Every year',
    ])
  })

  it.each([
    [2, '2nd'],
    [3, '3rd'],
    [11, '11th'],
    [12, '12th'],
    [22, '22nd'],
  ])('writes day %i as %s', (day, written) => {
    const date = `2026-12-${String(day).padStart(2, '0')}`
    expect(labels(date)).toContain(`Every month on the ${written}`)
  })

  it('opens every ready-made rule on its own entry, and any other on Custom', () => {
    const date = '2026-12-31'
    const open = (rule: Partial<CalendarEditorDraft>) =>
      repeatChoiceFromDraft({
        ...createDefaultCalendarEditorDraft(),
        startsAt: `${date}T09:00`,
        ...rule,
      })

    for (const { value } of repeatMenuOptions(date)) {
      if (value !== 'custom') expect(open(repeatPresetRule(value, date))).toBe(value)
    }
    expect(open({ recurrenceMode: 'monthly', recurrenceInterval: '2' })).toBe('custom')
    expect(open({ recurrenceMode: 'weekly', recurrenceWeekdays: [0, 3] })).toBe('custom')
  })
})

describe('draftsDiffer', () => {
  const base = {
    ...createDefaultCalendarEditorDraft(new Date(2026, 3, 13)),
    title: 'Dentist',
    participants: ['kim', 'lee'],
  }

  it.each<[string, Partial<CalendarEditorDraft>]>([
    ['stray spaces', { title: 'Dentist ' }],
    ['people picked in another order', { participants: ['lee', 'kim'] }],
    ['repeat fields left over from a repeat turned off', { recurrenceEndsOn: '2026-05-01' }],
  ])('ignores %s', (_, change) => {
    expect(draftsDiffer({ ...base, ...change }, base)).toBe(false)
  })

  it.each<[string, Partial<CalendarEditorDraft>]>([
    ['a title', { title: 'Doctor' }],
    ['a time', { startsAt: '2026-04-13T08:00' }],
    ['all day', { allDay: true }],
    ['a repeat', { recurrenceMode: 'daily' }],
    ['a person', { participants: ['kim'] }],
    ['a tag', { tagId: 'tag-1' }],
  ])('notices %s', (_, change) => {
    expect(draftsDiffer({ ...base, ...change }, base)).toBe(true)
  })
})

describe('buildOccurrenceUpdate', () => {
  const at = (day: number, hour: number) => new Date(2026, 3, day, hour).toISOString()
  const series = {
    title: 'Lesson',
    description: 'Blue book',
    location: 'Room 2',
    starts_at: at(1, 16),
    ends_at: at(1, 17),
    timezone: 'Europe/Paris',
    all_day: false,
  } as CalendarEvent
  const plain = makeOccurrence({
    title: 'Lesson',
    description: 'Blue book',
    location: 'Room 2',
    original_start: at(8, 16),
    occurrence_start: at(8, 16),
    occurrence_end: at(8, 17),
    timezone: 'Europe/Paris',
  })
  const moved = { ...plain, occurrence_start: at(9, 10), occurrence_end: at(9, 11) }
  const asSeries = {
    occurrence_start: plain.original_start,
    cancelled: false,
    title: null,
    description: null,
    location: null,
  }

  it.each([
    ['nothing for a date left alone', plain, {}, {}],
    ['only the title that changed', plain, { title: 'Recital' }, { title: 'Recital' }],
    ['notes emptied for this date', plain, { description: '' }, { description: '' }],
    [
      'new times in the editor timezone',
      plain,
      { startsAt: '2026-04-08T18:00', endsAt: '2026-04-08T19:00' },
      { starts_at: at(8, 18), ends_at: at(8, 19), all_day: false, timezone: 'UTC' },
    ],
    [
      'earlier times as they were stored',
      moved,
      { title: 'Recital' },
      {
        title: 'Recital',
        starts_at: at(9, 10),
        ends_at: at(9, 11),
        all_day: false,
        timezone: 'Europe/Paris',
      },
    ],
    [
      'nothing once moved back to its own slot',
      moved,
      { startsAt: '2026-04-08T16:00', endsAt: '2026-04-08T17:00' },
      {},
    ],
  ])('sends %s', (_, occurrence, change, expected) => {
    const draft = { ...createDraftFromOccurrence(occurrence), ...change }
    expect(buildOccurrenceUpdate(draft, occurrence, series, 'UTC')).toEqual({
      ...asSeries,
      ...expected,
    })
  })

  it('compares all-day dates as dates, whatever zone and clock change they cross', () => {
    // Two days, over the March 2026 clock change in its own zone: 47 hours, not the usual 48.
    const event = {
      ...series,
      all_day: true,
      timezone: 'America/New_York',
      starts_at: '2026-02-28T05:00:00Z',
      ends_at: '2026-03-02T05:00:00Z',
      start_date: '2026-02-28',
      end_date: '2026-03-01',
    }
    const weekend = makeForeignAllDay('2026-03-07', '2026-03-08', {
      original_start: '2026-03-07T05:00:00Z',
      title: 'Lesson',
      description: 'Blue book',
      location: 'Room 2',
    })
    const draft = createDraftFromOccurrence(weekend)

    expect(buildOccurrenceUpdate(draft, weekend, event, 'UTC')).not.toHaveProperty('starts_at')
    const longer = { ...draft, endsAt: '2026-03-10T00:00' }
    expect(buildOccurrenceUpdate(longer, weekend, event, 'UTC')).toMatchObject({
      all_day: true,
      starts_at: new Date(2026, 2, 7).toISOString(),
      ends_at: new Date(2026, 2, 10).toISOString(),
    })
  })
})
