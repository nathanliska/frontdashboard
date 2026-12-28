import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetToastStoreForTests, toast, useToastStore } from './toast'

const AUTO_DISMISS_MS = 4000

describe('toast store', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    __resetToastStoreForTests()
  })

  afterEach(() => {
    __resetToastStoreForTests()
    vi.useRealTimers()
  })

  it('auto-dismisses a toast once the timeout elapses', () => {
    toast.info('Saved')
    expect(useToastStore.getState().toasts).toHaveLength(1)

    vi.advanceTimersByTime(AUTO_DISMISS_MS)

    expect(useToastStore.getState().toasts).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels the pending auto-dismiss when a toast is dismissed by hand', () => {
    toast.error('Failed to save')
    const [{ id }] = useToastStore.getState().toasts
    expect(vi.getTimerCount()).toBe(1)

    useToastStore.getState().dismiss(id)

    // `dismiss` must cancel the auto-dismiss timer, not just remove the toast: a Vitest worker is
    // reused across files, so an orphaned timer keeps a whole module graph reachable.
    expect(vi.getTimerCount()).toBe(0)
    expect(useToastStore.getState().toasts).toHaveLength(0)
  })

  it('leaves other toasts and their timers alone when one is dismissed', () => {
    toast.info('first')
    toast.info('second')
    const [first] = useToastStore.getState().toasts

    useToastStore.getState().dismiss(first.id)

    expect(vi.getTimerCount()).toBe(1)
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual(['second'])
  })

  it('cancels every pending timer on reset', () => {
    toast.info('one')
    toast.success('two')
    expect(vi.getTimerCount()).toBe(2)

    __resetToastStoreForTests()

    expect(vi.getTimerCount()).toBe(0)
    expect(useToastStore.getState().toasts).toHaveLength(0)
  })

  it('runs onExpire when an action lapses, by timeout or by hand, but not when it is taken', () => {
    const lapsed = vi.fn()
    const taken = vi.fn()
    toast.success('timed out', { label: 'Undo', onAction: taken, onExpire: lapsed })
    toast.success('dismissed', { label: 'Undo', onAction: taken, onExpire: lapsed })
    toast.success('undone', { label: 'Undo', onAction: taken, onExpire: lapsed })
    const [, dismissed, undone] = useToastStore.getState().toasts

    useToastStore.getState().dismiss(dismissed.id)
    useToastStore.getState().takeAction(undone.id)
    expect(lapsed).toHaveBeenCalledTimes(1)
    expect(taken).toHaveBeenCalledTimes(1)

    vi.runAllTimers()
    expect(lapsed).toHaveBeenCalledTimes(2)
    expect(taken).toHaveBeenCalledTimes(1)
  })

  it('holds the countdown while paused and runs only what was left on resume', () => {
    toast.info('read me')
    vi.advanceTimersByTime(3000)
    useToastStore.getState().pause()
    vi.advanceTimersByTime(AUTO_DISMISS_MS * 2)
    expect(useToastStore.getState().toasts).toHaveLength(1)

    useToastStore.getState().resume()
    vi.advanceTimersByTime(999)
    expect(useToastStore.getState().toasts).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(useToastStore.getState().toasts).toHaveLength(0)
  })

  it('lets the others run again when a toast is removed while they are held', () => {
    toast.success('first', { label: 'Undo', onAction: vi.fn() })
    toast.info('second')
    const [first] = useToastStore.getState().toasts
    useToastStore.getState().pause()

    useToastStore.getState().takeAction(first.id)
    vi.advanceTimersByTime(AUTO_DISMISS_MS)
    expect(useToastStore.getState().toasts).toHaveLength(0)
  })
})
