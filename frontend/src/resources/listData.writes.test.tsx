// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListDetail, ListSummary } from '../api/lists'
import { toast } from '../stores/toast'
import {
  deferred,
  makeListDetail,
  makeListItem,
  makeListSummary,
  makeSseEvent,
} from '../test/fixtures'
import { signIn } from '../test/signIn'
import { resetAgendaData, useAgendaItems } from './agendaData'
import { fetchDashboardLists } from './dashboardListsBatch'
import * as lists from './listData'

const api = vi.hoisted(() => ({
  apiCreateItem: vi.fn(),
  apiCreateList: vi.fn(),
  apiDeleteItem: vi.fn(),
  apiDeleteList: vi.fn(),
  apiGetList: vi.fn(),
  apiGetListDetails: vi.fn(),
  apiGetLists: vi.fn(),
  apiReorderItems: vi.fn(),
  apiReorderLists: vi.fn(),
  apiRestoreList: vi.fn(),
  apiUpdateItem: vi.fn(),
  apiUpdateList: vi.fn(),
}))

vi.mock('../api/lists', () => api)
vi.mock('../stores/toast', async () => (await import('../test/toast')).toastMock())
vi.mock('./occurrenceStore', () => ({
  useOccurrences: () => ({ data: [], loaded: true, loading: false, error: null, refetch() {} }),
  resetOccurrences() {},
}))

const before = makeListSummary({ id: 'list-1', dashboard_id: 'dash-1', name: 'Before' })
const after = { ...before, name: 'After' }
const item = makeListItem({ id: 'item-1', list_id: 'list-1' })

beforeEach(() => {
  for (const mock of Object.values(api)) mock.mockReset()
  lists.__resetListDataForTests()
  resetAgendaData()
  signIn()
  api.apiCreateList.mockResolvedValue(before)
  api.apiRestoreList.mockResolvedValue(before)
  api.apiUpdateList.mockResolvedValue(after)
  api.apiCreateItem.mockResolvedValue(item)
  api.apiUpdateItem.mockResolvedValue(item)
})

