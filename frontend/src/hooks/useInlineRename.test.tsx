// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useInlineRename } from './useInlineRename'

function Harness({ onSave }: { onSave: (name: string) => Promise<void> }) {
  const rename = useInlineRename({
    value: 'Groceries',
    errorId: 'name-error',
    emptyMessage: 'Name cannot be empty.',
    onSave,
  })
  if (!rename.editing) {
    return (
      <button type="button" onClick={rename.start}>
        Edit
      </button>
    )
  }
  return <input {...rename.inputProps} aria-label="Name" />
}

describe('useInlineRename', () => {
  it('cancels to the old name, and closes only once the save has succeeded', async () => {
    const onSave = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined)
    render(<Harness onSave={onSave} />)

    fireEvent.click(screen.getByText('Edit'))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Errands' } })
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Escape' })
    fireEvent.click(screen.getByText('Edit'))
    expect(screen.getByLabelText('Name')).toHaveValue('Groceries')
    expect(document.activeElement).toBe(screen.getByLabelText('Name'))

    // A failed save keeps the draft in front of the user, so they can retry.
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Errands' } })
    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Enter' })
    })
    expect(screen.getByLabelText('Name')).toHaveValue('Errands')

    await act(async () => {
      fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'Enter' })
    })
    expect(onSave).toHaveBeenLastCalledWith('Errands')
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument()
  })
})
