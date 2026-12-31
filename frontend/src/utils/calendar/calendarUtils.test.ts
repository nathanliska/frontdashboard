import { describe, expect, it } from 'vitest'
import { makeForeignAllDay, makeOccurrence } from '../../test/fixtures'
import {
  calendarOccurrenceCellPrefix,
  calendarWindow,
  dateKey,
  describeOccurrenceWhen,
  formatCalendarOccurrenceCellLabel,
  formatCalendarOccurrenceCellTitle,
  formatOccurrenceSpan,
  isMultiDayOccurrence,
  monthGridDays,
  monthWeeksInView,
  occurrenceSortTime,
  occursOnDate,
  startOfWeek,
} from './calendarUtils'

describe('calendar utils', () => {
  it('writes out the days an occurrence covers and how long it runs', () => {
    // Spans the US clock change on March 8, where counting hours would lose a day.
    const allDay = makeForeignAllDay('2026-03-07', '2026-03-09')
    expect(describeOccurrenceWhen(allDay)).toEqual({
      days: 'Saturday, March 7 to Monday, March 9',
      time: 'All day · 3 days',
    })
    const overnight = makeOccurrence({
      occurrence_start: new Date(2026, 3, 15, 22).toISOString(),
      occurrence_end: new Date(2026, 3, 16, 6, 30).toISOString(),
    })
    expect(describeOccurrenceWhen(overnight)).toEqual({
      days: 'Wednesday, April 15 to Thursday, April 16',
      time: '10:00 PM - 6:30 AM · 8 hr 30 min',
    })
  })

  it('starts weeks on sunday', () => {
    // April 15 2026 is a Wednesday; previous Sunday is April 12
    const weekStart = startOfWeek(new Date(2026, 3, 15, 12))
    expect(dateKey(weekStart)).toBe('2026-04-12')
  })

  it('builds a six-week month grid and matching fetch window', () => {
    // April 2026: Apr 1 = Wednesday, grid starts Sun Mar 29
    const monthDate = new Date(2026, 3, 15, 12)

    const days = monthGridDays(monthDate)
    const window = calendarWindow(monthDate)

    expect(days).toHaveLength(42)
    expect(dateKey(days[0])).toBe('2026-03-29')
    expect(dateKey(days[41])).toBe('2026-05-09')
    expect(dateKey(new Date(window.start))).toBe('2026-03-29')
    expect(dateKey(new Date(window.end))).toBe('2026-05-10')
  })

  it('shows only weeks that include days from the requested month', () => {
    // April 2026: Apr 1 = Wed, grid Sun Mar 29 → 5 weeks (35 days)
    const fiveWeekMonth = monthWeeksInView(new Date(2026, 3, 15, 12))
    // May 2026: May 1 = Fri, grid Sun Apr 26 → 6 weeks (42 days, May 31 anchors week 6)
    const sixWeekMonth = monthWeeksInView(new Date(2026, 4, 15, 12))
    // Feb 2026: Feb 1 = Sun, grid starts Feb 1 → exactly 4 weeks (28 days)
    const fourWeekMonth = monthWeeksInView(new Date(2026, 1, 15, 12))

    expect(fiveWeekMonth).toHaveLength(35)
    expect(dateKey(fiveWeekMonth[0])).toBe('2026-03-29')
    expect(dateKey(fiveWeekMonth[34])).toBe('2026-05-02')

    expect(sixWeekMonth).toHaveLength(42)
    expect(dateKey(sixWeekMonth[0])).toBe('2026-04-26')
    expect(dateKey(sixWeekMonth[41])).toBe('2026-06-06')

    expect(fourWeekMonth).toHaveLength(28)
    expect(dateKey(fourWeekMonth[0])).toBe('2026-02-01')
    expect(dateKey(fourWeekMonth[27])).toBe('2026-02-28')
  })

  it('treats overlapping occurrences as visible on a day', () => {
    const overnightStart = new Date(2026, 3, 10, 23, 30)
    const overnightEnd = new Date(2026, 3, 11, 1, 0)
    const overnightOccurrence = {
      event_id: 'event-1',
      occurrence_start: overnightStart.toISOString(),
      occurrence_end: overnightEnd.toISOString(),
      original_start: overnightStart.toISOString(),
      title: 'Late shift',
      description: null,
      location: null,
      timezone: 'UTC',
      all_day: false,
      created_by: 'user-1',
      recurring: false,
      is_exception: false,
      participants: [],
    }

    expect(occursOnDate(overnightOccurrence, new Date(2026, 3, 10, 12))).toBe(true)
    expect(occursOnDate(overnightOccurrence, new Date(2026, 3, 11, 12))).toBe(true)
    expect(occursOnDate(overnightOccurrence, new Date(2026, 3, 12, 12))).toBe(false)
    expect(isMultiDayOccurrence(overnightOccurrence)).toBe(true)
  })

  it('keeps same-day occurrences as single-day items', () => {
    const sameDayStart = new Date(2026, 3, 10, 14, 0)
    const sameDayEnd = new Date(2026, 3, 10, 15, 0)
    const sameDayOccurrence = {
      event_id: 'event-2',
      occurrence_start: sameDayStart.toISOString(),
      occurrence_end: sameDayEnd.toISOString(),
      original_start: sameDayStart.toISOString(),
      title: 'Dentist',
      description: null,
      location: null,
      timezone: 'UTC',
      all_day: false,
      created_by: 'user-1',
      recurring: false,
      is_exception: false,
      participants: [],
    }

    expect(isMultiDayOccurrence(sameDayOccurrence)).toBe(false)
  })

  it('keeps a timed occurrence ending exactly at midnight single-day', () => {
    const start = new Date(2026, 3, 10, 20, 0)
    const end = new Date(2026, 3, 11, 0, 0)
    const eveningUntilMidnight = {
      event_id: 'event-5',
      occurrence_start: start.toISOString(),
      occurrence_end: end.toISOString(),
      original_start: start.toISOString(),
      title: 'Game night',
      description: null,
      location: null,
      timezone: 'UTC',
      all_day: false,
      created_by: 'user-1',
      recurring: false,
      is_exception: false,
      participants: [],
    }

    expect(isMultiDayOccurrence(eveningUntilMidnight)).toBe(false)
  })

  it('formats shared calendar cell labels for single-day events', () => {
    const start = new Date(2026, 3, 10, 14, 0)
    const end = new Date(2026, 3, 10, 15, 0)
    const occurrence = {
      event_id: 'event-3',
      occurrence_start: start.toISOString(),
      occurrence_end: end.toISOString(),
      original_start: start.toISOString(),
      title: 'Dentist',
      description: null,
      location: null,
      timezone: 'UTC',
      all_day: false,
      created_by: 'user-1',
      recurring: false,
      is_exception: false,
      participants: [],
    }

    expect(formatCalendarOccurrenceCellLabel(occurrence, new Date(2026, 3, 10, 12))).toBe(
      '2:00 PM Dentist',
    )
    expect(
      formatCalendarOccurrenceCellLabel(occurrence, new Date(2026, 3, 10, 12), 'compact'),
    ).toBe('2PM Dentist')
    expect(calendarOccurrenceCellPrefix(occurrence, new Date(2026, 3, 10, 12), 'compact')).toBe(
      '2PM',
    )
    expect(formatCalendarOccurrenceCellTitle(occurrence, new Date(2026, 3, 10, 12))).toBe(
      'Dentist: 2:00 PM - 3:00 PM',
    )
    const tag = { id: 'tag-1', name: 'Health', color: 'red' as const }
    expect(
      formatCalendarOccurrenceCellTitle(
        { ...occurrence, tag, recurring: true },
        new Date(2026, 3, 10, 12),
      ),
    ).toBe('Dentist: 2:00 PM - 3:00 PM · Health · repeats')
  })

  it('names the days an all-day event spans, ending on the last day it covers', () => {
    expect(formatOccurrenceSpan(makeForeignAllDay('2026-09-23', '2026-09-27'))).toBe(
      'Sep 23 - Sep 27',
    )
    expect(formatOccurrenceSpan(makeForeignAllDay('2026-09-23', '2026-09-23'))).toBe('All day')
  })

  it("places an all-day event on its own dates, not the viewer's", () => {
    const occurrence = makeForeignAllDay('2026-09-05', '2026-09-05')
    const placed = [4, 5, 6].filter((day) => occursOnDate(occurrence, new Date(2026, 8, day)))
    expect(placed).toEqual([5])
    expect(isMultiDayOccurrence(occurrence)).toBe(false)
  })

  it('sorts an all-day event ahead of the timed ones on its first day', () => {
    const breakfast = makeOccurrence({ occurrence_start: new Date(2026, 8, 5, 5).toISOString() })
    expect(occurrenceSortTime(makeForeignAllDay('2026-09-05', '2026-09-05'))).toBeLessThan(
      occurrenceSortTime(breakfast),
    )
  })

  it('keeps a timed span ending at midnight on the day it covers', () => {
    const occurrence = makeOccurrence({
      occurrence_start: new Date(2026, 8, 23, 22).toISOString(),
      occurrence_end: new Date(2026, 8, 24).toISOString(),
    })
    expect(formatOccurrenceSpan(occurrence)).toBe('10:00 PM - 12:00 AM')
  })

  it('drops "All day" from a compact label, where the title alone has to fit', () => {
    const occurrence = makeOccurrence({ all_day: true, title: 'Trip' })
    const day = new Date(2026, 3, 10, 12)
    expect(formatCalendarOccurrenceCellLabel(occurrence, day)).toBe('All day Trip')
    expect(formatCalendarOccurrenceCellLabel(occurrence, day, 'compact')).toBe('Trip')
  })

  it('formats shared calendar cell labels for multi-day events', () => {
    const start = new Date(2026, 3, 10, 23, 30)
    const end = new Date(2026, 3, 11, 1, 0)
    const occurrence = {
      event_id: 'event-4',
      occurrence_start: start.toISOString(),
      occurrence_end: end.toISOString(),
      original_start: start.toISOString(),
      title: 'Late shift',
      description: null,
      location: null,
      timezone: 'UTC',
      all_day: false,
      created_by: 'user-1',
      recurring: false,
      is_exception: false,
      participants: [],
    }

    expect(formatCalendarOccurrenceCellLabel(occurrence, new Date(2026, 3, 10, 12))).toBe(
      'Starts 11:30 PM Late shift',
    )
    expect(
      formatCalendarOccurrenceCellLabel(occurrence, new Date(2026, 3, 11, 12), 'compact'),
    ).toBe('End 1AM Late shift')
    expect(formatCalendarOccurrenceCellTitle(occurrence, new Date(2026, 3, 11, 12))).toBe(
      'Ends 1:00 AM Late shift (Apr 10, 11:30 PM - Apr 11, 1:00 AM)',
    )
  })

  it('labels a midnight-ending multi-day event as ending on its last covered day', () => {
    // Ends exactly at midnight Apr 12 (exclusive) — Apr 11 is the final day the grid shows it
    // on, so Apr 11 must say "Ends", not "Continues".
    const start = new Date(2026, 3, 10, 20, 0)
    const end = new Date(2026, 3, 12, 0, 0)
    const occurrence = {
      event_id: 'event-6',
      occurrence_start: start.toISOString(),
      occurrence_end: end.toISOString(),
      original_start: start.toISOString(),
      title: 'Retreat',
      description: null,
      location: null,
      timezone: 'UTC',
      all_day: false,
      created_by: 'user-1',
      recurring: false,
      is_exception: false,
      participants: [],
    }

    expect(
      formatCalendarOccurrenceCellLabel(occurrence, new Date(2026, 3, 11, 12), 'compact'),
    ).toBe('End 12AM Retreat')
    expect(formatCalendarOccurrenceCellLabel(occurrence, new Date(2026, 3, 10, 12))).toBe(
      'Starts 8:00 PM Retreat',
    )
  })
})
