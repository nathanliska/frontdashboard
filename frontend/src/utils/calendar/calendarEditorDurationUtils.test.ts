import { describe, expect, it } from 'vitest'
import { formatDuration, getDurationMinutes } from './calendarEditorDurationUtils'

describe('formatDuration', () => {
  it('names only the units the duration has', () => {
    expect(formatDuration(45)).toBe('45 min')
    expect(formatDuration(90)).toBe('1 hr 30 min')
    expect(formatDuration(60 * 24)).toBe('1 day')
    expect(formatDuration(60 * 24 * 2 + 60)).toBe('2 days 1 hr')
  })
})

describe('getDurationMinutes', () => {
  it('is null when the end is not after the start', () => {
    expect(getDurationMinutes('2026-08-05T09:00', '2026-08-05T09:00')).toBeNull()
    expect(getDurationMinutes('2026-08-05T09:00', '2026-08-05T08:00')).toBeNull()
    expect(getDurationMinutes('nonsense', '2026-08-05T10:00')).toBeNull()
  })
})
