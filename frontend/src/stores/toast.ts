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
 * Pending auto-dismiss timers, keyed by toast id.
 *
 * The handle has to stay reachable or the timer can never be cancelled: `dismiss` would drop the
 * toast from state while its timer sat on the event loop for the full 4s. That is invisible in the
 * browser, but a Vitest worker is reused across test files, so each orphaned closure keeps this
 * store — and the module graph behind it — alive long after its test file finished.
 */
const dismissTimers = new Map<number, ReturnType<typeof setTimeout>>()

function clearDismissTimer(id: number): void {
  const timer = dismissTimers.get(id)
  if (timer !== undefined) {
    clearTimeout(timer)
    dismissTimers.delete(id)
  }
}

interface ToastState {
  toasts: Toast[]
  /** Returns the toast's id, for a caller that may need to withdraw it early. */
  toast: (message: string, type?: ToastType, action?: ToastAction) => number
  dismiss: (id: number) => void
  /** Take the toast's action: it leaves without counting as lapsed. */
  takeAction: (id: number) => void
}

export const useToastStore = create<ToastState>()((set) => ({
  toasts: [],

  toast(message, type = 'info', action) {
    const id = ++_nextId
    set((s) => ({ toasts: [...s.toasts, { id, type, message, action }] }))
    // Schedule auto-dismiss. The closure captures `id` so only this toast is removed.
    dismissTimers.set(
      id,
      setTimeout(
        () => {
          dismissTimers.delete(id)
          set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
          action?.onExpire?.()
        },
        action ? ACTION_DISMISS_MS : AUTO_DISMISS_MS,
      ),
    )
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
}))

function remove(id: number): ToastAction | undefined {
  clearDismissTimer(id)
  const action = useToastStore.getState().toasts.find((t) => t.id === id)?.action
  useToastStore.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
  return action
}

/**
 * Cancel every pending auto-dismiss and empty the store.
 *
 * Most test files don't mock this module, so they arm a real 4s timer per toast and then finish in
 * milliseconds. Wired into the global `afterEach` in `test/setup*.ts`.
 */
export function __resetToastStoreForTests(): void {
  for (const timer of dismissTimers.values()) {
    clearTimeout(timer)
  }
  dismissTimers.clear()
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
