import type { ReactNode } from 'react'
import { cn } from '../../utils/shared/cn'

/**
 * An error line that a screen reader announces as it appears. Renders nothing without a message.
 *
 * Give it an `id` when a field points at it with `aria-describedby`, so the error is also read
 * whenever focus lands on that field. A message about the whole form takes `size="sm"`.
 */
export function ErrorMessage({
  id,
  size = 'xs',
  children,
  className,
}: {
  id?: string
  size?: 'xs' | 'sm'
  children: ReactNode
  className?: string
}) {
  if (!children) return null
  return (
    <p
      id={id}
      role="alert"
      className={cn(size === 'sm' ? 'text-sm' : 'text-xs', 'text-red-400', className)}
    >
      {children}
    </p>
  )
}
