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
    tagId: null,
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
    submitted: async () => {
      fireEvent.submit(screen.getByLabelText('Event title').closest('form') as HTMLFormElement)
      await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
      return onSubmit.mock.calls[0][0] as CalendarEditorDraft
    },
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

  it('puts the caret in the title rather than on the close button', () => {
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

it('does not call a new event edited because it opened on the picked day', () => {
  const onUnsavedChange = vi.fn()
  render(
    <CalendarEditor
      mode="create"
      initialDraft={makeDraft({ title: '' })}
      selectedDate={new Date(2026, 7, 7)}
      onClose={vi.fn()}
      onUnsavedChange={onUnsavedChange}
      onSubmit={vi.fn()}
    />,
  )
  expect(screen.getByLabelText('Start date')).toHaveValue('2026-08-07')
  expect(onUnsavedChange).toHaveBeenLastCalledWith(false)

  fireEvent.change(screen.getByLabelText('End time'), { target: { value: '11:00' } })
  expect(onUnsavedChange).toHaveBeenLastCalledWith(true)
})

it.each<[string, Partial<CalendarEditorDraft>]>([
  ['a ready-made repeat', { recurrenceMode: 'weekly', recurrenceWeekdays: [2] }],
  ['a custom repeat', { recurrenceMode: 'weekly', recurrenceWeekdays: [0, 3] }],
  ['all day', { startsAt: '2026-08-14T00:00', endsAt: '2026-08-17T00:00', allDay: true }],
])('does not call an existing event edited as it opens: %s', (_, event) => {
  const onUnsavedChange = vi.fn()
  render(
    <CalendarEditor
      mode="edit"
      initialDraft={makeDraft({ ...event, participants: ['kim'], tagId: 'tag-1' })}
      onClose={vi.fn()}
      onUnsavedChange={onUnsavedChange}
      onSubmit={vi.fn()}
    />,
  )
  expect(onUnsavedChange).toHaveBeenCalledWith(false)
  expect(onUnsavedChange).not.toHaveBeenCalledWith(true)
})

describe('schedule error', () => {
  it('ties the error to the end field and announces it', () => {
    const { endTime } = renderEditor()
    fireEvent.change(screen.getByLabelText('End time'), { target: { value: '08:00' } })

    expect(endTime()).toBe('08:00')
    expect(screen.getByLabelText('End time')).toHaveAccessibleDescription(
      'End time must be after the start time.',
    )
    expect(screen.getByRole('alert')).toHaveTextContent('End time must be after the start time.')
  })
})

describe('date and times', () => {
  it('carries the duration when the start moves, and changes it when the end does', async () => {
    const editor = renderEditor()
    expect(screen.getByText('1 hr 30 min')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '13:00' } })
    expect(editor.endTime()).toBe('14:30')
    fireEvent.change(screen.getByLabelText('End time'), { target: { value: '15:00' } })

    expect(await editor.submitted()).toMatchObject({
      startsAt: '2026-08-05T13:00',
      endsAt: '2026-08-05T15:00',
    })
  })

  it('shows the end date of an event that ends on another day, and keeps it', async () => {
    const editor = renderEditor(makeDraft({ endsAt: '2026-08-06T01:00' }))

    expect(screen.getByLabelText('End date')).toHaveValue('2026-08-06')
    expect(screen.queryByRole('button', { name: '+ End date' })).toBeNull()
    expect(await editor.submitted()).toMatchObject({ endsAt: '2026-08-06T01:00' })

    // Edited back to the start day, the field stays rather than vanishing from under the caret.
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-08-05' } })
    expect(screen.getByLabelText('End date')).toBeInTheDocument()
  })

  it('adds an end date on request, so a timed event can run past midnight', async () => {
    const editor = renderEditor()
    expect(screen.queryByLabelText('End date')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '+ End date' }))
    // The link unmounts as it is used, so focus moves to the field rather than to the page.
    expect(document.activeElement).toBe(screen.getByLabelText('End date'))
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-08-06' } })
    fireEvent.change(screen.getByLabelText('End time'), { target: { value: '01:00' } })

    expect(await editor.submitted()).toMatchObject({ endsAt: '2026-08-06T01:00' })
  })

  it('keeps the start time focused when moving it splits the times into Start and End rows', () => {
    renderEditor(makeDraft({ startsAt: '2026-08-05T22:00', endsAt: '2026-08-05T23:30' }))
    screen.getByLabelText('Start time').focus()

    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '23:00' } })

    expect(screen.getByLabelText('End date')).toHaveValue('2026-08-06')
    expect(document.activeElement).toBe(screen.getByLabelText('Start time'))
  })

  it('keeps All day focused as toggling it moves the switch between layouts', () => {
    renderEditor(makeDraft({ endsAt: '2026-08-06T01:00' }))
    screen.getByLabelText('All day').focus()

    fireEvent.click(screen.getByLabelText('All day'))

    expect(document.activeElement).toBe(screen.getByLabelText('All day'))
  })
})

