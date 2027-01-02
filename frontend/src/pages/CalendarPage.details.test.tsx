// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import type { CalendarOccurrence } from '../api/calendar'
import { useDashboardStore } from '../stores/dashboard'
import { useToastStore } from '../stores/toast'
import { makeOccurrence } from '../test/fixtures'
import { CalendarPage } from './CalendarPage'

const mocks = vi.hoisted(() => ({
  occurrences: [] as CalendarOccurrence[],
  getEvent: vi.fn(),
}))

vi.mock('../resources/calendarData', async () => ({
  ...(await vi.importActual('../resources/calendarData')),
  getCalendarEvent: mocks.getEvent,
  useCalendarOccurrences: () => ({
    data: mocks.occurrences,
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
}))

const at = (day: number, hour: number) => new Date(2026, 3, day, hour).toISOString()
const lesson = makeOccurrence({
  title: 'Piano lesson',
  occurrence_start: at(15, 16),
  occurrence_end: at(15, 17),
  original_start: at(15, 16),
  recurring: true,
  location: 'Music room 2',
  description: 'Bring the blue book.',
  participants: [{ user_id: 'kim', display_name: 'Kim' }],
})
const lessonEvent = {
  id: lesson.event_id,
  title: lesson.title,
  starts_at: lesson.occurrence_start,
  ends_at: lesson.occurrence_end,
  timezone: 'UTC',
  all_day: false,
  recurrence: { frequency: 'weekly', interval: 2, by_weekday: [2] },
  participants: lesson.participants,
}

function page() {
  return (
    <MemoryRouter initialEntries={['/calendar?dashboard_id=home&date=2026-04-15']}>
      <CalendarPage />
    </MemoryRouter>
  )
}

const openLesson = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Piano lesson' }))
  return screen.getByRole('dialog', { name: 'Event details' })
}

beforeEach(() => {
  mocks.occurrences = [lesson]
  mocks.getEvent.mockReset().mockResolvedValue(lessonEvent)
  useDashboardStore.setState({
    summaries: [{ id: 'home', name: 'Home', can_edit: true }],
    summariesLoading: false,
    loadSummaries: () => Promise.resolve(),
  } as never)
})

it('keeps the notes off the card and shows everything in the details', async () => {
  render(page())
  await screen.findByRole('button', { name: 'Piano lesson' })
  expect(screen.queryByText('Bring the blue book.')).not.toBeInTheDocument()

  const details = within(await openLesson())
  expect(details.getByText('Wednesday, April 15')).toBeInTheDocument()
  expect(details.getByText('4:00 PM - 5:00 PM · 1 hr')).toBeInTheDocument()
  expect(await details.findByText('Every other Wednesday')).toBeInTheDocument()
  expect(details.getByText('Music room 2')).toBeInTheDocument()
  expect(details.getByText('Kim')).toBeInTheDocument()
  expect(details.getByText('Bring the blue book.')).toBeInTheDocument()
})

it('still says a series repeats when its pattern cannot be read, without an error', async () => {
  mocks.getEvent.mockRejectedValue(new Error('offline'))
  useToastStore.setState({ toasts: [] })
  render(page())

  const details = within(await openLesson())
  await waitFor(() => expect(mocks.getEvent).toHaveBeenCalled())
  expect(details.getByText('Repeats')).toBeInTheDocument()
  expect(useToastStore.getState().toasts).toEqual([])

  // Editing needs the event, so there the same failure is reported.
  fireEvent.click(details.getByRole('button', { name: 'Edit' }))
  fireEvent.click(screen.getByRole('button', { name: /^Every date/ }))
  await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1))
})

it('closes when the event is deleted elsewhere, and stays closed if it comes back', async () => {
  const { rerender } = render(page())
  await openLesson()

  mocks.occurrences = []
  rerender(page())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

  mocks.occurrences = [lesson]
  rerender(page())
  expect(await screen.findByRole('button', { name: 'Piano lesson' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('gives focus back to the card it was opened from', async () => {
  render(page())
  const card = await screen.findByRole('button', { name: 'Piano lesson' })
  card.focus()
  await openLesson()
  expect(card).not.toHaveFocus()

  fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
  await waitFor(() => expect(card).toHaveFocus())
})

it('leaves focus with the editor that replaced the details', async () => {
  render(page())
  const card = await screen.findByRole('button', { name: 'Piano lesson' })
  card.focus()
  await openLesson()
  const refocus = vi.spyOn(card, 'focus')

  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  fireEvent.click(screen.getByRole('button', { name: /^Every date/ }))
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Event title' })).toHaveFocus())
  // Radix hands focus back a task after the dialog goes.
  await new Promise((resolve) => setTimeout(resolve))
  expect(refocus).not.toHaveBeenCalled()
})

it('starts another day at the top of its list', async () => {
  mocks.occurrences = [
    lesson,
    {
      ...lesson,
      event_id: 'next',
      title: 'Recital',
      original_start: at(16, 16),
      occurrence_start: at(16, 16),
      occurrence_end: at(16, 17),
    },
  ]
  render(page())
  const scroller = (title: string) =>
    screen.getByRole('button', { name: title }).closest('.overflow-y-auto') as HTMLElement
  await screen.findByRole('button', { name: 'Piano lesson' })
  scroller('Piano lesson').scrollTop = 200

  fireEvent.click(screen.getByRole('button', { name: /April 16.*Show day/ }))
  expect(scroller('Recital').scrollTop).toBe(0)
})
