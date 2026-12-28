// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CalendarEditorDraft } from '../../utils/calendar/calendarEditorDraftUtils'
import { CalendarEditor } from './CalendarEditor'

function makeDraft(overrides: Partial<CalendarEditorDraft> = {}): CalendarEditorDraft {
  return {
    title: 'Dentist appointment',
    description: '',
    eventLocation: '',
    startsAt: '2026-08-05T09:00',
    endsAt: '2026-08-05T10:30',
    allDay: false,
    recurrenceMode: 'none',
    recurrenceInterval: '1',
    recurrenceWeekdays: [],
    recurrenceEndsOn: '',
    participants: [],
    ...overrides,
  }
}

function renderEditor(draft: CalendarEditorDraft = makeDraft(), mode: 'create' | 'edit' = 'edit') {
  const onSubmit = vi.fn().mockResolvedValue(undefined)
  render(
    <CalendarEditor
      mode={mode}
      initialDraft={draft}
      onClose={vi.fn()}
      onSubmit={onSubmit}
      selectedDate={null}
    />,
  )
  return {
    onSubmit,
    endTime: () => (screen.getByLabelText('End time') as HTMLInputElement).value,
    duration: () => (screen.getByLabelText('Duration value') as HTMLInputElement).value,
    unit: () => screen.getByLabelText('Duration unit') as HTMLSelectElement,
    field: () => screen.getByLabelText('Duration value') as HTMLInputElement,
  }
}

describe('opening the editor', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  const touchScreen = (coarse: boolean) =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: coarse && query === '(pointer: coarse)',
    }))

  it('puts the caret in the title rather than on Cancel', () => {
    renderEditor()

    expect(document.activeElement).toBe(screen.getByLabelText('Event title'))
  })

  it.each([
    ['edit', true, false],
    ['edit', false, true],
    ['create', true, true],
  ] as const)('%s on a touch screen (%s) focuses the title: %s', (mode, coarse, focused) => {
    touchScreen(coarse)
    renderEditor(makeDraft(), mode)

    expect(document.activeElement === screen.getByLabelText('Event title')).toBe(focused)
  })
})

describe('schedule error', () => {
  it('ties the error to the end field and announces it', () => {
    const { endTime } = renderEditor()
    fireEvent.change(screen.getByLabelText('End time'), { target: { value: '2026-08-05T08:00' } })

    expect(endTime()).toBe('2026-08-05T08:00')
    expect(screen.getByLabelText('End time')).toHaveAccessibleDescription(
      'End time must be after the start time.',
    )
    expect(screen.getByRole('alert')).toHaveTextContent('End time must be after the start time.')
  })
})

describe('repeat end date', () => {
  it('refuses an end date before the event, on the field, instead of letting the save fail', () => {
    const { onSubmit } = renderEditor(
      makeDraft({ recurrenceMode: 'daily', recurrenceEndsOn: '2026-08-01' }),
    )
    const field = screen.getByLabelText('Recurrence end date')

    expect(field).toHaveAttribute('min', '2026-08-05')
    expect(field).toHaveAccessibleDescription('Repeat end date must be on or after the start date.')
    fireEvent.submit(field.closest('form') as HTMLFormElement)
    expect(onSubmit).not.toHaveBeenCalled()

    fireEvent.change(field, { target: { value: '2026-08-05' } })
    expect(field).not.toHaveAttribute('aria-invalid')
  })
})

// Every assertion here is on the end time rather than on the duration reading correctly: the
// duration is derived from it either way, so a display-only assertion passes against the bug.
describe('duration unit', () => {
  it('changes how the duration reads without changing the event', () => {
    const editor = renderEditor()
    expect(editor.duration()).toBe('90')

    fireEvent.change(editor.unit(), { target: { value: 'hours' } })

    expect(editor.endTime()).toBe('2026-08-05T10:30')
    expect(editor.duration()).toBe('1.5')
  })

  it('leaves the event alone through a round trip back to the original unit', () => {
    const editor = renderEditor()

    fireEvent.change(editor.unit(), { target: { value: 'days' } })
    fireEvent.change(editor.unit(), { target: { value: 'minutes' } })

    expect(editor.endTime()).toBe('2026-08-05T10:30')
    expect(editor.duration()).toBe('90')
  })

  it('submits the unedited end time after a unit change', async () => {
    const editor = renderEditor()

    fireEvent.change(editor.unit(), { target: { value: 'hours' } })
    fireEvent.submit(screen.getByLabelText('Event title').closest('form') as HTMLFormElement)

    expect(editor.onSubmit).toHaveBeenCalledTimes(1)
    expect(editor.onSubmit.mock.calls[0][0]).toMatchObject({ endsAt: '2026-08-05T10:30' })
  })
})