// An item delete is sent when its Undo toast lapses, not when it is asked for.
async function deleteAndLapse(listId: string, itemId: string): Promise<void> {
  lists.__seedListDetailForTests(listId, makeListDetail({ id: listId, itemIds: [itemId] }))
  lists.deleteListItem(listId, itemId)
  vi.mocked(toast.success).mock.calls.at(-1)?.[1]?.onExpire?.()
  await vi.waitFor(() => expect(api.apiDeleteItem).toHaveBeenCalledTimes(1))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

// Someone else's change starts a reload, which then answers before our own write is saved.
const foreignChange = (listId: string) =>
  act(() =>
    lists.handleListResourceEvent(
      makeSseEvent({
        event_type: 'list.updated',
        entity_type: 'list',
        entity_id: listId,
        payload: { list_id: listId, dashboard_id: 'dash-1' },
      }),
    ),
  )

describe('our own list writes', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['create', () => lists.createList('Before', 'todo', 'dash-1')],
    ['rename', () => lists.updateListName('list-1', 'After')],
    ['delete', () => lists.deleteList('list-1', 'dash-1')],
    ['restore', () => lists.restoreList('list-1', 'dash-1')],
    ['item add', () => lists.addListItem('list-1', 'Milk')],
    ['item update', () => lists.updateListItem('list-1', 'item-1', { checked: true })],
    ['item delete', () => deleteAndLapse('list-1', 'item-1')],
    ['item reorder', () => lists.reorderListItems('list-1', ['item-1'])],
    ['list reorder', () => lists.reorderLists('dash-1', ['list-1'])],
  ])('mark a batch still out as old after a %s, without another request', async (_, write) => {
    const batch = deferred<ListDetail[]>()
    api.apiGetListDetails.mockReturnValueOnce(batch.promise)
    const read = fetchDashboardLists('dash-1')

    await write()
    batch.resolve([])

    expect((await read).overtaken).toBe(true)
    expect(api.apiGetListDetails).toHaveBeenCalledTimes(1)
  })

  it('keep a rename that lands while the batch loads the lists', async () => {
    const batch = deferred<ListDetail[]>()
    api.apiGetListDetails
      .mockReturnValueOnce(batch.promise)
      .mockResolvedValueOnce([{ ...after, items: [] }])
    const { result } = renderHook(() => lists.useListSummaries('dash-1', { withItems: true }))

    await act(() => lists.updateListName('list-1', 'After'))
    await act(async () => batch.resolve([{ ...before, items: [] }]))

    await vi.waitFor(() => expect(result.current.data?.[0]?.name).toBe('After'))
    expect(api.apiGetListDetails).toHaveBeenCalledTimes(2)
  })

  it('never show the answer a write overtook', async () => {
    const older = deferred<ListSummary[]>()
    const newer = deferred<ListSummary[]>()
    api.apiGetLists.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise)
    const { result } = renderHook(() => lists.useListSummaries('dash-1'))

    await act(() => lists.deleteList('list-1', 'dash-1'))
    await act(async () => older.resolve([before]))

    expect(result.current.data).toBeNull()
    await act(async () => newer.resolve([]))
    expect(result.current.data).toEqual([])
  })

  it('leave an agenda load alone when checking an item that has no due date', async () => {
    const batch = deferred<ListDetail[]>()
    const undated = { ...item, due_date: null }
    lists.__seedListDetailForTests('list-1', { ...before, items: [undated] })
    api.apiUpdateItem.mockResolvedValue({ ...undated, checked: true })
    api.apiGetListDetails.mockReturnValueOnce(batch.promise).mockResolvedValue([])
    const { result } = renderHook(() => useAgendaItems('dash-1'))

    await act(() => lists.updateListItem('list-1', 'item-1', { checked: true }))
    await act(async () => batch.resolve([]))

    await vi.waitFor(() => expect(result.current.data).toEqual([]))
    expect(api.apiGetListDetails).toHaveBeenCalledTimes(1)
  })

  it('take an item off the agenda when its due date is cleared', async () => {
    const dated = { ...item, due_date: '2026-01-05' }
    lists.__seedListDetailForTests('list-1', { ...before, items: [dated] })
    api.apiUpdateItem.mockResolvedValue({ ...dated, due_date: null })
    api.apiGetListDetails.mockResolvedValue([{ ...before, items: [dated] }])
    const { result } = renderHook(() => useAgendaItems('dash-1'))
    await vi.waitFor(() => expect(result.current.data).toHaveLength(1))

    await act(() => lists.updateListItem('list-1', 'item-1', { due_date: null }))

    expect(result.current.data).toEqual([])
  })

  it("leave another dashboard's agenda load alone on a delete", async () => {
    const batch = deferred<ListDetail[]>()
    api.apiGetListDetails.mockReturnValueOnce(batch.promise).mockResolvedValue([])
    const { result } = renderHook(() => useAgendaItems('dash-2'))

    await act(() => lists.deleteList('list-1', 'dash-1'))
    await act(async () => batch.resolve([]))

    await vi.waitFor(() => expect(result.current.data).toEqual([]))
    expect(api.apiGetListDetails).toHaveBeenCalledTimes(1)
  })

  it('not add an item twice when a reload already brought it in', async () => {
    api.apiGetList
      .mockResolvedValueOnce(makeListDetail({ id: 'list-1', items: [] }))
      .mockResolvedValue(makeListDetail({ id: 'list-1', items: [item] }))
    const created = deferred<typeof item>()
    api.apiCreateItem.mockReturnValue(created.promise)
    const { result } = renderHook(() => lists.useListDetail('list-1'))
    await vi.waitFor(() => expect(result.current.data).not.toBeNull())

    let added!: Promise<void>
    act(() => {
      added = lists.addListItem('list-1', 'Milk')
    })
    foreignChange('list-1')
    await vi.waitFor(() => expect(result.current.data?.items).toHaveLength(1))
    await act(async () => {
      created.resolve(item)
      await added
    })

    expect(result.current.data?.items).toHaveLength(1)
    expect(result.current.data?.item_count).toBe(1)
  })

  it.each([
    // An item change without values reloads the list, not the sidebar.
    ['list', 'list.item.checked', 'list_item', [item], 0],
    ['sidebar', 'list.updated', 'list', [], 1],
  ] as const)(
    'count an added item once when only the %s reload already has it',
    async (_, eventType, entityType, reloadedItems, reloadedCount) => {
      const listWith = (items: (typeof item)[]) =>
        makeListDetail({ id: 'list-1', dashboard_id: 'dash-1', items })
      // First load, the reload racing the add, then the server's state once the add is saved.
      api.apiGetLists
        .mockResolvedValueOnce([{ ...before, item_count: 0 }])
        .mockResolvedValueOnce([{ ...before, item_count: reloadedCount }])
        .mockResolvedValue([{ ...before, item_count: 1 }])
      api.apiGetList
        .mockResolvedValueOnce(listWith([]))
        .mockResolvedValueOnce(listWith([...reloadedItems]))
        .mockResolvedValue(listWith([item]))
      const created = deferred<typeof item>()
      api.apiCreateItem.mockReturnValue(created.promise)
      const summaries = renderHook(() => lists.useListSummaries('dash-1'))
      const detail = renderHook(() => lists.useListDetail('list-1'))
      await vi.waitFor(() => expect(summaries.result.current.data).not.toBeNull())
      await vi.waitFor(() => expect(detail.result.current.data).not.toBeNull())

      let added!: Promise<void>
      act(() => {
        added = lists.addListItem('list-1', 'Milk')
      })
      act(() =>
        lists.handleListResourceEvent(
          makeSseEvent({
            event_type: eventType,
            entity_type: entityType,
            entity_id: entityType === 'list' ? 'list-1' : 'other-item',
            payload: { list_id: 'list-1', dashboard_id: 'dash-1' },
          }),
        ),
      )
      // Background reloads never show loading, so wait for the requests and let them answer.
      await vi.waitFor(() => expect(api.apiGetList).toHaveBeenCalledTimes(2))
      await act(async () => {})
      await act(async () => {
        created.resolve(item)
        await added
      })

      expect(detail.result.current.data?.items).toHaveLength(1)
      expect(summaries.result.current.data?.[0].item_count).toBe(1)
      expect(api.apiGetList).toHaveBeenCalledTimes(2)
      expect(api.apiGetLists).toHaveBeenCalledTimes(1 + reloadedCount)
    },
  )
})

