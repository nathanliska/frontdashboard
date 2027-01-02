import { useMemo } from 'react'
import { ListItemResponse } from '../api/generated/contract'
import { ApiError } from '../api/http'
import {
  apiCreateItem,
  apiCreateList,
  apiDeleteItem,
  apiDeleteList,
  apiGetList,
  apiGetLists,
  apiReorderItems,
  apiReorderLists,
  apiRestoreList,
  apiUpdateItem,
  apiUpdateList,
  type ListDetail,
  type ListItem,
  type ListItemChange,
  type ListSummary,
  type ListType,
} from '../api/lists'
import type { ResourceEvent, SseEvent } from '../hooks/useSSE'
import { useAuthStore } from '../stores/auth'
import { currentSessionGeneration } from '../stores/sessionGeneration'
import { toast } from '../stores/toast'
import { isOwnFrame } from '../utils/shared/clientInstance'
import {
  applyAgendaItemUpdate,
  invalidateAgendaReminders,
  listHandlerUpdatesAgenda,
  removeAgendaItems,
  removeAgendaItemsForList,
  renameAgendaListEntries,
} from './agendaData'
import {
  fetchDashboardLists,
  markDashboardListsChanged,
  resetDashboardListsBatch,
} from './dashboardListsBatch'
import {
  type PendingItemDelete,
  pendingItemDeletes,
  withoutPendingCounts,
  withoutPendingItems,
} from './pendingItemDeletes'
import { registerResourceReset } from './resetRegistry'
import { createScopedQuery } from './scopedQuery'

type ListSummariesScope = {
  dashboardId: string
  // Load through the dashboard's batch, so picking a list afterwards has its items already.
  withItems?: boolean
}

type ListDetailScope = {
  listId: string
  // The dashboard showing this list, when there is one: its batch can answer the first load.
  dashboardId?: string
}

const listSummariesQuery = createScopedQuery<ListSummariesScope, ListSummary[]>({
  getKey: (scope) => scope.dashboardId,
  fetcher: async (scope) => {
    if (!scope.withItems) return withoutPendingCounts(await apiGetLists(scope.dashboardId))
    return (await loadDashboardLists(scope.dashboardId)).map(toSummary)
  },
  fallbackErrorMessage: 'Failed to load lists.',
})

const listDetailQuery = createScopedQuery<ListDetailScope, ListDetail>({
  getKey: (scope) => scope.listId,
  fetcher: async (scope) => {
    // Only a first load rides the batch: a refetch wants this one list, not every list.
    if (!scope.dashboardId || hasListDetail(scope.listId)) {
      return withoutPendingItems(await apiGetList(scope.listId))
    }
    const lists = await loadDashboardLists(scope.dashboardId)
    const held = lists.find((list) => list.id === scope.listId)
    return held ?? withoutPendingItems(await apiGetList(scope.listId))
  },
  fallbackErrorMessage: 'Failed to load list.',
})

function hasListDetail(listId: string): boolean {
  return listDetailQuery.getState({ listId }).data !== null
}

function toSummary({ items: _items, ...summary }: ListDetail): ListSummary {
  return summary
}

/**
 * Every list on a dashboard, seeding both caches on the way — but never over an entry that has
 * data, which may already carry patches newer than this response.
 */
async function loadDashboardLists(dashboardId: string): Promise<ListDetail[]> {
  const generation = currentSessionGeneration()
  const { lists, overtaken } = await fetchDashboardLists(dashboardId)
  // Seeding marks an entry fresh, which a response from before a sign-out or a list change is not.
  if (overtaken || generation !== currentSessionGeneration()) return lists
  for (const list of lists) {
    if (!hasListDetail(list.id)) listDetailQuery.seed({ listId: list.id }, list)
  }
  if (listSummariesQuery.getState({ dashboardId }).data === null) {
    listSummariesQuery.seed({ dashboardId }, lists.map(toSummary))
  }
  return lists
}

function orderByIds<T extends { id: string }>(rows: T[], orderedIds: string[]): T[] | null {
  if (orderedIds.length !== rows.length) return null // divergence
  if (new Set(orderedIds).size !== orderedIds.length) return null // divergence: duplicate ids
  const byId = new Map(rows.map((r) => [r.id, r]))
  const next: T[] = []
  for (const id of orderedIds) {
    const row = byId.get(id)
    if (!row) return null // divergence
    next.push(row)
  }
  return next
}

