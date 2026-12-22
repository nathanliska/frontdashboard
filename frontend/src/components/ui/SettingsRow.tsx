import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../utils/shared/cn'

/** A settings card row. On phones the description runs under both the title and the action. */
export function SettingsRow({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon
  title: string
  description?: ReactNode
  action: ReactNode
}) {
  return (
    // Wraps, so with enlarged text the action drops below the title instead of covering it.
    <div className="flex flex-wrap items-center gap-x-3 border-t border-zinc-800/80 px-5 py-4 sm:grid sm:grid-cols-[auto_minmax(0,1fr)_auto]">
      <Icon size={15} className="shrink-0 text-zinc-500" />
      <p className="flex-1 text-sm font-medium text-zinc-100">{title}</p>
      {description && (
        <div className="order-last mt-1.5 basis-full pl-[27px] wrap-anywhere text-xs text-zinc-500 sm:order-none sm:col-start-2 sm:row-start-2 sm:mt-0.5 sm:pl-0">
          {description}
        </div>
      )}
      <div
        className={cn(
          'ml-auto flex items-center gap-3 sm:col-start-3 sm:row-start-1',
          description != null && 'sm:row-end-3',
        )}
      >
        {action}
      </div>
    </div>
  )
}