describe('typing the start by keyboard', () => {
  // What a browser reports for each key: blank while a part is unfinished, then the year growing.
  const TYPED_DATE = ['', '2026-09-01', '2026-09-15', '0002-09-15', '0020-09-15', '0202-09-15']
  const type = (label: string, values: string[]) => {
    for (const value of values)
      fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }

  it.each([
    ['a timed event', '2026-08-05T09:00', '2026-08-05T10:30', false, '2026-09-15T10:30'],
    ['an event past midnight', '2026-08-05T09:00', '2026-08-06T01:00', false, '2026-09-16T01:00'],
    ['a three-day event', '2026-08-05T00:00', '2026-08-08T00:00', true, '2026-09-18T00:00'],
  ])('keeps the length of %s', async (_, startsAt, endsAt, allDay, expected) => {
    const editor = renderEditor(makeDraft({ startsAt, endsAt, allDay }))

    type('Start date', [...TYPED_DATE, '2026-09-15'])

    expect(await editor.submitted()).toMatchObject({ endsAt: expected })
  })

  it('keeps the length when a start time is typed', () => {
    const editor = renderEditor()

    type('Start time', ['', '14:00'])

    expect(editor.endTime()).toBe('15:30')
  })

  it('leaves the end and the layout alone until the date is whole', () => {
    renderEditor()

    for (const value of TYPED_DATE.filter((typed) => !typed.startsWith('2026'))) {
      type('Start date', [value])
      expect(screen.queryByLabelText('End date')).toBeNull()
      expect(screen.getByText('1 hr 30 min')).toBeInTheDocument()
    }
  })

  it('keeps an end picked while the start was blank', () => {
    const editor = renderEditor()

    type('Start time', [''])
    type('End time', ['16:00'])
    type('Start time', ['14:00'])

    expect(editor.endTime()).toBe('16:00')
  })

  it('takes a typed all-day end, whatever it reads as on the way', async () => {
    const editor = renderEditor(
      makeDraft({ startsAt: '2026-12-20T00:00', endsAt: '2026-12-21T00:00', allDay: true }),
    )

    // Month first, so the same year's January comes before the start.
    for (const value of ['', '2026-01-20', '2026-01-05', '0002-01-05', '0202-01-05']) {
      type('End date', [value])
      expect(screen.getByLabelText('End date')).toHaveValue(value)
      expect(screen.getByLabelText('End date')).toBeInvalid()
    }
    type('End date', ['2027-01-05'])

    expect(screen.getByLabelText('End date')).toBeValid()
    expect(await editor.submitted()).toMatchObject({ endsAt: '2027-01-06T00:00' })
  })

  it.each([
    ['the start moves', () => type('Start date', ['2026-08-01'])],
    [
      'All day is switched off and on',
      () => {
        fireEvent.click(screen.getByLabelText('All day'))
        fireEvent.click(screen.getByLabelText('All day'))
      },
    ],
  ])('shows the end that would be saved once %s', async (_, act) => {
    const editor = renderEditor(
      makeDraft({ startsAt: '2026-08-05T00:00', endsAt: '2026-08-06T00:00', allDay: true }),
    )
    type('End date', ['2026-08-03'])

    act()

    const shown = (screen.getByLabelText('End date') as HTMLInputElement).value
    const { startsAt, endsAt } = await editor.submitted()
    expect(shown).toBe(startsAt.slice(0, 10))
    expect(endsAt).toBe(`${startsAt.slice(0, 8)}0${Number(startsAt.slice(8, 10)) + 1}T00:00`)
  })

  it('keeps focus in the end time while the start is blank', () => {
    renderEditor()
    type('Start time', [''])
    const endTime = screen.getByLabelText('End time')
    endTime.focus()

    type('End time', ['16:00'])

    expect(document.activeElement).toBe(screen.getByLabelText('End time'))
  })

  it.each([false, true])('refuses a year of five digits (all day: %s)', (allDay) => {
    renderEditor(makeDraft({ endsAt: '2026-08-06T10:00', allDay }))

    for (const field of ['Start date', 'End date']) {
      type(field, ['20271-01-05'])
      expect(screen.getByLabelText(field)).toBeInvalid()
    }
  })

  it('refuses a year left half typed', () => {
    renderEditor()

    type('Start date', ['0999-09-15'])
    expect(screen.getByLabelText('Start date')).toBeInvalid()
    type('Start date', ['1000-09-15'])
    expect(screen.getByLabelText('Start date')).toBeValid()
  })
})

