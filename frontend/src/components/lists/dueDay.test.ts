import { expect, it } from 'vitest'
import { describeDueDay } from './dueDay'

it.each([
  ['2026-12-30', 'Dec 30', 'overdue'],
  ['2026-12-31', 'Today', 'today'],
  ['2027-01-01', 'Tomorrow', 'neutral'],
  ['2027-01-02', 'Jan 2', 'neutral'],
])('reads %s on New Year’s Eve as %s', (dueDate, label, tone) => {
  expect(describeDueDay(dueDate, false, '2026-12-31')).toEqual({ label, tone })
  expect(describeDueDay(dueDate, true, '2026-12-31')).toEqual({ label, tone: 'neutral' })
})
