// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeOccurrence } from '../test/fixtures'
import {
  handleCalendarResourceEvent,
  resetCalendarData,
  useCalendarOccurrences,
} from './calendarData'
import {
  createCalendarTag,
  deleteCalendarTag,
  handleCalendarTagResourceEvent,
  resetCalendarTags,
  updateCalendarTag,
  useCalendarTags,
} from './calendarTags'

const api = vi.hoisted(() => ({
  apiCreateTag: vi.fn(),
  apiDeleteTag: vi.fn(),
  apiListOccurrences: vi.fn(),
  apiListTags: vi.fn(),
  apiUpdateTag: vi.fn(),
}))
vi.mock('../api/calendar', () => api)

const BILLS = { id: 'tag-1', name: 'Bills', color: 'amber' as const }

function Probe() {
  const tags = useCalendarTags('dash-1').data ?? []
  const occurrences =
    useCalendarOccurrences('2026-04-01T00:00:00Z', '2026-05-01T00:00:00Z', 'dash-1').data ?? []
  return (
    <>
      <p data-testid="tags">{tags.map((tag) => `${tag.name}:${tag.color}`).join(' ')}</p>
      <p data-testid="events">{occurrences.map((o) => o.tag?.name ?? 'untagged').join(' ')}</p>
    </>
  )
}

function tagFrame(eventType: 'calendar.tag.created' | 'calendar.tag.updated') {
  return {
    event_id: 1,
    event_type: eventType,
    entity_type: 'calendar_tag',
    entity_id: 'tag-1',
    entity_version: 1,
    actor_id: 'user-2',
    actor_display_name: 'Sam',
    payload: { dashboard_id: 'dash-1' },
    created_at: '2026-04-05T00:00:00Z',
  }
}

/** Both handlers, as `useSSE` calls them. */
function deliver(eventType: Parameters<typeof tagFrame>[0], isOwnEcho = false) {
  act(() => {
    handleCalendarResourceEvent(tagFrame(eventType), { isOwnEcho })
    handleCalendarTagResourceEvent(tagFrame(eventType), { isOwnEcho })
  })
}

async function renderLoaded() {
  render(<Probe />)
  await waitFor(() => expect(screen.getByTestId('tags')).toHaveTextContent('Bills:amber'))
  await waitFor(() => expect(screen.getByTestId('events')).toHaveTextContent('Bills'))
}

describe('calendarTags', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    resetCalendarTags()
    resetCalendarData()
    api.apiListTags.mockResolvedValue([BILLS])
    api.apiListOccurrences.mockResolvedValue([makeOccurrence({ tag: BILLS })])
  })

  it('applies each write to the list without reading it back, and rereads the events it reaches', async () => {
    await renderLoaded()

    api.apiCreateTag.mockResolvedValue({ id: 'tag-2', name: 'Alarms', color: 'red' })
    await act(() => createCalendarTag('dash-1', { name: 'Alarms', color: 'red' }))
    expect(screen.getByTestId('tags')).toHaveTextContent('Alarms:red Bills:amber')
    expect(api.apiListOccurrences).toHaveBeenCalledTimes(1)

    api.apiUpdateTag.mockResolvedValue({ ...BILLS, color: 'blue' })
    await act(() => updateCalendarTag('dash-1', 'tag-1', { color: 'blue' }))
    expect(screen.getByTestId('tags')).toHaveTextContent('Alarms:red Bills:blue')
    await waitFor(() => expect(api.apiListOccurrences).toHaveBeenCalledTimes(2))

    api.apiDeleteTag.mockResolvedValue(undefined)
    await act(() => deleteCalendarTag('dash-1', 'tag-1'))
    expect(screen.getByTestId('tags').textContent).toBe('Alarms:red')
    await waitFor(() => expect(api.apiListOccurrences).toHaveBeenCalledTimes(3))
    expect(api.apiListTags).toHaveBeenCalledTimes(1)
  })

  it("rereads the list and the events on someone else's change, and nothing on its own echo", async () => {
    await renderLoaded()

    deliver('calendar.tag.updated', true)
    expect(api.apiListTags).toHaveBeenCalledTimes(1)
    expect(api.apiListOccurrences).toHaveBeenCalledTimes(1)

    deliver('calendar.tag.updated')
    await waitFor(() => expect(api.apiListTags).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(api.apiListOccurrences).toHaveBeenCalledTimes(2))
  })

  it('leaves the events alone when someone creates a tag, since none can wear it yet', async () => {
    await renderLoaded()
    deliver('calendar.tag.created')
    await waitFor(() => expect(api.apiListTags).toHaveBeenCalledTimes(2))
    expect(api.apiListOccurrences).toHaveBeenCalledTimes(1)
  })
})
