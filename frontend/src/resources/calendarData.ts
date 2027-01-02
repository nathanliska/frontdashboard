import {
  apiCreateEvent,
  apiDeleteEvent,
  apiGetEvent,
  apiPurgeEvent,
  apiRestoreEvent,
  apiUpdateEvent,
  apiUpdateOccurrence,
  type CalendarEvent,
  type CalendarOccurrence,
  type CreateCalendarEventInput,
  type UpdateCalendarEventInput,
} from '../api/calendar'
import type { CalendarOccurrenceUpdate } from '../api/generated/contract'
import { ApiError } from '../api/http'
import type { ResourceEvent, SseEvent } from '../hooks/useSSE'
import { toast } from '../stores/toast'
import {
  buildOccurrenceUpdate,
  createDraftFromOccurrence,
} from '../utils/calendar/calendarEditorDraftUtils'
import {
  invalidateAllOccurrences,
  invalidateOccurrences,
  resetOccurrences,
  useOccurrences,
} from './occurrenceStore'
import { registerResourceReset } from './resetRegistry'

const calendarEventDetails = new Map<string, CalendarEvent>()
const calendarEventRequests = new Map<string, Promise<CalendarEvent>>()

function getDashboardId(event: SseEvent): string | null {
  return event.payload.dashboard_id ?? null
}

function invalidateDashboardOccurrences(dashboardId: string | null): void {
  invalidateOccurrences(dashboardId)
}

function invalidateCalendarEvent(eventId: string | null): void {
  if (!eventId) return
  calendarEventDetails.delete(eventId)
  calendarEventRequests.delete(eventId)
}

/**
 * Refresh what a tag's change reaches: every held event may carry its old name or color, and which
 * occurrences wear it is the server's to resolve.
 */
export function invalidateTaggedEvents(dashboardId: string | null): void {
  calendarEventDetails.clear()
  calendarEventRequests.clear()
  invalidateDashboardOccurrences(dashboardId)
}

export function useCalendarOccurrences(
  windowStart: string | null,
  windowEnd: string | null,
  dashboardId: string | null,
) {
  return useOccurrences(dashboardId, windowStart, windowEnd)
}

export async function createCalendarEvent(input: CreateCalendarEventInput): Promise<CalendarEvent> {
  try {
    const event = await apiCreateEvent(input)
    calendarEventDetails.set(event.id, event)
    invalidateDashboardOccurrences(event.dashboard_id ?? input.dashboard_id ?? null)
    toast.success('Event created.')
    return event
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create event.'
    toast.error(message)
    throw error
  }
}

/** One event with its repeat rule. Raises when the read fails; saying so is the caller's to do. */
export async function getCalendarEvent(eventId: string): Promise<CalendarEvent> {
  const existingEvent = calendarEventDetails.get(eventId)
  if (existingEvent) {
    return existingEvent
  }

  const inFlightRequest = calendarEventRequests.get(eventId)
  if (inFlightRequest) {
    return inFlightRequest
  }

  const request = apiGetEvent(eventId)
    .then((event) => {
      // Dropped while in flight means an edit overtook it: keeping it would let a save undo that.
      if (calendarEventRequests.get(eventId) === request) calendarEventDetails.set(eventId, event)
      return event
    })
    .finally(() => {
      if (calendarEventRequests.get(eventId) === request) calendarEventRequests.delete(eventId)
    })
  calendarEventRequests.set(eventId, request)
  return request
}

/** Whether a series edit was refused until someone agrees to lose the dates changed on their own. */
export function losesChangedDates(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 409
}

/** Save an event. Raises when refused; `losesChangedDates` is the caller's to ask about, unsaid. */
export async function updateCalendarEvent(
  eventId: string,
  input: UpdateCalendarEventInput,
): Promise<CalendarEvent> {
  try {
    const event = await apiUpdateEvent(eventId, input)
    calendarEventDetails.set(eventId, event)
    invalidateDashboardOccurrences(event.dashboard_id)
    toast.success('Event updated.')
    return event
  } catch (error) {
    if (losesChangedDates(error)) throw error
    const message = error instanceof Error ? error.message : 'Failed to update event.'
    toast.error(message)
    throw error
  }
}

