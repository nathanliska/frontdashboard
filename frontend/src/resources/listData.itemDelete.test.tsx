// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { toast } from '../stores/toast'
import { deferred, makeListDetail, makeListSummary } from '../test/fixtures'
import { signIn } from '../test/signIn'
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

const groceries = () =>
  makeListDetail({ id: 'list-1', dashboard_id: 'dash-1', itemIds: ['bread', 'milk', 'eggs'] })

function shownIds(): string[] | undefined {
  const { result } = renderHook(() => lists.useListDetail('list-1'))
  return result.current.data?.items.map((item) => item.id)
}

/** The Undo toast the last delete raised: its action and its lapse are the two ways out. */
function undoToast() {
  const [message, action] = vi.mocked(toast.success).mock.calls.at(-1) ?? []
  return { message, undo: () => action?.onAction(), lapse: () => action?.onExpire?.() }
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

beforeEach(() => {
  for (const mock of Object.values(api)) mock.mockReset()
  vi.mocked(toast.success).mockReset().mockReturnValue(7)
  vi.mocked(toast.dismiss).mockReset()
  vi.mocked(toast.error).mockReset()
  lists.__resetListDataForTests()
  signIn()
  lists.__seedListDetailForTests('list-1', groceries())
  lists.__seedListSummariesForTests('dash-1', [makeListSummary({ id: 'list-1', item_count: 3 })])
})

describe('deleting an item', () => {
  it('hides it at once and sends the DELETE only when the Undo toast lapses', async () => {
    act(() => lists.deleteListItem('list-1', 'milk'))

    expect(shownIds()).toEqual(['bread', 'eggs'])
    expect(undoToast().message).toBe('Deleted "MILK"')
    expect(api.apiDeleteItem).not.toHaveBeenCalled()

    undoToast().lapse()
    await settle()
    expect(api.apiDeleteItem).toHaveBeenCalledExactlyOnceWith('list-1', 'milk')
  })

  it('puts it back where it sat on Undo, without a request', async () => {
    act(() => lists.deleteListItem('list-1', 'milk'))
    act(() => undoToast().undo())

    expect(shownIds()).toEqual(['bread', 'milk', 'eggs'])
    // A lapse arriving after the Undo has nothing left to send.
    undoToast().lapse()
    await settle()
    expect(api.apiDeleteItem).not.toHaveBeenCalled()
  })

  it('keeps it hidden from a reload inside the window, counts included', async () => {
    api.apiGetList.mockResolvedValue(groceries())
    act(() => lists.deleteListItem('list-1', 'milk'))

    const { result } = renderHook(() => lists.useListDetail('list-1'))
    await act(() => result.current.refetch())
    api.apiGetListDetails.mockResolvedValue([groceries()])
    const batch = await fetchDashboardLists('dash-1')
    api.apiGetLists.mockResolvedValue([makeListSummary({ id: 'list-1', item_count: 3 })])
    const sidebar = renderHook(() => lists.useListSummaries('dash-1')).result
    await act(() => sidebar.current.refetch())

    expect(result.current.data?.items.map((item) => item.id)).toEqual(['bread', 'eggs'])
    expect(result.current.data?.item_count).toBe(2)
    expect(batch.lists[0].items.map((item) => item.id)).toEqual(['bread', 'eggs'])
    expect(sidebar.current.data?.[0].item_count).toBe(2)
  })

  it('puts back two items deleted together each in its own seat', () => {
    act(() => lists.deleteListItem('list-1', 'bread'))
    const bread = undoToast()
    act(() => lists.deleteListItem('list-1', 'milk'))
    const milk = undoToast()

    act(() => bread.undo())
    act(() => milk.undo())

    expect(shownIds()).toEqual(['bread', 'milk', 'eggs'])
  })

  it('keeps it hidden from a reload that answers while its DELETE is out', async () => {
    const sent = deferred<void>()
    api.apiDeleteItem.mockReturnValue(sent.promise)
    api.apiGetList.mockResolvedValue(groceries())
    act(() => lists.deleteListItem('list-1', 'milk'))
    undoToast().lapse()

    const { result } = renderHook(() => lists.useListDetail('list-1'))
    await act(() => result.current.refetch())
    await act(async () => sent.resolve())

    expect(result.current.data?.items.map((item) => item.id)).toEqual(['bread', 'eggs'])
  })

  it('sends a reorder inside the window with the item still in its seat', async () => {
    act(() => lists.deleteListItem('list-1', 'milk'))

    await act(() => lists.reorderListItems('list-1', ['eggs', 'bread']))

    // The server still holds it and refuses any order missing one of its items.
    expect(api.apiReorderItems).toHaveBeenCalledWith('list-1', ['eggs', 'milk', 'bread'])
    act(() => undoToast().undo())
    expect(shownIds()).toEqual(['eggs', 'milk', 'bread'])
  })

  it('puts it back and says so when the DELETE fails, but not when it was already gone', async () => {
    api.apiDeleteItem.mockRejectedValueOnce(new ApiError('Not found', 404))
    act(() => lists.deleteListItem('list-1', 'milk'))
    undoToast().lapse()
    await settle()
    expect(shownIds()).toEqual(['bread', 'eggs'])

    api.apiDeleteItem.mockRejectedValueOnce(new ApiError('Server error', 500))
    act(() => lists.deleteListItem('list-1', 'eggs'))
    undoToast().lapse()
    await settle()
    expect(shownIds()).toEqual(['bread', 'eggs'])
    expect(toast.error).toHaveBeenCalledWith('Couldn\'t delete "EGGS".')
  })

  it('sends it when the page is hidden, rather than losing it with the tab', async () => {
    act(() => lists.deleteListItem('list-1', 'milk'))
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')

    document.dispatchEvent(new Event('visibilitychange'))
    await settle()

    expect(api.apiDeleteItem).toHaveBeenCalledExactlyOnceWith('list-1', 'milk')
    expect(toast.dismiss).toHaveBeenCalledWith(7)
    hidden.mockRestore()
  })
})