const reorderTargets = [
  {
    name: 'list',
    read: api.apiGetLists,
    save: api.apiReorderLists,
    held: (ids: string[]) => ids.map((id) => makeListSummary({ id, dashboard_id: 'dash-1' })),
    show: () => {
      const { result } = renderHook(() => lists.useListSummaries('dash-1'))
      return () => result.current.data?.map((list) => list.id)
    },
    reorder: (ids: string[]) => lists.reorderLists('dash-1', ids),
    theirs: (ids: string[]) =>
      makeSseEvent({
        event_type: 'list.reordered',
        entity_type: 'dashboard',
        payload: { dashboard_id: 'dash-1', list_ids: ids },
      }),
  },
  {
    name: 'item',
    read: api.apiGetList,
    save: api.apiReorderItems,
    held: (ids: string[]) => makeListDetail({ id: 'list-1', itemIds: ids }),
    show: () => {
      const { result } = renderHook(() => lists.useListDetail('list-1'))
      return () => result.current.data?.items.map((i) => i.id)
    },
    reorder: (ids: string[]) => lists.reorderListItems('list-1', ids),
    theirs: (ids: string[]) =>
      makeSseEvent({
        event_type: 'list.item.reordered',
        entity_type: 'list',
        entity_id: 'list-1',
        payload: { list_id: 'list-1', dashboard_id: 'dash-1', item_ids: ids },
      }),
  },
]

describe.each(reorderTargets)('our own $name reorder', (target) => {
  async function load(ids: string[], reload?: Promise<unknown>) {
    target.read.mockResolvedValue(target.held(ids))
    if (reload) target.read.mockResolvedValueOnce(target.held(ids)).mockReturnValueOnce(reload)
    const order = target.show()
    await vi.waitFor(() => expect(order()).toBeDefined())
    return order
  }

  function begin(ids: string[]) {
    let saved!: Promise<void>
    act(() => {
      saved = target.reorder(ids)
    })
    return saved
  }

  it('stays when a reload answers before it is saved', async () => {
    const reload = deferred<unknown>()
    const save = deferred<void>()
    target.save.mockReturnValue(save.promise)
    const order = await load(['a', 'b'], reload.promise)

    foreignChange('list-1')
    const saved = begin(['b', 'a'])
    await act(async () => reload.resolve(target.held(['a', 'b'])))
    await act(async () => {
      save.resolve()
      await saved
    })

    expect(order()).toEqual(['b', 'a'])
  })

  it("gives way to someone else's that arrives before it is saved", async () => {
    const save = deferred<void>()
    target.save.mockReturnValue(save.promise)
    const order = await load(['a', 'b', 'c'])

    const saved = begin(['c', 'a', 'b'])
    act(() => lists.handleListResourceEvent(target.theirs(['b', 'c', 'a'])))
    await act(async () => {
      save.resolve()
      await saved
    })

    expect(order()).toEqual(['b', 'c', 'a'])
  })

  it('stays dragged straight back when the first save answers last', async () => {
    const first = deferred<void>()
    const second = deferred<void>()
    target.save.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const order = await load(['a', 'b'])

    const saves = Promise.all([begin(['b', 'a']), begin(['a', 'b'])])
    await act(async () => {
      second.resolve()
      first.resolve()
      await saves
    })

    expect(order()).toEqual(['a', 'b'])
  })
})
