/**
 * Toast notification store.
 *
 * The exported `toast` object reads `getState()` directly so non-component code — store actions,
 * API wrappers, utilities — can raise one without violating the hook rules.
 */
import { create } from 'zustand'

export type ToastType = 'success' | 'error' | 'info'

/** A single button offered alongside the message, such as undoing the action that raised it. */
export interface ToastAction {
  label: string
  onAction: () => void
  /** Runs when the offer lapses — timed out or dismissed — so the toast's life is its window. */
  onExpire?: () => void
}

interface Toast {
  id: number
  type: ToastType
  message: string
  action?: ToastAction
}

// Module-level counter so IDs are stable across re-renders and store resets.
let _nextId = 0

const AUTO_DISMISS_MS = 4000
// An action has to be read and clicked, not just read, so it gets longer than a plain message.
const ACTION_DISMISS_MS = 8000

/**
 * Pending auto-dismiss countdowns, keyed by toast id.
 *
 * The handle has to stay reachable or the timer can never be cancelled: a Vitest worker is reused
 * across test files, so an orphaned closure keeps this store alive long after its file finished.
 * `timer` is unset while the countdown is paused, and `remaining` is what is left to run.
 */
const countdowns = new Map<
  number,
  { timer?: ReturnType<typeof setTimeout>; remaining: number; startedAt: number }
>()

function runCountdown(id: number, ms: number): void {
  countdowns.set(id, {
    timer: setTimeout(() => useToastStore.getState().dismiss(id), ms),
    remaining: ms,
    startedAt: Date.now(),
  })
}

function clearCountdown(id: number): void {
  clearTimeout(countdowns.get(id)?.timer)
  countdowns.delete(id)
}

interface ToastState {
  toasts: Toast[]
  /** Returns the toast's id, for a caller that may need to withdraw it early. */
  toast: (message: string, type?: ToastType, action?: ToastAction) => number
  dismiss: (id: number) => void
  /** Take the toast's action: it leaves without counting as lapsed. */
  takeAction: (id: number) => void
  /** Hold every countdown while someone is reading or reaching for a toast. */
  pause: () => void
  resume: () => void
}

export const useToastStore = create<ToastState>()((set) => ({
  toasts: [],

  toast(message, type = 'info', action) {
    const id = ++_nextId
    set((s) => ({ toasts: [...s.toasts, { id, type, message, action }] }))
    runCountdown(id, action ? ACTION_DISMISS_MS : AUTO_DISMISS_MS)
    return id
  },

  dismiss(id) {
    const action = remove(id)
    action?.onExpire?.()
  },

  takeAction(id) {
    const action = remove(id)
    action?.onAction()
  },

  pause() {
    for (const [id, countdown] of countdowns) {
      if (countdown.timer === undefined) continue
      clearTimeout(countdown.timer)
      const remaining = countdown.remaining - (Date.now() - countdown.startedAt)
      countdowns.set(id, { remaining, startedAt: 0 })
    }
  },

  resume() {
    for (const [id, countdown] of countdowns) {
      if (countdown.timer === undefined) runCountdown(id, countdown.remaining)
    }
  },
}))

function remove(id: number): ToastAction | undefined {
  clearCountdown(id)
  const action = useToastStore.getState().toasts.find((t) => t.id === id)?.action
  useToastStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
  // The control that held the pause may have gone with this toast, and a removed node never blurs.
  useToastStore.getState().resume()
  return action
}

/**
 * Cancel every pending auto-dismiss and empty the store.
 *
 * Most test files don't mock this module, so they arm a real 4s timer per toast and then finish in
 * milliseconds. Wired into the global `afterEach` in `test/setup*.ts`.
 */
export function __resetToastStoreForTests(): void {
  for (const { timer } of countdowns.values()) {
    clearTimeout(timer)
  }
  countdowns.clear()
  useToastStore.setState({ toasts: [] })
}

/**
 * Convenience helpers that bypass the hook rule — safe to call from anywhere.
 * Prefer these over `useToastStore` in non-component code (stores, utils, etc.).
 */
export const toast = {
  success: (msg: string, action?: ToastAction) =>
    useToastStore.getState().toast(msg, 'success', action),
  error: (msg: string, action?: ToastAction) =>
    useToastStore.getState().toast(msg, 'error', action),
  info: (msg: string, action?: ToastAction) => useToastStore.getState().toast(msg, 'info', action),
  dismiss: (id: number) => useToastStore.getState().dismiss(id),
}