describe('duration value', () => {
  // Typed one key at a time, because the field is controlled: what the previous keystroke left in
  // the DOM is what the next one appends to.
  function type(field: () => HTMLInputElement, text: string) {
    for (const character of text) {
      fireEvent.change(field(), { target: { value: field().value + character } })
    }
  }

  it('keeps a decimal point long enough to finish typing through it', () => {
    const editor = renderEditor()
    fireEvent.change(editor.unit(), { target: { value: 'hours' } })

    fireEvent.change(editor.field(), { target: { value: '' } })
    type(editor.field, '1.5')

    expect(editor.duration()).toBe('1.5')
    expect(editor.endTime()).toBe('2026-08-05T10:30')
  })

  it('goes empty while the field is being cleared instead of snapping back', () => {
    const editor = renderEditor()

    fireEvent.change(editor.field(), { target: { value: '' } })

    expect(editor.duration()).toBe('')
    expect(editor.endTime()).toBe('2026-08-05T10:30')
  })

  it('restores what the event actually is when an unfinished value is left behind', () => {
    const editor = renderEditor()

    fireEvent.change(editor.field(), { target: { value: '' } })
    fireEvent.blur(editor.field())

    expect(editor.duration()).toBe('90')
    expect(editor.endTime()).toBe('2026-08-05T10:30')
  })

  it('applies a whole value as it is typed', () => {
    const editor = renderEditor()

    fireEvent.change(editor.field(), { target: { value: '45' } })

    expect(editor.endTime()).toBe('2026-08-05T09:45')
  })

  it('does not carry a half-typed value back across the all-day toggle', () => {
    const editor = renderEditor()
    fireEvent.change(editor.field(), { target: { value: 'nonsense' } })

    // Going all-day unmounts the control, so the blur that would normally tidy up never happens.
    fireEvent.click(screen.getByRole('checkbox', { name: 'All day' }))
    expect(screen.queryByLabelText('Duration value')).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: 'All day' }))

    expect(editor.duration()).toBe('90')
  })
})

describe('duration stepper', () => {
  it('steps from the event rather than from the rounded value on screen', () => {
    const editor = renderEditor()
    fireEvent.change(editor.unit(), { target: { value: 'days' } })
    expect(editor.duration()).toBe('0.06')

    fireEvent.click(screen.getByLabelText('Increase duration'))

    // 90 minutes plus a quarter day, not 0.06 days plus one.
    expect(editor.endTime()).toBe('2026-08-05T16:30')
  })

  it('discards a half-typed value rather than stepping from it', () => {
    const editor = renderEditor()

    fireEvent.change(editor.field(), { target: { value: '' } })
    fireEvent.click(screen.getByLabelText('Increase duration'))

    expect(editor.endTime()).toBe('2026-08-05T10:45')
  })
})

describe('all-day spans', () => {
  it('shows the inclusive end date and round-trips an untouched multi-day event', async () => {
    const editor = renderEditor(
      makeDraft({ startsAt: '2026-08-14T00:00', endsAt: '2026-08-17T00:00', allDay: true }),
    )

    // Stored end is exclusive; the person is shown the last covered day.
    expect((screen.getByLabelText('End date') as HTMLInputElement).value).toBe('2026-08-16')

    fireEvent.submit(screen.getByLabelText('Event title').closest('form') as HTMLFormElement)
    await vi.waitFor(() => expect(editor.onSubmit).toHaveBeenCalledTimes(1))
    expect(editor.onSubmit.mock.calls[0][0]).toMatchObject({
      endsAt: '2026-08-17T00:00',
      allDay: true,
    })
  })

  it('keeps the covered span when a timed event is toggled to all-day', async () => {
    const editor = renderEditor(
      makeDraft({ startsAt: '2026-08-05T09:00', endsAt: '2026-08-07T13:00' }),
    )

    fireEvent.click(screen.getByLabelText('All day'))
    expect((screen.getByLabelText('End date') as HTMLInputElement).value).toBe('2026-08-07')

    fireEvent.submit(screen.getByLabelText('Event title').closest('form') as HTMLFormElement)
    await vi.waitFor(() => expect(editor.onSubmit).toHaveBeenCalledTimes(1))
    expect(editor.onSubmit.mock.calls[0][0]).toMatchObject({
      endsAt: '2026-08-08T00:00',
      allDay: true,
    })
  })

  it('extends the event when the end date is pushed out', async () => {
    const editor = renderEditor(
      makeDraft({ startsAt: '2026-08-14T00:00', endsAt: '2026-08-15T00:00', allDay: true }),
    )

    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-08-16' } })

    fireEvent.submit(screen.getByLabelText('Event title').closest('form') as HTMLFormElement)
    await vi.waitFor(() => expect(editor.onSubmit).toHaveBeenCalledTimes(1))
    expect(editor.onSubmit.mock.calls[0][0]).toMatchObject({ endsAt: '2026-08-17T00:00' })
  })

  it('moving the start date carries the covered span, like duration for timed events', () => {
    renderEditor(
      makeDraft({ startsAt: '2026-08-14T00:00', endsAt: '2026-08-17T00:00', allDay: true }),
    )

    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-08-20' } })

    expect((screen.getByLabelText('End date') as HTMLInputElement).value).toBe('2026-08-22')
  })

  it('a cleared start date carries nothing into the end date', () => {
    renderEditor(
      makeDraft({ startsAt: '2026-08-14T00:00', endsAt: '2026-08-17T00:00', allDay: true }),
    )

    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '' } })

    expect((screen.getByLabelText('End date') as HTMLInputElement).value).toBe('2026-08-16')
  })
})