function getEventDashboardId(event: SseEvent): string | null {
  return event.payload.dashboard_id ?? null
}

function getAffectedListId(event: SseEvent): string | null {
  if (event.entity_type === 'list') {
    return event.entity_id
  }

  return event.payload.list_id ?? null
}

/** Patch a list's summary on its dashboard, or on every one when that is not known. */
function patchListSummaryById(
  listId: string,
  updater: (list: ListSummary) => ListSummary | null,
  dashboardId: string | null | undefined = listDetailQuery.getState({ listId }).data?.dashboard_id,
): void {
  listSummariesQuery.updateWhere(
    (scope) => !dashboardId || scope.dashboardId === dashboardId,
    (state) => {
      if (!state.data?.some((list) => list.id === listId)) return state

      const nextData = state.data
        .map((list) => (list.id === listId ? updater(list) : list))
        .filter((list): list is ListSummary => list !== null)

      return {
        data: nextData,
        loading: state.loading,
        error: state.error,
      }
    },
  )
}

function patchListDetailById(
  listId: string,
  updater: (detail: ListDetail) => ListDetail | null,
): void {
  listDetailQuery.updateWhere(
    (scope) => scope.listId === listId,
    (state) => {
      if (!state.data) return state

      const nextData = updater(state.data)
      return {
        data: nextData,
        loading: false,
        error: nextData ? state.error : new Error('List not found'),
      }
    },
  )
}

function removeListFromCaches(listId: string, dashboardId?: string | null): void {
  patchListSummaryById(listId, () => null, dashboardId)
  listDetailQuery.updateWhere(
    (scope) => scope.listId === listId,
    () => ({
      data: null,
      loading: false,
      error: new Error('List not found'),
    }),
  )
}

export function useListSummaries(
  dashboardId: string | null,
  { withItems = false }: { withItems?: boolean } = {},
) {
  const scope = useMemo<ListSummariesScope | null>(
    () => (dashboardId ? { dashboardId, withItems } : null),
    [dashboardId, withItems],
  )
  return listSummariesQuery.useQuery(scope)
}

export function useListDetail(listId: string | null, dashboardId?: string) {
  const scope = useMemo<ListDetailScope | null>(
    () => (listId ? { listId, dashboardId } : null),
    [listId, dashboardId],
  )
  return listDetailQuery.useQuery(scope)
}

export async function createList(
  name: string,
  listType: ListType,
  dashboardId: string,
): Promise<ListSummary> {
  const list = await apiCreateList({
    name,
    list_type: listType,
    dashboard_id: dashboardId,
  })
  applyCreatedList(list)
  return list
}

/** Puts a list this client just created into both caches, so opening it fetches nothing. */
export function applyCreatedList(list: ListSummary): void {
  markDashboardListsChanged()
  listSummariesQuery.updateWhere(
    (scope) => scope.dashboardId === list.dashboard_id,
    (state) => ({
      data: state.data ? [...state.data, list] : [list],
      loading: state.loading,
      error: state.error,
    }),
  )
  // A new list has no items, so the create response is its whole detail.
  listDetailQuery.seed({ listId: list.id }, { ...list, items: [] })
}

export async function updateListName(id: string, name: string): Promise<void> {
  try {
    const updated = await apiUpdateList(id, { name })
    markDashboardListsChanged()
    patchListSummaryById(id, () => updated, updated.dashboard_id)
    patchListDetailById(id, (detail) => ({
      ...detail,
      name: updated.name,
      updated_at: updated.updated_at,
    }))
    // Each agenda reminder displays its list's name, so a rename has to reach them too.
    renameAgendaListEntries(updated.dashboard_id, id, updated.name)
  } catch (error) {
    toast.error('Failed to rename list.')
    throw error instanceof Error ? error : new Error('Failed to rename list.')
  }
}

export async function deleteList(id: string, dashboardId: string | null): Promise<void> {
  try {
    await apiDeleteList(id)
    markDashboardListsChanged()
    removeListFromCaches(id, dashboardId)
    removeAgendaItemsForList(dashboardId, id)
  } catch (error) {
    toast.error('Failed to move list to trash.')
    throw error instanceof Error ? error : new Error('Failed to move list to trash.')
  }
}

