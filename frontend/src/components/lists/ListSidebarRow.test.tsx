// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ListSummary } from '../../api/lists'
import { ListSidebarRow } from './ListSidebarRow'

function makeList(
  overrides: Partial<ListSummary> = {},
): Pick<ListSummary, 'id' | 'name' | 'list_type' | 'item_count'> {
  return {
    id: 'a',
    name: 'A',
    list_type: 'todo',
    item_count: 0,
    ...overrides,
  }
}

describe('ListSidebarRow drag handle keyboard wiring', () => {
  it("invokes dnd-kit's onKeyDown activator AND suppresses row navigation on the same keydown", () => {
    const onKeyDown = vi.fn()
    const onSelect = vi.fn()

    render(
      <ListSidebarRow
        list={makeList()}
        selectedId={null}
        canEdit
        onSelect={onSelect}
        onRename={vi.fn()}
        onDelete={vi.fn()}
        sortable={{
          setNodeRef: () => {},
          setActivatorNodeRef: () => {},
          style: {},
          attributes: {},
          listeners: { onKeyDown },
          isDragging: false,
        }}
      />,
    )

    const handle = screen.getByLabelText('Reorder list')
    fireEvent.keyDown(handle, { key: ' ' })

    // dnd-kit's KeyboardSensor activator must still fire (keyboard drag pickup).
    expect(onKeyDown).toHaveBeenCalledTimes(1)
    // The row's own navigation handler must not fire for a keydown on the handle.
    expect(onSelect).not.toHaveBeenCalled()
  })
})

describe('ListSidebarRow layout', () => {
  it('puts the drag handle after the row actions, so the name never moves', () => {
    render(
      <ListSidebarRow
        list={makeList({ name: 'Groceries' })}
        selectedId={null}
        canEdit
        onSelect={vi.fn()}
        onRename={vi.fn()}
        onDelete={vi.fn()}
        sortable={{
          setNodeRef: () => {},
          setActivatorNodeRef: () => {},
          style: {},
          attributes: {},
          listeners: {},
          isDragging: false,
        }}
      />,
    )
    const name = screen.getByText('Groceries')
    expect(name.parentElement?.firstElementChild).toBe(name)
    const handle = screen.getByLabelText('Reorder list')
    expect(handle.parentElement?.lastElementChild).toBe(handle)
  })
})

describe('ListSidebarRow rename validation', () => {
  it('marks the input invalid and describes it, instead of leaving the page to toast', async () => {
    const onRename = vi.fn()
    render(
      <ListSidebarRow
        list={makeList({ name: 'Groceries' })}
        selectedId={null}
        canEdit
        onSelect={vi.fn()}
        onRename={onRename}
        onDelete={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByTitle('Edit name'))
    const input = screen.getByLabelText('Rename Groceries')
    fireEvent.change(input, { target: { value: '  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    // The rename never leaves the client, and the message is attached to the field.
    expect(onRename).not.toHaveBeenCalled()
    const message = screen.getByRole('alert')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAttribute('aria-describedby', message.id)
    expect(message).toHaveTextContent('List name cannot be empty.')

    // Typing clears it rather than making the user submit again to find out.
    fireEvent.change(input, { target: { value: 'Errands' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('ListSidebarRow move to trash', () => {
  it('confirms with labelled buttons that own their keys, and keeps focus on the way', () => {
    const onDelete = vi.fn()
    const onSelect = vi.fn()
    render(
      <ListSidebarRow
        list={makeList({ name: 'Groceries' })}
        selectedId={null}
        canEdit
        onSelect={onSelect}
        onRename={vi.fn()}
        onDelete={onDelete}
      />,
    )

    fireEvent.click(screen.getByTitle('Move to trash'))
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    expect(cancel).toHaveFocus()
    fireEvent.keyDown(cancel, { key: 'Enter' })
    expect(onSelect).not.toHaveBeenCalled()
    fireEvent.click(cancel)
    expect(screen.getByTitle('Move to trash')).toHaveFocus()

    fireEvent.click(screen.getByTitle('Move to trash'))
    fireEvent.click(screen.getByRole('button', { name: 'Move to trash' }))
    expect(onDelete).toHaveBeenCalledExactlyOnceWith('a')
  })
})
