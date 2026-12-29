import { useMemo } from 'react'
import {
  apiCreateTag,
  apiDeleteTag,
  apiListTags,
  apiUpdateTag,
  type CalendarTag,
  type UpdateCalendarTagInput,
} from '../api/calendar'
import type { ResourceEvent } from '../hooks/useSSE'
import { invalidateTaggedEvents } from './calendarData'
import { registerResourceReset } from './resetRegistry'
import { createScopedQuery } from './scopedQuery'

type TagsScope = {
  dashboardId: string
}

const tagsQuery = createScopedQuery<TagsScope, CalendarTag[]>({
  getKey: (scope) => scope.dashboardId,
  fetcher: (scope) => apiListTags(scope.dashboardId),
  fallbackErrorMessage: 'Failed to load tags.',
})

/** A dashboard's tags, by name. Cached across editor opens and refreshed by tag events. */
export function useCalendarTags(dashboardId: string | null) {
  const scope = useMemo<TagsScope | null>(
    () => (dashboardId ? { dashboardId } : null),
    [dashboardId],
  )
  return tagsQuery.useQuery(scope)
}

function withTag(tags: CalendarTag[], tag: CalendarTag): CalendarTag[] {
  return [...tags.filter((held) => held.id !== tag.id), tag].sort((a, b) =>
    a.name.localeCompare(b.name),
  )
}

/** Create a tag. Rejects with the server's reason, for the form to show beside the name. */
export async function createCalendarTag(
  dashboardId: string,
  input: Pick<CalendarTag, 'name' | 'color'>,
): Promise<CalendarTag> {
  const tag = await apiCreateTag({ dashboard_id: dashboardId, ...input })
  tagsQuery.patchOrInvalidate({ dashboardId }, (tags) => withTag(tags, tag))
  return tag
}

/** Rename or recolor a tag. Rejects with the server's reason, for the caller to show. */
export async function updateCalendarTag(
  dashboardId: string,
  tagId: string,
  input: UpdateCalendarTagInput,
): Promise<void> {
  const tag = await apiUpdateTag(tagId, input)
  tagsQuery.patchOrInvalidate({ dashboardId }, (tags) => withTag(tags, tag))
  invalidateTaggedEvents(dashboardId)
}

/** Delete a tag, leaving its events untagged. Rejects with the server's reason. */
export async function deleteCalendarTag(dashboardId: string, tagId: string): Promise<void> {
  await apiDeleteTag(tagId)
  tagsQuery.patchOrInvalidate({ dashboardId }, (tags) => tags.filter((tag) => tag.id !== tagId))
  invalidateTaggedEvents(dashboardId)
}

/** Keep the tag lists current. The events wearing a changed tag are `calendarData`'s to refresh. */
export function handleCalendarTagResourceEvent(
  event: ResourceEvent,
  { isOwnEcho = false }: { isOwnEcho?: boolean } = {},
): void {
  if (event.event_type === 'resync') {
    tagsQuery.invalidateWhere(() => true)
    return
  }
  if (!event.event_type.startsWith('calendar.tag.') || isOwnEcho) return

  const dashboardId = event.payload.dashboard_id
  tagsQuery.invalidateWhere((scope) => !dashboardId || scope.dashboardId === dashboardId)
}

export function resetCalendarTags(): void {
  tagsQuery.reset()
}

registerResourceReset(resetCalendarTags)
