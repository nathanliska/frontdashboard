// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { expect, it, vi } from 'vitest'
import { InvitePage } from './InvitePage'

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }))
vi.mock('../api/client', async () => ({
  ...(await vi.importActual<typeof import('../api/client')>('../api/client')),
  apiFetch,
}))

it.each([
  [404, { detail: 'This invite link is no longer valid' }, /no longer valid\. Ask the sender/],
  [429, { error: 'Rate limit exceeded' }, /Try opening the link again/],
])('says what to do when the preview answers %i', async (status, body, message) => {
  apiFetch.mockResolvedValue(new Response(JSON.stringify(body), { status }))
  render(
    <MemoryRouter initialEntries={['/invite/abc']}>
      <Routes>
        <Route path="/invite/:code" element={<InvitePage />} />
      </Routes>
    </MemoryRouter>,
  )
  expect(await screen.findByText(message)).toBeVisible()
})
