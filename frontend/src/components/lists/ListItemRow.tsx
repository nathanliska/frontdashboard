import { CalendarPlus, GripVertical, Pencil, Trash2, UserRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ListItem } from '../../api/lists'
import { cn } from '../../utils/shared/cn'
import { ParticipantDots } from '../calendar/ParticipantDots'
import { OverflowMenu } from '../ui/OverflowMenu'
import { describeDueDay } from './dueDay'
import type { SortableRow } from './SortableList'

const DUE_TONE = {
  overdue: 'bg-red-500/10 text-red-400 enabled:hover:bg-red-500/20',
  today: 'bg-amber-500/10 text-amber-300 enabled:hover:bg-amber-500/20',
  neutral: 'bg-zinc-800 text-zinc-400 enabled:hover:text-zinc-200',
} as const

export function ListItemRow({
  item,
  todayKey,
  onToggleChecked,
  onRename,
  onSetDueDate,
  onAssign,
  shared,
  onDelete,
  sortable,
  readOnly = false,
}: {
  item: ListItem
  /** The local day due dates are read against, kept current across midnight by the page. */
  todayKey: string
  onToggleChecked: (itemId: string, checked: boolean) => Promise<void>
  onRename: (itemId: string, text: string) => Promise<void>
  onSetDueDate: (itemId: string, dueDate: string | null) => Promise<void>
  onAssign: (itemId: string) => void
  /** Whether anyone else is on the dashboard. Alone, only an item that has someone offers it. */
  shared: boolean
  onDelete: (itemId: string) => void
  /** Absent, the row keeps the handle's footprint anyway, so every row's controls line up. */
  sortable?: SortableRow
  /** For a viewer: the same row with nothing that writes, and no actions column at its end. */
  readOnly?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(item.text)
  // Deliberately its own control rather than a field inside the text editor: the text input
  // submits on blur, so clicking a date picker nested in it would save and close the editor
  // before the date could be chosen.
  const [pickingDate, setPickingDate] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const assignable = shared || item.assignee !== null
  const due = item.due_date ? describeDueDay(item.due_date, item.checked, todayKey) : null

  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  function startEditing() {
    setDraft(item.text)
    setEditing(true)
  }

  function cancelEditing() {
    setDraft(item.text)
    setEditing(false)
  }

  async function submitEdit() {
    try {
      await onRename(item.id, draft)
      setEditing(false)
    } catch {
      // keep the editor open so the user can retry
    }
  }

  async function commitDueDate(value: string) {
    try {
      await onSetDueDate(item.id, value || null)
      setPickingDate(false)
    } catch {
      // keep the picker open so the user can retry
    }
  }

  return (
    <li
      ref={sortable?.setNodeRef}
      style={sortable?.style}
      data-item-id={item.id}
      className={cn(
        'flex items-start gap-2 sm:gap-3 px-3 sm:px-4 sm:py-1 border-b border-zinc-800 group last:border-0',
        sortable?.isDragging && 'opacity-60',
      )}
    >
      <button
        type="button"
        disabled={readOnly}
        onClick={() => void onToggleChecked(item.id, !item.checked)}
        className={cn(
          'my-2.5 sm:my-1 shrink-0 size-6 rounded border transition-colors flex items-center justify-center',
          item.checked
            ? 'bg-zinc-600 border-zinc-600'
            : 'border-zinc-600 enabled:hover:border-zinc-400',
        )}
        aria-label={item.checked ? 'Uncheck' : 'Check'}
      >
        {item.checked && (
          <svg aria-hidden="true" viewBox="0 0 12 12" className="w-2.5 h-2.5 text-zinc-200">
            <path
              d="M2 6l2.5 2.5L10 3.5"
              stroke="currentColor"
              strokeWidth="1.5"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </button>
      {editing && !readOnly ? (
        <input
          ref={inputRef}
          name="item-text"
          aria-label="Item text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => void submitEdit()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void submitEdit()
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              cancelEditing()
            }
          }}
          className="flex-1 min-w-0 self-center bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-100 focus:outline-none focus:border-zinc-500"
        />
      ) : (
        <ItemText
          key={item.text}
          text={item.text}
          checked={item.checked}
          disabled={readOnly}
          onToggle={() => void onToggleChecked(item.id, !item.checked)}
        />
      )}
      {item.assignee &&
        (readOnly ? (
          <span className="my-3 flex shrink-0 sm:my-1.5">
            <ParticipantDots participants={[item.assignee]} />
          </span>
        ) : (
          <button
            type="button"
            onClick={() => onAssign(item.id)}
            aria-label={`Assigned to ${item.assignee.display_name}. Change`}
            className="my-1.5 flex size-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-zinc-800 sm:my-0"
          >
            <ParticipantDots participants={[item.assignee]} />
          </button>
        ))}
      {pickingDate && !readOnly ? (
        <input
          // The input replaces a button the user just activated, so focus has to follow it —
          // without this the keyboard path opens a picker it cannot then reach.
          // biome-ignore lint/a11y/noAutofocus: replaces the button that was just activated
          autoFocus
          type="date"
          defaultValue={item.due_date ?? ''}
          onChange={(event) => void commitDueDate(event.target.value)}
          onBlur={() => setPickingDate(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              setPickingDate(false)
            }
          }}
          aria-label="Due date"
          className="my-2.5 min-h-6 shrink-0 bg-zinc-800 border border-zinc-700 rounded px-1.5 py-0.5 text-xs text-zinc-100 focus:outline-none focus:border-zinc-500 sm:my-1"
        />
      ) : due ? (
        <button
          type="button"
          disabled={readOnly}
          onClick={() => setPickingDate(true)}
          aria-label={readOnly ? `Due ${item.due_date}` : `Due ${item.due_date}. Change due date`}
          className={cn(
            'my-2.5 sm:my-1 shrink-0 min-h-6 rounded px-1.5 py-0.5 text-[11px] tabular-nums transition-colors',
            DUE_TONE[due.tone],
          )}
        >
          {due.label}
        </button>
      ) : readOnly ? null : (
        <button
          type="button"
          onClick={() => setPickingDate(true)}
          aria-label="Set due date"
          className="flex h-11 shrink-0 items-center px-1.5 text-zinc-600 hover:text-zinc-300 sm:h-8 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity"
        >
          <CalendarPlus size={14} />
        </button>
      )}
      {!readOnly && !editing && (
        <OverflowMenu
          label={`Actions for ${item.text}`}
          items={[
            { label: 'Edit item', icon: Pencil, onSelect: startEditing },
            ...(assignable
              ? [{ label: 'Assign to…', icon: UserRound, onSelect: () => onAssign(item.id) }]
              : []),
            {
              label: 'Delete item',
              icon: Trash2,
              tone: 'danger',
              onSelect: () => onDelete(item.id),
            },
          ]}
        />
      )}
      {readOnly ? null : sortable ? (
        <button
          ref={sortable.setActivatorNodeRef}
          type="button"
          {...sortable.attributes}
          {...sortable.listeners}
          aria-label="Reorder item"
          className="flex h-11 shrink-0 items-center px-1.5 text-zinc-600 hover:text-zinc-300 cursor-grab touch-none sm:h-8 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity"
        >
          <GripVertical size={14} />
        </button>
      ) : (
        // Same padded wrapper as the handle button, so the controls column lines up to the pixel.
        <span aria-hidden="true" className="shrink-0 p-1.5">
          <span className="block w-3.5 h-3.5" />
        </span>
      )}
    </li>
  )
}