/** Change one date of a series; `input` is the whole of what sets it apart. Raises when refused. */
export async function updateCalendarOccurrence(
  eventId: string,
  dashboardId: string | null,
  input: CalendarOccurrenceUpdate,
  done: Parameters<typeof toast.success> = ['Date updated.'],
): Promise<void> {
  try {
    await apiUpdateOccurrence(eventId, input)
    // The series itself is unchanged; where its dates fall is the server's to work out.
    invalidateDashboardOccurrences(dashboardId)
    toast.success(...done)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Failed to update this date.')
    throw error
  }
}

/** Take one date out of its series. Undo puts it back as it was, its own changes included. */
export async function skipCalendarOccurrence(
  occurrence: CalendarOccurrence,
  dashboardId: string | null,
): Promise<void> {
  const { event_id: eventId, original_start: occurrenceStart } = occurrence
  const skip = { occurrence_start: occurrenceStart, cancelled: true }
  await updateCalendarOccurrence(eventId, dashboardId, skip, [
    'Date skipped.',
    { label: 'Undo', onAction: () => void unskipCalendarOccurrence(occurrence, dashboardId) },
  ]).catch(() => {})
}

async function unskipCalendarOccurrence(
  occurrence: CalendarOccurrence,
  dashboardId: string | null,
): Promise<void> {
  let input: CalendarOccurrenceUpdate = {
    occurrence_start: occurrence.original_start,
    cancelled: false,
  }
  // A date that had no changes is sent none: compared with a series edited since the skip, its old
  // values would look like its own.
  if (occurrence.is_exception) {
    const event = await getCalendarEvent(occurrence.event_id).catch(() => null)
    if (!event) {
      toast.error('Could not restore this date.')
      return
    }
    const draft = createDraftFromOccurrence(occurrence)
    input = buildOccurrenceUpdate(draft, occurrence, event, occurrence.timezone)
  }
  await updateCalendarOccurrence(occurrence.event_id, dashboardId, input, ['Date restored.']).catch(
    () => {},
  )
}

export async function deleteCalendarEvent(
  eventId: string,
  dashboardId: string | null,
): Promise<void> {
  try {
    await apiDeleteEvent(eventId)
    invalidateCalendarEvent(eventId)
    invalidateDashboardOccurrences(dashboardId)
    toast.success('Event deleted.', {
      label: 'Undo',
      onAction: () => void restoreCalendarEvent(eventId, dashboardId),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete event.'
    toast.error(message)
    throw error
  }
}

/**
 * Undo a delete, restoring the event with its recurrence, overrides and participants intact.
 *
 * Occurrences are invalidated rather than patched: the server expands recurrence, so what the
 * restored event contributes to a window is not something the client can compute.
 */
export async function restoreCalendarEvent(
  eventId: string,
  dashboardId: string | null,
): Promise<boolean> {
  try {
    const event = await apiRestoreEvent(eventId)
    calendarEventDetails.set(eventId, event)
    invalidateDashboardOccurrences(dashboardId)
    toast.success('Event restored.')
    return true
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to restore event.'
    toast.error(message)
    return false
  }
}

/** Delete a trashed event outright. Occurrences already exclude it, so nothing is invalidated. */
export async function purgeCalendarEvent(eventId: string): Promise<boolean> {
  try {
    await apiPurgeEvent(eventId)
    calendarEventDetails.delete(eventId)
    return true
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Failed to permanently delete event.')
    return false
  }
}

export function handleCalendarResourceEvent(
  event: ResourceEvent,
  { isOwnEcho = false }: { isOwnEcho?: boolean } = {},
): void {
  if (event.event_type === 'resync') {
    invalidateAllOccurrences()
    calendarEventDetails.clear()
    calendarEventRequests.clear()
    return
  }

  if (!event.event_type.startsWith('calendar.')) return

  // The mutation path already refetched occurrences after the commit and cached the response as
  // the event's truth — this frame adds nothing, and acting on it would throw that cache away.
  if (isOwnEcho) return

  if (event.event_type.startsWith('calendar.tag.')) {
    // Nothing wears a tag that was only just created.
    if (event.event_type !== 'calendar.tag.created') invalidateTaggedEvents(getDashboardId(event))
    return
  }

  invalidateCalendarEvent(event.entity_id)
  invalidateDashboardOccurrences(getDashboardId(event))
}

export function resetCalendarData(): void {
  resetOccurrences()
  calendarEventDetails.clear()
  calendarEventRequests.clear()
}

registerResourceReset(resetCalendarData)
