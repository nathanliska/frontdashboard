// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import type { ListDetail } from '../api/lists'
import { stubDashboardStore } from '../test/dashboard-store'
import {
  makeDashboardSummary,
  makeListDetail,
  makeListItem,
  makeListSummary,
} from '../test/fixtures'
import { capturedOnReorder } from '../test/sortable-list'
import { ListDetailPage } from './ListDetailPage'

const {
  addListItem,
  deleteListItem,
  reorderListItems,
  updateListItem,
  updateListName,
  mockedUseListDetail,
  sortableListSpy,
  refetch,
  toastError,
} = vi.hoisted(() => ({
  addListItem: vi.fn(),
  deleteListItem: vi.fn(),
  reorderListItems: vi.fn(),
  updateListItem: vi.fn(),
  updateListName: vi.fn(),
  mockedUseListDetail: vi.fn(),
  sortableListSpy: vi.fn(),
  refetch: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('../stores/toast', async () =>
  (await import('../test/toast')).toastMock({ error: toastError }),
)

vi.mock('../resources/listData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../resources/listData')>()),
  addListItem,
  deleteListItem,
  reorderListItems,
  updateListItem,
  updateListName,
  useListDetail: (listId: string) => mockedUseListDetail(listId),
}))

vi.mock('../components/lists/SortableList', async () => {
  const { sortableListMock } = await import('../test/sortable-list')
  return sortableListMock(sortableListSpy)
})

function showDetail(data: ListDetail, options: { refetch?: Mock } = {}) {
  mockedUseListDetail.mockReturnValue({
    data,
    loading: false,
    error: null,
    refetch: options.refetch ?? vi.fn(),
  })
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/lists/list-1']}>
      <Routes>
        <Route path="/lists/:listId" element={<ListDetailPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  stubDashboardStore({ summaries: [makeDashboardSummary({ id: 'dash-1', name: 'Home' })] })
})

function makeDetail() {
  return makeListDetail({
    items: [
      makeListItem({ id: 'item-bread', text: 'Bread', sort_order: 0 }),
      makeListItem({ id: 'item-milk', text: 'Milk', sort_order: 1, checked: true }),
      makeListItem({ id: 'item-eggs', text: 'Eggs', sort_order: 2 }),
    ],
  })
}