/** An item's text, cut at four lines so one long item cannot fill the screen. */
function ItemText({
  text,
  checked,
  disabled,
  onToggle,
}: {
  text: string
  checked: boolean
  disabled: boolean
  onToggle: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [clipped, setClipped] = useState(false)
  const textRef = useRef<HTMLSpanElement>(null)

  // Measured, because only the browser knows how many lines the text takes at this width.
  useEffect(() => {
    const element = textRef.current
    if (!element || expanded) return
    const observer = new ResizeObserver(() =>
      setClipped(element.scrollHeight > element.clientHeight),
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [expanded])

  // Collapsing a tall item would otherwise leave the reader far below it.
  useEffect(() => {
    if (!expanded) return
    return () => textRef.current?.scrollIntoView({ block: 'nearest' })
  }, [expanded])

  return (
    <div className="flex-1 min-w-0">
      <button
        type="button"
        disabled={disabled}
        onClick={onToggle}
        className={cn(
          'block w-full py-3 sm:py-1.5 text-left text-sm transition-colors',
          checked
            ? 'line-through text-zinc-600 enabled:hover:text-zinc-300'
            : 'text-zinc-300 enabled:hover:text-zinc-100',
        )}
        title={disabled ? undefined : checked ? 'Uncheck item' : 'Check item'}
      >
        <span ref={textRef} className={cn('wrap-anywhere', expanded ? 'block' : 'line-clamp-4')}>
          {text}
        </span>
      </button>
      {clipped && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="-mt-2 mb-1 block py-2 text-xs text-sky-300 hover:underline sm:mt-0 sm:py-1"
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}
