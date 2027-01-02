// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { useDashboardStore } from '../stores/dashboard'
import { CalendarPage } from './CalendarPage'

const mocks = vi.hoisted(() => ({ create: vi.fn() }))

vi.mock('../resources/calendarData', async () => ({
  ...(await vi.importActual('../resources/calendarData')),
  createCalendarEvent: mocks.create,
  useCalendarOccurrences: () => ({ data: [], loading: false, error: null, refetch: vi.fn() }),
}))

const editor = () => screen.queryByRole('dialog', { name: 'Add event', hidden: true })
const question = () => screen.queryByRole('dialog', { name: 'Discard your changes?' })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const pressEscape = () => fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
// A press and its click: the dialog may hold its answer to the first until the second.
const pressOutside = () => {
  const overlay = document.querySelector('.fixed.inset-0') as Element
  fireEvent.pointerDown(overlay)
  fireEvent.click(overlay)
}
const typeTitle = (value: string) =>
  fireEvent.change(screen.getByLabelText('Event title'), { target: { value } })

beforeEach(async () => {
  mocks.create.mockReset().mockResolvedValue(undefined)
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
  fireEvent.click(await screen.findByRole('button', { name: 'Add event' }))
  // Radix starts listening for a press outside one task after the dialog opens.
  await act(() => new Promise<void>((resolve) => setTimeout(resolve)))
})

it.each([
  ['Escape', pressEscape],
  ['A press outside', pressOutside],
  ['Cancel', () => press('Cancel')],
  ['Close', () => press('Close')],
])('%s asks before dropping a typed event, and keeps it when told to', async (_, leave) => {
  typeTitle('Dentist')
  leave()
  await waitFor(() => expect(question()).toBeInTheDocument())
  press('Keep editing')

  await waitFor(() => expect(question()).not.toBeInTheDocument())
  expect(screen.getByLabelText('Event title')).toHaveValue('Dentist')

  leave()
  await waitFor(() => expect(question()).toBeInTheDocument())
  press('Discard')
  await waitFor(() => expect(editor()).not.toBeInTheDocument())
  expect(mocks.create).not.toHaveBeenCalled()
})

it('closes without asking when nothing was changed, or the change was undone', async () => {
  typeTitle('Dentist')
  typeTitle('')
  pressEscape()

  await waitFor(() => expect(editor()).not.toBeInTheDocument())
  expect(question()).not.toBeInTheDocument()
})

it('stays open while a save is under way, then closes without asking', async () => {
  let finish!: () => void
  mocks.create.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)))
  typeTitle('Dentist')
  press('Create event')
  await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce())

  pressEscape()
  await act(async () => {})
  expect(question()).not.toBeInTheDocument()
  expect(editor()).toBeInTheDocument()

  await act(async () => finish())
  expect(editor()).not.toBeInTheDocument()
})

it('asks again after a save that failed', async () => {
  mocks.create.mockRejectedValue(new Error('offline'))
  typeTitle('Dentist')
  press('Create event')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Create event' })).toBeEnabled())

  pressEscape()
  await waitFor(() => expect(question()).toBeInTheDocument())
})
