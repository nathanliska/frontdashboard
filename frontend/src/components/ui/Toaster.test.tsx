// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { toast } from '../../stores/toast'
import { Toaster } from './Toaster'

it('takes the action on its button, without also counting the offer as lapsed', () => {
  const onAction = vi.fn()
  const onExpire = vi.fn()
  render(<Toaster />)
  act(() => void toast.success('Deleted "Milk"', { label: 'Undo', onAction, onExpire }))

  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))

  expect(onAction).toHaveBeenCalledTimes(1)
  expect(onExpire).not.toHaveBeenCalled()
})
