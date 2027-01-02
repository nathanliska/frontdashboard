// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ListItem } from '../api/lists'
import { __resetListDataForTests, __seedListDetailForTests } from '../resources/listData'
import { stubDashboardStore } from '../test/dashboard-store'
import { makeDashboardSummary, makeListDetail, makeListItem } from '../test/fixtures'
import { ListDetailPage } from './ListDetailPage'

const { apiUpdateItem, members } = vi.hoisted(() => ({
  apiUpdateItem: vi.fn(),
  members: { data: null as { user_id: string; display_name: string }[] | null, error: null },
}))

vi.mock('../api/lists', () => ({ apiUpdateItem }))
vi.mock('../resources/membersData', () => ({ useDashboardMembers: () => members }))

const nora = { user_id: 'nora', display_name: 'Nora' }
const lee = { user_id: 'lee', display_name: 'Lee' }
const kim = { user_id: 'kim', display_name: 'Kim' }

function open(item: Partial<ListItem> = {}, dashboard = {}) {
  const milk = makeListItem({ text: 'Milk', ...item })
  apiUpdateItem.mockImplementation(async (_list, _item, { assigned_to }) => ({
    ...milk,
    assigned_to,
    assignee: members.data?.find((member) => member.user_id === assigned_to) ?? null,
  }))
  stubDashboardStore({ summaries: [makeDashboardSummary({ is_shared: true, ...dashboard })] })
  __seedListDetailForTests('list-1', makeListDetail({ items: [milk] }))
  render(
    <MemoryRouter initialEntries={['/lists/list-1']}>
      <Link to="/lists/list-1">First</Link>
      <Link to="/lists/list-2">Second</Link>
      <Routes>
        <Route path="/lists/:listId" element={<ListDetailPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const menu = () => screen.getByRole('button', { name: 'Actions for Milk' })
const openMenu = () => fireEvent.keyDown(menu(), { key: 'Enter' })

beforeEach(() => {
  vi.clearAllMocks()
  __resetListDataForTests()
  members.data = [nora, lee]
})

afterEach(() => vi.useRealTimers())

it('assigns an item from its menu, and hands focus back to it', async () => {
  open()
  openMenu()
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Assign to…' }))
  const dialog = await screen.findByRole('dialog', { name: 'Assign to' })
  expect(within(dialog).getByRole('button', { name: 'Nobody' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  fireEvent.click(within(dialog).getByRole('button', { name: 'Lee' }))

  expect(await screen.findByRole('button', { name: 'Assigned to Lee. Change' })).toBeVisible()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(apiUpdateItem).toHaveBeenCalledExactlyOnceWith('list-1', 'item-1', { assigned_to: 'lee' })
  await waitFor(() => expect(menu()).toHaveFocus())
})

it('keeps the picker open when the save is refused', async () => {
  open()
  openMenu()
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Assign to…' }))
  apiUpdateItem.mockRejectedValue(new Error('offline'))
  const choice = await screen.findByRole('button', { name: 'Lee' })
  fireEvent.click(choice)
  await waitFor(() => expect(apiUpdateItem).toHaveBeenCalled())
  await waitFor(() => expect(choice).toBeEnabled())
  expect(screen.getByRole('dialog')).toBeVisible()
})

it('shows someone who left while the item is still theirs, and lets it be cleared', async () => {
  open({ assigned_to: 'kim', assignee: kim })
  fireEvent.click(screen.getByRole('button', { name: 'Assigned to Kim. Change' }))
  expect(await screen.findByRole('button', { name: 'Kim (former)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Nobody' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Assigned to/ })).toBeNull())
  expect(apiUpdateItem).toHaveBeenCalledWith('list-1', 'item-1', { assigned_to: null })
})

it('still lets an item be cleared once nobody else is on the dashboard', async () => {
  open({ assigned_to: 'kim', assignee: kim }, { is_shared: false })
  openMenu()
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Assign to…' }))
  expect(await screen.findByRole('button', { name: 'Nobody' })).toBeEnabled()
})

it('leaves focus alone when a save lands after the picker was dismissed', async () => {
  open({ assigned_to: 'nora', assignee: nora })
  let save = (_item: ListItem) => {}
  apiUpdateItem.mockReturnValue(new Promise<ListItem>((resolve) => (save = resolve)))
  fireEvent.click(screen.getByRole('button', { name: 'Assigned to Nora. Change' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Lee' }))
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  await waitFor(() => expect(menu()).toHaveFocus())
  const dot = screen.getByRole('button', { name: 'Assigned to Nora. Change' })
  dot.focus()

  await act(async () => save(makeListItem({ text: 'Milk', assigned_to: 'lee', assignee: lee })))

  expect(dot).toHaveAccessibleName('Assigned to Lee. Change')
  expect(dot).toHaveFocus()
})

it('does not reopen the picker on coming back from another list', async () => {
  open({ assigned_to: 'lee', assignee: lee })
  __seedListDetailForTests('list-2', makeListDetail({ id: 'list-2', items: [] }))
  fireEvent.click(screen.getByRole('button', { name: 'Assigned to Lee. Change' }))
  await screen.findByRole('dialog')
  fireEvent.click(screen.getByText('Second'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.click(screen.getByText('First'))
  expect(await screen.findByRole('button', { name: 'Assigned to Lee. Change' })).toBeVisible()
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('offers no one to assign to on a dashboard that is not shared', async () => {
  open({}, { is_shared: false })
  openMenu()
  await screen.findByRole('menuitem', { name: 'Edit item' })
  expect(screen.queryByRole('menuitem', { name: 'Assign to…' })).toBeNull()
})

it('shows a viewer who an item is for, with nothing to press', () => {
  open({ assigned_to: 'lee', assignee: lee }, { can_edit: false })
  expect(screen.getByRole('img', { name: 'For Lee' })).toBeVisible()
  expect(screen.queryByRole('button', { name: /^Assigned to/ })).toBeNull()
})

it('moves a due date from Tomorrow to Today when the day turns', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 3, 20, 23, 59))
  open({ due_date: '2026-04-21' })
  const due = screen.getByRole('button', { name: /^Due 2026-04-21/ })
  expect(due).toHaveTextContent('Tomorrow')
  act(() => void vi.advanceTimersByTime(2 * 60_000))
  expect(due).toHaveTextContent('Today')
})
