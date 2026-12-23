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
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 border-t border-zinc-800/80 px-5 py-4">
      <Icon size={15} className="text-zinc-500" />
      <p className="text-sm font-medium text-zinc-100">{title}</p>
      {description && (
        <div className="col-start-2 col-end-4 row-start-2 mt-1.5 wrap-anywhere text-xs text-zinc-500 sm:col-end-3 sm:mt-0.5">
          {description}
        </div>
      )}
      <div
        className={cn(
          'col-start-3 row-start-1 flex items-center gap-3',
          description != null && 'sm:row-end-3',
        )}
      >
        {action}
      </div>
    </div>
  )
}