export async function restoreList(id: string, dashboardId: string): Promise<ListSummary | null> {
  try {
    const restored = await apiRestoreList(id)
    markDashboardListsChanged()
    // The response is the restored row, so the summaries cache is patched from it rather than
    // refetched; the SSE echo for our own mutation is suppressed.
    listSummariesQuery.updateWhere(
      (scope) => scope.dashboardId === dashboardId,
      (state) =>
        state.data
          ? { ...state, data: [...state.data.filter((l) => l.id !== id), restored] }
          : state,
    )
    // The one list mutation whose agenda effect cannot be derived: the response is a summary, so
    // the restored list's items — and therefore its reminders — are not in hand.
    invalidateAgendaReminders(dashboardId)
    return restored
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Failed to restore list.')
    return null
  }
}

export async function addListItem(listId: string, text: string): Promise<void> {
  try {
    const item = await apiCreateItem(listId, text)
    markDashboardListsChanged()
    // A reload that answered after the save may already hold the item, and counted it.
    const held = listDetailQuery.getState({ listId }).data?.items.some((i) => i.id === item.id)
    if (!held) {
      patchListDetailById(listId, (detail) => ({
        ...detail,
        items: [...detail.items, item],
        item_count: detail.item_count + 1,
      }))
    }
    // The sidebar reloads on its own schedule, so it takes the count the list now holds, if any.
    const count = listDetailQuery.getState({ listId }).data?.item_count
    patchListSummaryById(listId, (list) => ({
      ...list,
      item_count: count ?? list.item_count + 1,
    }))
    // Only a due date puts an item on the agenda, so one created without has nothing to add.
    if (item.due_date) patchAgendaFromListDetail(listId, item)
  } catch (error) {
    // Say what the server said — a refusal the caller can act on (a quota, say) is useless as
    // "Failed to add item".
    const message = error instanceof Error ? error.message : 'Failed to add item.'
    toast.error(message)
    throw error instanceof Error ? error : new Error(message)
  }
}

/** Re-derive an item's agenda entry after a mutation, using the cached list for its dashboard.
 *
 * The detail cache is always populated here in practice: you can only act on an item you are
 * looking at, and both surfaces that mutate one (the list widget and the list page) read it
 * through `useListDetail`. If it somehow is not, the agenda simply keeps its current entry until
 * its next natural refresh rather than showing something wrong.
 */
function patchAgendaFromListDetail(listId: string, item: ListItem): void {
  const detail = listDetailQuery.getState({ listId }).data
  if (!detail) return
  applyAgendaItemUpdate(detail.dashboard_id, item, { id: detail.id, name: detail.name })
}

export async function updateListItem(
  listId: string,
  itemId: string,
  body: ListItemChange,
): Promise<void> {
  try {
    const item: ListItem = await apiUpdateItem(listId, itemId, body)
    markDashboardListsChanged()
    const held = listDetailQuery.getState({ listId }).data?.items.find((i) => i.id === itemId)
    patchListDetailById(listId, (detail) => ({
      ...detail,
      items: detail.items.map((current) => (current.id === itemId ? item : current)),
    }))
    // The agenda derives its reminders from these same items with a pure transform, so applying
    // the response here is what lets its SSE echo be ignored instead of triggering a refetch.
    // Read after the patch so the detail is the post-mutation one.
    if (item.due_date || !held || held.due_date) patchAgendaFromListDetail(listId, item)
  } catch (error) {
    toast.error(body.text != null ? 'Failed to rename item.' : 'Failed to update item.')
    // Always rethrow: a swallowed failure made the add box's restore path clear the user's
    // text over a PATCH that never landed. Callers that can't act on it catch and drop.
    throw error instanceof Error ? error : new Error('Failed to update item.')
  }
}

/**
 * Delete an item with a window to take it back: it leaves every cache now, and the DELETE goes
 * out only once the Undo toast lapses, so Undo needs nothing from the server.
 */
export function deleteListItem(listId: string, itemId: string): void {
  const detail = listDetailQuery.getState({ listId }).data
  const item = detail?.items.find((held) => held.id === itemId)
  if (!detail || !item || pendingItemDeletes.has(itemId)) return
  const index = fullOrder(listId, detail.items).indexOf(itemId)

  const toastId = toast.success(`Deleted "${clip(item.text)}"`, {
    label: 'Undo',
    onAction: () => undoItemDelete(itemId),
    onExpire: () => void commitItemDelete(itemId),
  })
  pendingItemDeletes.set(itemId, { listId, item, index, toastId, sending: false })
  hideItem(listId, itemId, detail.dashboard_id)
}

