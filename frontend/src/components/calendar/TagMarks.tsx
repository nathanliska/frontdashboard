import type { CalendarTag } from '../../api/calendar'
import { tagTone } from '../../utils/calendar/tagPalette'
import { cn } from '../../utils/shared/cn'

/** A tag by name, in its color. */
export function TagChip({ tag }: { tag: CalendarTag }) {
  return (
    <span
      className={cn('max-w-full truncate rounded-full px-2 py-0.5 text-[11px]', tagTone(tag).pill)}
    >
      {tag.name}
    </span>
  )
}

/** The bar down the left of a row too tight for the name, which it still tells a screen reader. */
export function TagEdge({ tag }: { tag: CalendarTag | null | undefined }) {
  return (
    <span
      title={tag?.name}
      className={cn('w-[3px] shrink-0 self-stretch rounded-full', tagTone(tag).solid)}
    >
      {tag && <span className="sr-only">{tag.name}</span>}
    </span>
  )
}
