import type { TagColor } from '../../api/generated/contract'
import { TAG_COLORS, tagTone } from '../../utils/calendar/tagPalette'
import { cn } from '../../utils/shared/cn'

export function TagColorPicker({
  label,
  value,
  disabled = false,
  onChange,
}: {
  label: string
  value: TagColor
  disabled?: boolean
  onChange: (color: TagColor) => void
}) {
  return (
    <fieldset className="flex min-w-0 flex-wrap gap-0.5" disabled={disabled}>
      <legend className="sr-only">{label}</legend>
      {TAG_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={color}
          aria-pressed={color === value}
          onClick={() => {
            if (color !== value) onChange(color)
          }}
          className="group flex size-7 items-center justify-center rounded-full"
        >
          <span
            className={cn(
              'size-4 rounded-full ring-offset-2 ring-offset-zinc-900 group-hover:ring-2 group-hover:ring-zinc-500',
              'group-aria-pressed:ring-2 group-aria-pressed:ring-zinc-100',
              tagTone({ color }).solid,
            )}
          />
        </button>
      ))}
    </fieldset>
  )
}