function clip(text: string): string {
  return text.length > 40 ? `${text.slice(0, 39)}…` : text
}

/**
 * The list as the server holds it: the rows on screen with each pending delete back in its seat.
 * Seats are counted in this full order, so items deleted together go back where they each sat.
 */
function fullOrder(
  listId: string,
  shown: { id: string }[],
  restoring?: PendingItemDelete,
): string[] {
  const held = [...pendingItemDeletes.values()].filter((pending) => pending.listId === listId)
  if (restoring) held.push(restoring)
  held.sort((a, b) => a.index - b.index)
  const ids = shown.map((row) => row.id)
  for (const pending of held) ids.splice(Math.min(pending.index, ids.length), 0, pending.item.id)
  return ids
}

function hideItem(listId: string, itemId: string, dashboardId: string): void {
  patchListDetailById(listId, (detail) => ({
    ...detail,
    items: detail.items.filter((item) => item.id !== itemId),
    item_count: Math.max(0, detail.item_count - 1),
  }))
  removeAgendaItems([itemId], dashboardId)
  patchListSummaryById(listId, (list) => ({
    ...list,
    item_count: Math.max(0, list.item_count - 1),
  }))
}

/** Put a taken pending item back in its seat, and on the agenda if its due date had it there. */
function showItem(pending: PendingItemDelete): void {
  const { listId, item } = pending
  if (!hasListDetail(listId)) return
  patchListDetailById(listId, (detail) => {
    if (detail.items.some((held) => held.id === item.id)) return detail
    const byId = new Map([...detail.items, item].map((row) => [row.id, row]))
    const items = fullOrder(listId, detail.items, pending)
      .filter((id) => !pendingItemDeletes.has(id))
      .flatMap((id) => byId.get(id) ?? [])
    return { ...detail, items, item_count: detail.item_count + 1 }
  })
  patchListSummaryById(listId, (list) => ({ ...list, item_count: list.item_count + 1 }))
  if (item.due_date) patchAgendaFromListDetail(listId, item)
}

function undoItemDelete(itemId: string): void {
  const pending = pendingItemDeletes.get(itemId)
  if (!pending || pending.sending) return
  pendingItemDeletes.delete(itemId)
  showItem(pending)
}

async function commitItemDelete(itemId: string): Promise<void> {
  const pending = pendingItemDeletes.get(itemId)
  if (!pending || pending.sending) return
  // Still hidden while it is in flight: a read the server answers first must not bring it back.
  pending.sending = true
  // Sent early, the toast would still offer an Undo that can no longer work.
  toast.dismiss(pending.toastId)
  const generation = currentSessionGeneration()
  try {
    await apiDeleteItem(pending.listId, itemId)
    markDashboardListsChanged()
    pendingItemDeletes.delete(itemId)
  } catch (error) {
    pendingItemDeletes.delete(itemId)
    // Someone else's delete, or the list's, got there first: the item is gone either way.
    if (error instanceof ApiError && error.status === 404) return
    if (generation !== currentSessionGeneration()) return
    showItem(pending)
    toast.error(`Couldn't delete "${clip(pending.item.text)}".`)
  }
}

// Hidden is the last point a page is sure to run, closing included: send what is pending then,
// or a tab closed inside the window would quietly keep the item.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return
    for (const itemId of [...pendingItemDeletes.keys()]) void commitItemDelete(itemId)
  })
}

// Counts reorders per target, so a save that answers late can tell a newer local reorder began.
const reorderGenerations = new Map<string, number>()

function startReorder(key: string): () => boolean {
  const generation = (reorderGenerations.get(key) ?? 0) + 1
  reorderGenerations.set(key, generation)
  return () => reorderGenerations.get(key) === generation
}

function sameIds(rows: { id: string }[], others: { id: string }[] | null): boolean {
  return (
    others !== null &&
    rows.length === others.length &&
    rows.every((row, i) => row.id === others[i].id)
  )
}