describe('repeat', () => {
  const pick = (value: string) =>
    fireEvent.change(screen.getByLabelText('Repeat'), { target: { value } })
  const picked = () =>
    (screen.getByLabelText('Repeat') as HTMLSelectElement).selectedOptions[0].textContent

  it('moves a ready-made weekly repeat to the weekday of a new date, as its wording does', async () => {
    const editor = renderEditor()
    pick('biweekly')
    // 5 August 2026 is a Wednesday.
    expect(picked()).toBe('Every other Wednesday')
    expect(screen.queryByLabelText('Repeat interval')).toBeNull()

    // Cleared on the way to being retyped, which must not leave the old weekday behind.
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-08-04' } })

    expect(picked()).toBe('Every other Tuesday')
    expect(await editor.submitted()).toMatchObject({
      recurrenceMode: 'weekly',
      recurrenceInterval: '2',
      recurrenceWeekdays: [1],
    })
  })

  it('opens Custom on the rule it was chosen over, and leaves its weekdays alone', async () => {
    const editor = renderEditor()
    pick('weekdays')
    pick('custom')
    expect(screen.getByRole('button', { name: 'Mon' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Sat' })).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(screen.getByRole('button', { name: 'Fri' }))
    fireEvent.change(screen.getByLabelText('Repeat interval'), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-08-08' } })

    expect(
      screen.getByText('Every 3 weeks on Monday, Tuesday, Wednesday, and Thursday'),
    ).toBeInTheDocument()
    expect(await editor.submitted()).toMatchObject({
      recurrenceInterval: '3',
      recurrenceWeekdays: [0, 1, 2, 3],
    })
  })

  it('starts Custom weekly on the event weekday, even while the start time is cleared', () => {
    renderEditor()
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '' } })
    pick('custom')

    expect(screen.getByLabelText('Repeat unit')).toHaveValue('weekly')
    expect(screen.getByRole('button', { name: 'Wed' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('opens an event on Custom when no ready-made repeat is exactly its rule', () => {
    renderEditor(makeDraft({ recurrenceMode: 'weekly', recurrenceWeekdays: [0] }))

    expect(picked()).toBe('Custom')
    expect(screen.getByRole('button', { name: 'Mon' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('lets the interval be cleared to retype, and holds it to the API ceiling', () => {
    renderEditor(makeDraft({ recurrenceMode: 'daily', recurrenceInterval: '3' }))
    const interval = screen.getByLabelText('Repeat interval')

    fireEvent.change(interval, { target: { value: '' } })
    expect(interval).toHaveValue(null)
    fireEvent.change(interval, { target: { value: '367' } })
    expect(interval).toHaveValue(366)
  })

  it('drops the end date when the repeat is set to never end', async () => {
    const editor = renderEditor(
      makeDraft({ recurrenceMode: 'daily', recurrenceEndsOn: '2026-09-01' }),
    )

    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: 'never' } })

    expect(screen.queryByLabelText('Recurrence end date')).toBeNull()
    expect(await editor.submitted()).toMatchObject({ recurrenceEndsOn: '' })
  })
})

describe('location and notes', () => {
  it('opens a field the event already fills, and focuses one revealed on request', () => {
    renderEditor(makeDraft({ eventLocation: 'Kitchen' }))
    expect(screen.getByLabelText('Location')).toHaveValue('Kitchen')
    expect(screen.queryByLabelText('Notes')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '+ Notes' }))

    expect(document.activeElement).toBe(screen.getByLabelText('Notes'))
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
