import type { ListDetail, ListItem, ListSummary } from '../api/lists'
import { toast } from '../stores/toast'
import { registerResourceReset } from './resetRegistry'

/**
 * An item the user deleted whose DELETE has not been sent yet, so Undo can still put it back.
 *
 * Its own module so the batch read, which `listData` itself imports, can hide these too: every
 * read of a list passes through one of the filters below, or a reload would resurrect the item.
 */
export type PendingItemDelete = {
  listId: string
  item: ListItem
  /** Its seat in the list as the server holds it, so Undo and a reorder put it back there. */
  index: number
  /** The Undo toast; its expiry is what sends the DELETE. */
  toastId: number
  /** The DELETE is out: too late for Undo, but still hidden until it answers. */
  sending: boolean
}

export const pendingItemDeletes = new Map<string, PendingItemDelete>()

export function withoutPendingItems(detail: ListDetail): ListDetail {
  const items = detail.items.filter((item) => !pendingItemDeletes.has(item.id))
  if (items.length === detail.items.length) return detail
  const hidden = detail.items.length - items.length
  return { ...detail, items, item_count: Math.max(0, detail.item_count - hidden) }
}

export function withoutPendingCounts(summaries: ListSummary[]): ListSummary[] {
  return summaries.map((list) => {
    let hidden = 0
    for (const pending of pendingItemDeletes.values()) if (pending.listId === list.id) hidden++
    return hidden ? { ...list, item_count: Math.max(0, list.item_count - hidden) } : list
  })
}

/** Forget every pending delete without sending it: the session it belonged to is over. */
function resetPendingItemDeletes(): void {
  const toastIds = [...pendingItemDeletes.values()].map((pending) => pending.toastId)
  // Cleared first, so a withdrawn toast's expiry finds nothing left to send.
  pendingItemDeletes.clear()
  for (const id of toastIds) toast.dismiss(id)
}

registerResourceReset(resetPendingItemDeletes)
