// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { handleCalendarResourceEvent, resetCalendarData } from '../resources/calendarData'
import { useDashboardStore } from '../stores/dashboard'
import { useToastStore } from '../stores/toast'
import { makeOccurrence } from '../test/fixtures'
import { CalendarPage } from './CalendarPage'

const api = vi.hoisted(() => ({
  apiListOccurrences: vi.fn(),
  apiGetEvent: vi.fn(),
  apiUpdateEvent: vi.fn(),
  apiUpdateOccurrence: vi.fn(),
  apiDeleteEvent: vi.fn(),
}))
vi.mock('../api/calendar', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/calendar')>()),
  ...api,
}))

const at = (day: number, hour: number) => new Date(2026, 3, day, hour).toISOString()
// The 15th, already moved an hour later than its series has it.
const lesson = makeOccurrence({
  title: 'Piano lesson',
  original_start: at(15, 16),
  occurrence_start: at(15, 17),
  occurrence_end: at(15, 18),
  timezone: 'UTC',
  recurring: true,
  is_exception: true,
})
const series = {
  id: lesson.event_id,
  dashboard_id: 'home',
  title: 'Piano lesson',
  description: null,
  location: null,
  starts_at: at(1, 16),
  ends_at: at(1, 17),
  timezone: 'UTC',
  all_day: false,
  recurrence: { frequency: 'weekly', interval: 1, by_weekday: [2] },
  participants: [],
}
const ownTimes = {
  starts_at: at(15, 17),
  ends_at: at(15, 18),
  all_day: false,
  timezone: 'UTC',
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const ask = async (action: 'Edit' | 'Delete') => {
  fireEvent.click(await screen.findByRole('button', { name: 'Piano lesson' }))
  press(action)
}

beforeEach(async () => {
  resetCalendarData()
  useToastStore.setState({ toasts: [] })
  for (const call of Object.values(api)) call.mockReset().mockResolvedValue(undefined)
  api.apiListOccurrences.mockResolvedValue([lesson])
  api.apiGetEvent.mockResolvedValue(series)
  api.apiUpdateEvent.mockResolvedValue(series)
  useDashboardStore.setState({
    summaries: [{ id: 'home', name: 'Home', can_edit: true }],
    summariesLoading: false,
    loadSummaries: () => Promise.resolve(),
  } as never)
  render(
    <MemoryRouter initialEntries={['/calendar?dashboard_id=home&date=2026-04-15']}>
      <CalendarPage />
      <ConfirmDialog />
    </MemoryRouter>,
  )
})

it('edits one date alone, keeping what was already changed on it', async () => {
  await ask('Edit')
  press(/^Only April 15/)
  expect(await screen.findByText('Edit April 15 only')).toBeInTheDocument()
  for (const shared of ['Repeat', 'Tag']) expect(screen.queryByText(shared)).toBeNull()
  expect(screen.getByLabelText('Start time')).toHaveValue('17:00')

  type('Event title', 'Recital')
  press('Save this date')

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(api.apiUpdateOccurrence).toHaveBeenCalledExactlyOnceWith(lesson.event_id, {
    occurrence_start: lesson.original_start,
    cancelled: false,
    title: 'Recital',
    description: null,
    location: null,
    ...ownTimes,
  })
  expect(api.apiUpdateEvent).not.toHaveBeenCalled()
})

it('skips one date, and Undo puts it back with its own changes', async () => {
  await ask('Delete')
  press(/^Only April 15/)
  await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1))
  expect(api.apiUpdateOccurrence.mock.lastCall?.[1]).toEqual({
    occurrence_start: lesson.original_start,
    cancelled: true,
  })
  expect(api.apiDeleteEvent).not.toHaveBeenCalled()

  act(() => useToastStore.getState().toasts[0].action?.onAction())

  await waitFor(() => expect(api.apiUpdateOccurrence).toHaveBeenCalledTimes(2))
  expect(api.apiUpdateOccurrence.mock.lastCall?.[1]).toMatchObject({
    cancelled: false,
    title: null,
    ...ownTimes,
  })
})

it('undoes a skip of an unchanged date without giving it values of its own', async () => {
  await screen.findByRole('button', { name: 'Piano lesson' })
  api.apiListOccurrences.mockResolvedValue([{ ...lesson, is_exception: false }])
  act(() => handleCalendarResourceEvent({ event_type: 'resync' } as never))
  await waitFor(() => expect(api.apiListOccurrences).toHaveBeenCalledTimes(2))
  await act(async () => {})
  await ask('Delete')
  press(/^Only April 15/)
  await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1))

  act(() => useToastStore.getState().toasts[0].action?.onAction())

  await waitFor(() => expect(api.apiUpdateOccurrence).toHaveBeenCalledTimes(2))
  expect(api.apiUpdateOccurrence.mock.lastCall?.[1]).toEqual({
    occurrence_start: lesson.original_start,
    cancelled: false,
  })
})

it('edits the date as it is now, not as it was when the question opened', async () => {
  await ask('Edit')
  api.apiListOccurrences.mockResolvedValue([{ ...lesson, title: 'Violin lesson' }])
  api.apiGetEvent.mockResolvedValue({ ...series, title: 'Violin lesson' })
  act(() => handleCalendarResourceEvent({ event_type: 'resync' } as never))
  await waitFor(() => expect(screen.queryByText('Piano lesson')).toBeNull())

  press(/^Only April 15/)

  expect(await screen.findByLabelText('Event title')).toHaveValue('Violin lesson')
})

it('still asks before deleting every date', async () => {
  await ask('Delete')
  press(/^Every date/)
  expect(
    await screen.findByRole('dialog', { name: 'Delete this entire series?' }),
  ).toBeInTheDocument()
  press('Delete')

  await waitFor(() => expect(api.apiDeleteEvent).toHaveBeenCalledOnce())
  expect(api.apiUpdateOccurrence).not.toHaveBeenCalled()
})

it('asks before a series edit that loses changed dates, and keeps the draft when told not to', async () => {
  const warning = '1 date was skipped or changed on its own. Saving this loses that change.'
  api.apiUpdateEvent.mockRejectedValueOnce(new ApiError(warning, 409, warning))
  await ask('Edit')
  press(/^Every date/)
  await screen.findByText('Edit series')
  type('Start time', '18:00')

  press('Save every date')
  await screen.findByRole('dialog', { name: warning })
  press('Keep editing')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save every date' })).toBeEnabled())
  expect(screen.getByLabelText('Start time')).toHaveValue('18:00')
  expect(api.apiUpdateEvent).toHaveBeenCalledOnce()
  expect(useToastStore.getState().toasts).toEqual([])

  api.apiUpdateEvent.mockRejectedValueOnce(new ApiError(warning, 409, warning))
  press('Save every date')
  await screen.findByRole('dialog', { name: warning })
  press('Save anyway')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(api.apiUpdateEvent.mock.calls.map(([, input]) => input.drop_changed_dates)).toEqual([
    undefined,
    undefined,
    true,
  ])
})