export async function reorderListItems(listId: string, orderedIds: string[]): Promise<void> {
  const previous = listDetailQuery.getState({ listId }).data?.items ?? null
  const isLatest = startReorder(`items:${listId}`)
  const applyOrder = (onlyOver?: ListItem[] | null) =>
    patchListDetailById(listId, (detail) => {
      if (onlyOver !== undefined && !sameIds(detail.items, onlyOver)) return detail
      const items = orderByIds(detail.items, orderedIds)
      return items ? { ...detail, items } : detail
    })

  applyOrder()
  try {
    await apiReorderItems(
      listId,
      fullOrder(
        listId,
        orderedIds.map((id) => ({ id })),
      ),
    )
    markDashboardListsChanged()
    // A reload that answered before the save landed may have put the old order back. Any other
    // order, or a reorder started since, is newer than ours, so it stays.
    if (isLatest()) applyOrder(previous)
  } catch (error) {
    if (previous) {
      patchListDetailById(listId, (detail) => ({ ...detail, items: previous }))
    }
    if (error instanceof ApiError && error.status === 409) {
      listDetailQuery.invalidateWhere((scope) => scope.listId === listId)
      toast.error('Could not save order — refreshed.')
    } else {
      toast.error("Couldn't save the new order.")
    }
  }
}

export async function reorderLists(dashboardId: string, orderedIds: string[]): Promise<void> {
  const previous = listSummariesQuery.getState({ dashboardId }).data ?? null
  const isLatest = startReorder(`lists:${dashboardId}`)
  const applyOrder = (onlyOver?: ListSummary[] | null) =>
    listSummariesQuery.updateWhere(
      (scope) => scope.dashboardId === dashboardId,
      (state) => {
        if (!state.data) return state
        if (onlyOver !== undefined && !sameIds(state.data, onlyOver)) return state
        const ordered = orderByIds(state.data, orderedIds)
        return ordered ? { ...state, data: ordered } : state
      },
    )

  applyOrder()
  try {
    await apiReorderLists(dashboardId, orderedIds)
    markDashboardListsChanged()
    // A reload that answered before the save landed may have put the old order back. Any other
    // order, or a reorder started since, is newer than ours, so it stays.
    if (isLatest()) applyOrder(previous)
  } catch (error) {
    if (previous) {
      listSummariesQuery.updateWhere(
        (scope) => scope.dashboardId === dashboardId,
        (state) => ({ ...state, data: previous }),
      )
    }
    if (error instanceof ApiError && error.status === 409) {
      listSummariesQuery.invalidateWhere((scope) => scope.dashboardId === dashboardId)
      toast.error('Could not save order — refreshed.')
    } else {
      toast.error("Couldn't save the new order.")
    }
  }
}

// Fields an item-update event may patch. Identity, ownership and timestamps are
// never taken from the payload: a stray `id` would silently break React keys and
// send every later event for this item down the divergence path. Nor is the assignee, which the
// server never sends: naming them takes a read.
const PATCHABLE_ITEM_FIELDS = ['text', 'checked', 'due_date', 'priority', 'category'] as const

function pickPatchableItemFields(values: Record<string, unknown>): Partial<ListItem> {
  const patch: Record<string, unknown> = {}
  for (const field of PATCHABLE_ITEM_FIELDS) {
    if (field in values) patch[field] = values[field]
  }
  return patch as Partial<ListItem>
}

