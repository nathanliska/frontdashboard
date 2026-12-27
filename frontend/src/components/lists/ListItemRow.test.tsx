// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeListItem } from '../../test/fixtures'
import { ListItemRow } from './ListItemRow'

function renderRow(item = makeListItem({ text: 'Buy milk' }), overrides = {}) {
  const handlers = {
    onToggleChecked: vi.fn().mockResolvedValue(undefined),
    onRename: vi.fn().mockResolvedValue(undefined),
    onSetDueDate: vi.fn().mockResolvedValue(undefined),
    onDelete: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
  render(
    <ul>
      <ListItemRow item={item} {...handlers} />
    </ul>,
  )
  return handlers
}

it('keeps focus in the editor when the actions menu closes', async () => {
  const handlers = renderRow()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Buy milk' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit item' }))
  expect(screen.getByLabelText('Item text')).toHaveFocus()
  expect(handlers.onRename).not.toHaveBeenCalled()
})

it('moves focus to Cancel when confirming a delete, and back to the menu after', async () => {
  renderRow()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Buy milk' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete item' }))
  // The menu hands focus back on a timer, so check once that has run.
  await new Promise((resolve) => setTimeout(resolve, 10))
  const cancel = screen.getByRole('button', { name: 'Cancel delete item' })
  expect(cancel).toHaveFocus()
  fireEvent.click(cancel)
  expect(screen.getByRole('button', { name: 'Actions for Buy milk' })).toHaveFocus()
})

describe('ListItemRow long text', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([
    { lines: 'exactly four lines', scrollHeight: 80, offered: 0 },
    { lines: 'a fifth line', scrollHeight: 100, offered: 1 },
  ])('offers Show more $offered times for $lines', ({ scrollHeight, offered }) => {
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(80)
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(scrollHeight)
    vi.stubGlobal(
      'ResizeObserver',
      class {
        callback: () => void
        constructor(callback: () => void) {
          this.callback = callback
        }
        observe() {
          this.callback()
        }
        disconnect() {}
      },
    )
    const handlers = renderRow()
    expect(screen.queryAllByRole('button', { name: 'Show more' })).toHaveLength(offered)
    if (!offered) return

    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(screen.getByRole('button', { name: 'Show less' })).toBeVisible()
    // Reading an item is not ticking it off.
    expect(handlers.onToggleChecked).not.toHaveBeenCalled()
  })
})

describe('ListItemRow due dates', () => {
  it('offers a way to set a due date when the item has none', () => {
    renderRow()
    expect(screen.getByRole('button', { name: 'Set due date' })).toBeInTheDocument()
  })

  it('sends the picked day as a bare YYYY-MM-DD string', async () => {
    // The backend column is a DATE and the agenda compares it as a string, so a timestamp here
    // would break the TODAY/OVERDUE split.
    const handlers = renderRow()

    fireEvent.click(screen.getByRole('button', { name: 'Set due date' }))
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-08-04' } })

    expect(handlers.onSetDueDate).toHaveBeenCalledWith('item-1', '2026-08-04')
  })

  it('clearing the input sends null rather than an empty string', async () => {
    const handlers = renderRow(makeListItem({ due_date: '2026-08-04' }))

    fireEvent.click(screen.getByRole('button', { name: /Change due date/ }))
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '' } })

    // An empty string would fail contract validation; null is what clears the column.
    expect(handlers.onSetDueDate).toHaveBeenCalledWith('item-1', null)
  })

  it('shows an existing due date without shifting it a day', () => {
    // `new Date('2026-08-04')` is UTC midnight, which renders as 3 Aug anywhere west of
    // Greenwich. The value is a calendar day and has to display as the day that was picked.
    renderRow(makeListItem({ due_date: '2026-08-04' }))
    expect(screen.getByRole('button', { name: /Change due date/ })).toHaveTextContent('Aug 4')
  })

  it('does not flag a checked item as overdue', () => {
    // A done item with a past date needs no attention, so it must not be styled as outstanding.
    renderRow(makeListItem({ due_date: '2020-01-01', checked: true }))
    const badge = screen.getByRole('button', { name: /Change due date/ })
    expect(badge.className).not.toContain('text-red-400')
  })

  it('flags an unchecked past-due item as overdue', () => {
    renderRow(makeListItem({ due_date: '2020-01-01', checked: false }))
    const badge = screen.getByRole('button', { name: /Change due date/ })
    expect(badge.className).toContain('text-red-400')
  })

  it('the date control is reachable without disturbing the text editor', () => {
    // The text input saves on blur. If the picker lived inside the editor, clicking it would
    // submit the rename and unmount the picker before a date could be chosen.
    const handlers = renderRow()

    fireEvent.click(screen.getByRole('button', { name: 'Set due date' }))

    expect(screen.getByLabelText('Due date')).toBeInTheDocument()
    expect(handlers.onRename).not.toHaveBeenCalled()
  })
})