describe('ListDetailPage checked pile', () => {
  beforeEach(() => {
    showDetail(makeDetail())
  })

  it('sinks checked items into a collapsed pile by default', () => {
    renderPage()
    const pileToggle = screen.getByRole('button', { name: 'Checked (1)' })
    expect(pileToggle).toHaveAttribute('aria-expanded', 'false')
    // Collapsed pile hides the row; the active zone keeps only unchecked items.
    expect(screen.queryByText('Milk')).not.toBeInTheDocument()
    expect(screen.getByText('Bread')).toBeInTheDocument()
    expect(screen.getByText('Eggs')).toBeInTheDocument()
  })

  it('expands the pile on demand and unchecks from it', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Checked (1)' }))
    const pile = screen.getByRole('region', { name: 'Checked items' })
    fireEvent.click(within(pile).getByRole('button', { name: 'Uncheck' }))
    expect(updateListItem).toHaveBeenCalledWith('list-1', 'item-milk', { checked: false })
  })

  // A row is flush left when nothing precedes its checkbox; the handle sits at the far end.
  const startsWithCheckbox = (row: Element | null) =>
    row?.firstElementChild?.getAttribute('aria-label')?.match(/^(Check|Uncheck)$/) != null

  it('starts every row with its checkbox, whether it can be dragged or not', () => {
    const { container } = renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Checked (1)' }))
    expect(screen.getAllByRole('button', { name: 'Reorder item' })).toHaveLength(2)
    for (const id of ['item-bread', 'item-eggs', 'item-milk']) {
      expect(startsWithCheckbox(container.querySelector(`[data-item-id="${id}"]`))).toBe(true)
    }
    expect(
      container.querySelector('[data-item-id="item-bread"]')?.lastElementChild,
    ).toHaveAccessibleName('Reorder item')
    // The pile row can't be dragged, so a spacer holds the handle's place at the end.
    expect(container.querySelector('[data-item-id="item-milk"]')?.lastElementChild?.tagName).toBe(
      'SPAN',
    )
  })

  it('starts a one-item list, which has nothing to sort, with its checkbox too', () => {
    showDetail(makeListDetail({ items: [makeListItem({ id: 'item-bread', text: 'Bread' })] }))
    const { container } = renderPage()
    expect(screen.queryByRole('button', { name: 'Reorder item' })).not.toBeInTheDocument()
    expect(startsWithCheckbox(container.querySelector('[data-item-id="item-bread"]'))).toBe(true)
  })

  it('renders checked items in place when the pile is toggled off, and remembers it', () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Sink checked items into a pile' }))
    expect(screen.getByText('Milk')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Checked (1)' })).not.toBeInTheDocument()
    expect(window.localStorage.getItem('listPile:list-1')).toBe('0')
  })

  it('re-reads the new list’s pile preference when only the route param changes', () => {
    // The route element is never remounted across :listId changes, so the preference must
    // come from a subscription keyed on listId, not from mount-time state.
    mockedUseListDetail.mockImplementation((listId: string) => ({
      data:
        listId === 'list-2'
          ? {
              ...makeListSummary({ id: 'list-2', name: 'Second', item_count: 1 }),
              items: [
                makeListItem({
                  id: 'item-2',
                  list_id: 'list-2',
                  text: 'Cheese',
                  checked: true,
                }),
              ],
            }
          : makeDetail(),
      loading: false,
      error: null,
      refetch: vi.fn(),
    }))
    render(
      <MemoryRouter initialEntries={['/lists/list-1']}>
        <Link to="/lists/list-2">next-list</Link>
        <Routes>
          <Route path="/lists/:listId" element={<ListDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )

    // Turn the pile off for list 1 only.
    fireEvent.click(screen.getByRole('button', { name: 'Sink checked items into a pile' }))
    expect(screen.queryByRole('button', { name: 'Checked (1)' })).not.toBeInTheDocument()

    // List 2 keeps its own (default-on) preference rather than inheriting list 1's state.
    fireEvent.click(screen.getByText('next-list'))
    expect(screen.getByRole('button', { name: 'Checked (1)' })).toBeInTheDocument()
    expect(window.localStorage.getItem('listPile:list-2')).toBeNull()
  })

  it('restores a checked item from the add box instead of duplicating it', () => {
    renderPage()
    const input = screen.getByRole('combobox', { name: 'Add item' })
    fireEvent.change(input, { target: { value: 'milk' } })
    fireEvent.submit(input)
    expect(updateListItem).toHaveBeenCalledWith('list-1', 'item-milk', { checked: false })
    expect(addListItem).not.toHaveBeenCalled()
  })
})

describe('ListDetailPage deleting an item', () => {
  it('hands focus to the next row once the deleted one, and its open menu, are gone', async () => {
    const detail = makeDetail()
    showDetail(detail)
    deleteListItem.mockImplementation(() =>
      showDetail({ ...detail, items: detail.items.filter((item) => item.id !== 'item-bread') }),
    )
    renderPage()

    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Bread' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete item' }))
    // The menu hands focus back on a timer, so check once that has run.
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)))

    expect(deleteListItem).toHaveBeenCalledWith('list-1', 'item-bread')
    expect(screen.queryByText('Bread')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Actions for Eggs' })).toHaveFocus()
  })
})

