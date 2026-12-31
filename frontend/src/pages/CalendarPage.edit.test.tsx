// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { useDashboardStore } from '../stores/dashboard'
import { CalendarPage } from './CalendarPage'

// 5am to 5am on this clock: a whole day in a zone other than the editor's.
const { event, update } = vi.hoisted(() => ({
  event: {
    id: 'event',
    dashboard_id: 'home',
    title: 'Field trip',
    description: null,
    location: null,
    starts_at: new Date(2026, 3, 13, 5).toISOString(),
    ends_at: new Date(2026, 3, 14, 5).toISOString(),
    timezone: 'America/New_York',
    all_day: true,
    recurrence: null,
    participants: [],
  },
  update: vi.fn(),
}))

vi.mock('../api/calendar', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/calendar')>()),
  apiGetEventTrash: () =>
    Promise.resolve({
      items: [
        {
          id: 'gone',
          dashboard_id: 'home',
          title: 'Old event',
          starts_at: event.starts_at,
          recurring: false,
          deleted_at: event.starts_at,
          purge_at: event.ends_at,
        },
      ],
      next_cursor: null,
    }),
}))

vi.mock('../resources/calendarData', async () => ({
  ...(await vi.importActual('../resources/calendarData')),
  getCalendarEvent: () => Promise.resolve(event),
  updateCalendarEvent: update,
  useCalendarOccurrences: () => ({
    data: [
      {
        ...event,
        event_id: event.id,
        original_start: event.starts_at,
        occurrence_start: event.starts_at,
        occurrence_end: event.ends_at,
        recurring: false,
        is_exception: false,
      },
    ],
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
}))

function showHome(canEdit: boolean) {
  useDashboardStore.setState({
    summaries: [{ id: 'home', name: 'Home', can_edit: canEdit }],
    summariesLoading: false,
    loadSummaries: () => Promise.resolve(),
  } as never)
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/calendar?dashboard_id=home&date=2026-04-13']}>
      <CalendarPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  update.mockClear()
})

it('renames an all-day event without sending its schedule', async () => {
  showHome(true)
  renderPage()

  fireEvent.click(await screen.findByRole('button', { name: 'Field trip' }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit event' }))
  fireEvent.change(await screen.findByRole('textbox', { name: 'Event title' }), {
    target: { value: 'Museum trip' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

  await waitFor(() => expect(update).toHaveBeenCalledOnce())
  expect(update.mock.calls[0][1]).toEqual({
    title: 'Museum trip',
    description: null,
    location: null,
    participants: [],
  })
})

it('shows a viewer the events with no way to add, edit or delete them', async () => {
  showHome(false)
  renderPage()

  expect(await screen.findByRole('heading', { name: 'Field trip' })).toBeInTheDocument()
  expect(screen.getByText('View only')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add event' })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Field trip' }))
  expect(screen.getByRole('dialog', { name: 'Event details' })).toBeInTheDocument()
  for (const name of ['Edit event', 'Delete event']) {
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))

  fireEvent.click(screen.getByRole('button', { name: 'Trash' }))
  expect(await screen.findByText('Old event')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^(Restore|Permanently delete) / })).toBeNull()
})