export function handleListResourceEvent(
  event: ResourceEvent,
  // Decided once by the SSE router and shared with the other handlers; the check is a pure
  // comparison now, so the default exists only so a lone caller (tests) still behaves.
  { isOwnEcho }: { isOwnEcho?: boolean } = {},
): void {
  if (event.event_type !== 'resync' && !event.event_type.startsWith('list.')) return

  // A batch opened before this event predates it: it may not seed, and a caller joining it now
  // is owed a newer read.
  markDashboardListsChanged()

  if (event.event_type === 'resync') {
    listSummariesQuery.invalidateWhere(() => true)
    listDetailQuery.invalidateWhere(() => true)
    return
  }

  const dashboardId = getEventDashboardId(event)
  const affectedListId = getAffectedListId(event)
  if (isOwnEcho ?? isOwnFrame(event, useAuthStore.getState().user?.id)) {
    return
  }

  if (event.event_type === 'list.item.checked' || event.event_type === 'list.item.updated') {
    const values = event.payload.values
    const itemId = event.entity_id
    // Only patch when the event carries the new values; otherwise fall through to
    // invalidate-and-refetch so an older/unknown payload still converges.
    if (affectedListId && listHandlerUpdatesAgenda(event) && values) {
      const scope = { listId: affectedListId }
      const patched = listDetailQuery.patchOrInvalidate(scope, (detail) => {
        // A stale entry is reloaded too: the agenda is rebuilt from its list name and items below.
        if (listDetailQuery.isStale(scope)) return null
        if (!detail.items.some((item) => item.id === itemId)) return null
        return {
          ...detail,
          items: detail.items.map((item) =>
            item.id === itemId ? { ...item, ...pickPatchableItemFields(values) } : item,
          ),
        }
      })
      const item = patched
        ? listDetailQuery.getState(scope).data?.items.find((held) => held.id === itemId)
        : null
      if (item) patchAgendaFromListDetail(affectedListId, item)
      // Nothing here to rebuild the reminder from, so the agenda has to read it.
      if (!patched) invalidateAgendaReminders(dashboardId)
      // Early return skips the generic tail's shouldReloadSummaries check below. That's
      // only safe because shouldReloadSummaries is false for these two event types — if a
      // future summary-visible field is added to the patchable set, revisit this.
      return
    }
  }

  if (
    event.event_type === 'list.item.created' &&
    affectedListId &&
    listHandlerUpdatesAgenda(event)
  ) {
    const parsed = ListItemResponse.safeParse(event.payload.item)
    const held = listDetailQuery.getState({ listId: affectedListId }).data
    const usable =
      parsed.success &&
      held !== null &&
      !listDetailQuery.isStale({ listId: affectedListId }) &&
      !held.items.some((item) => item.id === parsed.data.id)
    if (usable) {
      const item = parsed.data
      patchListDetailById(affectedListId, (detail) => ({
        ...detail,
        items: [...detail.items, item],
        item_count: detail.item_count + 1,
      }))
      patchListSummaryById(affectedListId, (list) => ({ ...list, item_count: list.item_count + 1 }))
      patchAgendaFromListDetail(affectedListId, item)
      return
    }
    // Not appended, so the generic tail below reloads the list and the agenda reads it too.
    invalidateAgendaReminders(dashboardId)
  }

  if (event.event_type === 'list.item.reordered') {
    const itemIds = event.payload.item_ids ?? null
    if (affectedListId && itemIds) {
      listDetailQuery.patchOrInvalidate({ listId: affectedListId }, (detail) => {
        const items = orderByIds(detail.items, itemIds)
        return items && { ...detail, items }
      })
    }
    return
  }

  if (event.event_type === 'list.reordered') {
    const listIds = event.payload.list_ids ?? null
    if (dashboardId && listIds) {
      listSummariesQuery.patchOrInvalidate({ dashboardId }, (lists) => orderByIds(lists, listIds))
    }
    return
  }

  if (event.event_type === 'list.deleted' && affectedListId) {
    removeListFromCaches(affectedListId, dashboardId)
    return
  }

  if (event.event_type === 'list.item.deleted' && affectedListId) {
    const itemId = event.entity_id
    // A reminder is keyed by its item, so the agenda needs no list data to drop one.
    removeAgendaItems([itemId], event.payload.dashboard_id)
    const held = listDetailQuery.getState({ listId: affectedListId }).data
    if (held?.items.some((item) => item.id === itemId)) {
      patchListDetailById(affectedListId, (detail) => ({
        ...detail,
        items: detail.items.filter((item) => item.id !== itemId),
        item_count: Math.max(0, detail.item_count - 1),
      }))
      patchListSummaryById(affectedListId, (list) => ({
        ...list,
        item_count: Math.max(0, list.item_count - 1),
      }))
      return
    }
  }

  const isItemEvent = event.entity_type === 'list_item'
  const shouldReloadSummaries =
    !isItemEvent ||
    event.event_type === 'list.item.created' ||
    event.event_type === 'list.item.deleted'

  if (dashboardId && shouldReloadSummaries) {
    listSummariesQuery.invalidateWhere((scope) => scope.dashboardId === dashboardId)
  }

  if (affectedListId) {
    listDetailQuery.invalidateWhere((scope) => scope.listId === affectedListId)
  }
}

function resetListData(): void {
  listSummariesQuery.reset()
  listDetailQuery.reset()
}

registerResourceReset(resetListData)

export function __resetListDataForTests(): void {
  resetListData()
  resetDashboardListsBatch()
}

export function __seedListDetailForTests(listId: string, detail: ListDetail): void {
  listDetailQuery.seed({ listId }, detail)
}

export function __seedListSummariesForTests(dashboardId: string, summaries: ListSummary[]): void {
  listSummariesQuery.getState({ dashboardId })
  listSummariesQuery.updateWhere(
    (scope) => scope.dashboardId === dashboardId,
    () => ({ data: summaries, loading: false, error: null }),
  )
}
