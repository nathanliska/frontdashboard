import { CheckCircle, Info, X, XCircle } from 'lucide-react'
import { type ToastType, useToastStore } from '../../stores/toast'
import { cn } from '../../utils/shared/cn'

const ICONS: Record<ToastType, React.ElementType> = {
  success: CheckCircle,
  error: XCircle,
  info: Info,
}

const STYLES: Record<ToastType, string> = {
  success: 'border-green-500/30 bg-green-500/10 text-green-300',
  error: 'border-red-500/30 bg-red-500/10 text-red-300',
  info: 'border-zinc-700 bg-zinc-800 text-zinc-300',
}

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts)
  const dismiss = useToastStore((s) => s.dismiss)
  const takeAction = useToastStore((s) => s.takeAction)
  const pause = useToastStore((s) => s.pause)
  const resume = useToastStore((s) => s.resume)

  // The region stays mounted even when empty: screen readers only announce changes inside an
  // aria-live region that already existed, so conditionally mounting it swallowed every first
  // toast. role="status" implies aria-live="polite" + aria-atomic.
  return (
    <div
      role="status"
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocus={pause}
      // Focus moving between toasts is not leaving the region.
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) resume()
      }}
      className="fixed bottom-4 right-4 z-100 flex max-w-[calc(100vw-2rem)] flex-col gap-2 pointer-events-none"
    >
      {toasts.map((t) => {
        const Icon = ICONS[t.type]
        return (
          <div
            key={t.id}
            className={cn(
              'flex items-start gap-2.5 px-4 py-3 rounded-lg border shadow-lg pointer-events-auto max-w-sm text-sm',
              STYLES[t.type],
            )}
          >
            <Icon size={15} className="shrink-0 mt-0.5" />
            <span className="min-w-0 flex-1 wrap-anywhere">{t.message}</span>
            {t.action ? (
              <button
                type="button"
                onClick={() => takeAction(t.id)}
                className="shrink-0 font-medium underline underline-offset-2 hover:opacity-80 transition-opacity"
              >
                {t.action.label}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
              aria-label="Dismiss"
            >
              <X size={13} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
