import { cn } from '../../utils/shared/cn'

/** The height the compact widget badge takes in layout, for a caller deciding what fits under it. */
export const DAY_NUMBER_HEIGHT = 11

export function CalendarDayNumber({
  value,
  isToday,
  isSelected = false,
  dimmed = false,
  page = false,
  className,
}: {
  value: string
  isToday: boolean
  isSelected?: boolean
  dimmed?: boolean
  page?: boolean
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center rounded-full font-medium transition-colors',
        // Margins net the page's 14px badge to 9px and the widget's 16px one to `DAY_NUMBER_HEIGHT`:
        // a badge tall enough to look round would otherwise cost the cell an event row.
        page
          ? '-mx-0.5 -mt-0.5 -mb-[3px] h-3.5 px-1 text-xs leading-none'
          : '-my-[2.5px] h-4 min-w-4 px-0.5 text-[11px] leading-none',
        // No ring when selected: the cell's border shows that, and a ring would crowd its corner.
        isToday
          ? 'bg-zinc-100 text-zinc-950'
          : isSelected
            ? 'bg-sky-500/12 text-sky-200'
            : dimmed
              ? 'text-zinc-600'
              : page
                ? 'text-zinc-100'
                : 'text-zinc-400',
        className,
      )}
    >
      {value}
    </span>
  )
}
