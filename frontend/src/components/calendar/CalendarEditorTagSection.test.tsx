// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handleCalendarTagResourceEvent, resetCalendarTags } from '../../resources/calendarTags'
import { useConfirmStore } from '../../stores/confirm'
import { CalendarEditorDialog } from './CalendarEditorDialog'
import { CalendarEditorTagSection } from './CalendarEditorTagSection'

const api = vi.hoisted(() => ({
  apiCreateTag: vi.fn(),
  apiDeleteTag: vi.fn(),
  apiListTags: vi.fn(),
  apiUpdateTag: vi.fn(),
}))
vi.mock('../../api/calendar', () => api)

const BILLS = { id: 'tag-1', name: 'Bills', color: 'red' }

const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault())

function Harness({ initial = null }: { initial?: string | null }) {
  const [selected, setSelected] = useState(initial)
  return (
    <form onSubmit={onSubmit}>
      <CalendarEditorTagSection dashboardId="d1" selected={selected} onChange={setSelected} />
      <output>{selected ?? 'untagged'}</output>
      <button type="submit">Save event</button>
    </form>
  )
}

const trigger = (name: string | RegExp = /^Tag: /) => screen.findByRole('button', { name })

/** Open the tag menu and choose an entry, as `menuitem` for the two that are not tags. */
async function choose(name: string, role: 'menuitemradio' | 'menuitem' = 'menuitemradio') {
  fireEvent.pointerDown(await trigger())
  fireEvent.click(await screen.findByRole(role, { name }))
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
}

describe('CalendarEditorTagSection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetCalendarTags()
    api.apiListTags.mockResolvedValue([BILLS])
  })

  it('picks a tag from the menu, and No tag clears it', async () => {
    render(<Harness />)
    await choose('Bills')
    expect(screen.getByRole('status')).toHaveTextContent('tag-1')
    expect(await trigger('Tag: Bills')).toHaveFocus()

    await choose('No tag')
    expect(screen.getByRole('status')).toHaveTextContent('untagged')
    expect(await trigger('Tag: No tag')).toBeInTheDocument()
  })

  it('creates a tag from Enter without submitting the event, in a color not yet used', async () => {
    api.apiCreateTag
      .mockRejectedValueOnce(new Error('This dashboard already has a tag with that name'))
      .mockResolvedValueOnce({ id: 'tag-2', name: 'Chores', color: 'orange' })
    render(<Harness />)
    await choose('New tag', 'menuitem')
    const name = await screen.findByRole('textbox', { name: 'Tag name' })

    fireEvent.change(name, { target: { value: 'bills' } })
    fireEvent.keyDown(name, { key: 'Enter' })
    expect(await screen.findByRole('alert')).toHaveTextContent('already has a tag')
    expect(name).toHaveAccessibleDescription(/already has a tag/)

    fireEvent.change(name, { target: { value: ' Chores ' } })
    // jsdom never submits from a key, so the canceled default is what proves the browser won't.
    expect(fireEvent.keyDown(name, { key: 'Enter' })).toBe(false)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('tag-2'))
    expect(api.apiCreateTag).toHaveBeenLastCalledWith({
      dashboard_id: 'd1',
      name: 'Chores',
      color: 'orange',
    })
  })

  it('holds the event back while a typed tag is not added, until Escape cancels just the tag', async () => {
    const onClose = vi.fn()
    render(
      <CalendarEditorDialog title="Edit event" onClose={onClose}>
        <Harness />
      </CalendarEditorDialog>,
    )
    await choose('New tag', 'menuitem')
    const name = await screen.findByRole('textbox', { name: 'Tag name' })
    expect(name).toHaveFocus()
    fireEvent.change(name, { target: { value: 'Chores' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save event' }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(name).toHaveAccessibleDescription(/Add the new tag, or cancel it/)
    expect(name).toHaveFocus()

    fireEvent.keyDown(name, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
    expect(await trigger()).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Save event' }))
    expect(onSubmit).toHaveBeenCalledOnce()
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('clears the pick when its tag is deleted from the list', async () => {
    api.apiDeleteTag.mockResolvedValue(undefined)
    render(<Harness initial="tag-1" />)
    await choose('Edit tags', 'menuitem')
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Bills' }))
    await waitFor(() => expect(useConfirmStore.getState().open).toBe(true))
    useConfirmStore.getState()._accept()

    const dialog = screen.getByRole('dialog', { name: 'Edit tags' })
    expect(await within(dialog).findByText('No tags left.')).toBeInTheDocument()
    expect(screen.getByRole('status', { hidden: true })).toHaveTextContent('untagged')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }))
    const tagMenu = await trigger('Tag: No tag')
    await waitFor(() => expect(tagMenu).toHaveFocus())
  })

  it("clears a pick someone else deletes, but never a tag its list hasn't heard of", async () => {
    const reread = () =>
      act(async () =>
        handleCalendarTagResourceEvent({
          event_id: 1,
          event_type: 'calendar.tag.deleted',
          entity_type: 'calendar_tag',
          entity_id: 'tag-1',
          entity_version: 1,
          actor_id: 'user-2',
          actor_display_name: 'Sam',
          payload: { dashboard_id: 'd1' },
          created_at: '2026-04-05T00:00:00Z',
        }),
      )
    const { unmount } = render(<Harness initial="tag-unheard-of" />)
    await trigger()
    await reread()
    expect(screen.getByRole('status')).toHaveTextContent('tag-unheard-of')
    unmount()

    render(<Harness />)
    await choose('Bills')
    api.apiListTags.mockResolvedValue([])
    await reread()
    expect(await trigger('Tag: No tag')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('untagged')
  })

  it('keeps a refused rename open with the reason on its field', async () => {
    api.apiUpdateTag.mockRejectedValue(new Error('This dashboard already has a tag with that name'))
    render(<Harness />)
    await choose('Edit tags', 'menuitem')
    fireEvent.click(await screen.findByRole('button', { name: 'Rename Bills' }))
    const name = screen.getByRole('textbox', { name: 'Tag name' })
    fireEvent.change(name, { target: { value: 'Chores' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(name).toHaveAccessibleDescription(/already has a tag/))
    expect(name).toHaveValue('Chores')

    fireEvent.keyDown(name, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Rename Bills' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
