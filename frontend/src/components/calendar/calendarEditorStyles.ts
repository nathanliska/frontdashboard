import { cn } from '../../utils/shared/cn'

/**
 * A single-line editor control, red when `invalid`.
 *
 * One border colour at a time: `cn` only joins, so two would be left to stylesheet order.
 */
export function editorInputClass(invalid = false): string {
  return cn(
    'h-9 rounded-xl border bg-zinc-950 px-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none',
    invalid ? 'border-red-500/60 focus:border-red-500' : 'border-zinc-800 focus:border-zinc-700',
  )
}

// The label column and the indent that lines a row's follow-up text up under its controls are one
// measurement: w-10 plus the row's gap-2 is ml-12.
export const EDITOR_LABEL_CLASS = 'w-10 shrink-0 text-xs text-zinc-500'
export const EDITOR_LABEL_INDENT = 'ml-12'