describe('ListDetailPage renaming an item', () => {
  it('treats clearing the text as backing out, with no error toast', async () => {
    showDetail(makeDetail())
    renderPage()

    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Bread' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit item' }))
    const input = await screen.findByLabelText('Item text')
    fireEvent.change(input, { target: { value: '   ' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(await screen.findByText('Bread')).toBeInTheDocument()
    expect(updateListItem).not.toHaveBeenCalled()
    expect(toastError).not.toHaveBeenCalled()
  })
})

describe('ListDetailPage item reordering', () => {
  // Reordering is offered only when it can actually do something: an editable list with enough
  // items to have an order worth changing.
  it.each([
    { name: 'an editable list with three items', detail: {}, handles: 3, disabled: false },
    { name: 'a single-item list', detail: { itemIds: ['a'] }, handles: 0, disabled: true },
  ])('renders $handles drag handles for $name', ({ detail, handles, disabled }) => {
    showDetail(makeListDetail({ itemIds: ['a', 'b', 'c'], ...detail }))

    renderPage()

    expect(screen.queryAllByLabelText('Reorder item')).toHaveLength(handles)
    expect(sortableListSpy).toHaveBeenCalledWith(disabled, expect.any(Function))
  })

  it('wires the SortableList onReorder callback to reorderListItems(listId, orderedIds)', () => {
    showDetail(makeListDetail({ itemIds: ['a', 'b', 'c'] }))
    renderPage()

    capturedOnReorder(sortableListSpy)(['b', 'a', 'c'])

    expect(reorderListItems).toHaveBeenCalledWith('list-1', ['b', 'a', 'c'])
  })

  describe('with the checked pile on', () => {
    function withPile() {
      showDetail(
        makeListDetail({
          items: [
            makeListItem({ id: 'bread', sort_order: 0 }),
            makeListItem({ id: 'milk', sort_order: 1, checked: true }),
            makeListItem({ id: 'eggs', sort_order: 2 }),
            makeListItem({ id: 'rice', sort_order: 3 }),
          ],
        }),
        { refetch },
      )
      renderPage()
    }

    it('submits the full set, holding checked items at their stored positions', () => {
      withPile()
      capturedOnReorder(sortableListSpy)(['rice', 'bread', 'eggs'])
      expect(reorderListItems).toHaveBeenCalledWith('list-1', ['rice', 'milk', 'bread', 'eggs'])
    })

    it('resyncs instead of submitting when the list changed under the drag', () => {
      withPile()
      // "milk" was active when the drag started and is checked by the time it drops, so the
      // merge cannot place it. The nearest valid set is the stored order — a 204 that would
      // throw the drop away without saying so.
      capturedOnReorder(sortableListSpy)(['rice', 'milk', 'bread', 'eggs'])
      expect(reorderListItems).not.toHaveBeenCalled()
      expect(toastError).toHaveBeenCalledWith('Could not save order — refreshed.')
      expect(refetch).toHaveBeenCalled()
    })
  })
})

describe('ListDetailPage without edit access', () => {
  // What a viewer may still press: the way back, and the two per-device display toggles.
  const VIEWER_BUTTONS = ['Back to lists', 'Sink checked items into a pile', 'Checked (1)']
  const enabledButtonNames = () =>
    screen
      .getAllByRole<HTMLButtonElement>('button')
      .filter((button) => !button.disabled)
      .map((button) => button.getAttribute('aria-label') ?? button.textContent)

  it('shows a viewer the list with nothing that writes, and its text checks nothing', () => {
    stubDashboardStore({
      summaries: [makeDashboardSummary({ id: 'dash-1', name: 'Home', can_edit: false })],
    })
    showDetail(makeDetail())
    renderPage()
    fireEvent.click(screen.getByText('Bread'))
    expect(updateListItem).not.toHaveBeenCalled()
    expect(enabledButtonNames()).toEqual(VIEWER_BUTTONS)
    expect(screen.queryByRole('combobox', { name: 'Add item' })).not.toBeInTheDocument()
    expect(screen.getByText('View only')).toBeInTheDocument()
  })
})
