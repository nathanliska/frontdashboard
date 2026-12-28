import { GripVertical, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ListSummary } from '../../api/lists'
import { useInlineRename } from '../../hooks/useInlineRename'
import { cn } from '../../utils/shared/cn'
import { ErrorMessage } from '../ui/ErrorMessage'
import { RenameActions } from '../ui/RenameActions'
import type { SortableRow } from './SortableList'
import { TypeBadge } from './TypeBadge'

export function ListSidebarRow({
  list,
  selectedId,
  canEdit,
  onSelect,
  onRename,
  onDelete,
  sortable,
}: {
  list: Pick<ListSummary, 'id' | 'name' | 'list_type' | 'item_count'>
  selectedId: string | null
  canEdit: boolean
  onSelect: (id: string) => void
  onRename: (listId: string, name: string) => Promise<void>
  onDelete: (listId: string) => Promise<void>
  sortable?: SortableRow
}) {
  const rename = useInlineRename({
    value: list.name,
    errorId: `${list.id}-name-error`,
    emptyMessage: 'List name cannot be empty.',
    onSave: (name) => onRename(list.id, name),
  })
  const editing = rename.editing
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const cancelDeleteRef = useRef<HTMLButtonElement>(null)
  const trashRef = useRef<HTMLButtonElement>(null)
  const wasConfirmingDelete = useRef(false)

  // Each side replaces the button that had focus, which would otherwise drop to the page body.
  useEffect(() => {
    if (confirmingDelete) cancelDeleteRef.current?.focus()
    else if (wasConfirmingDelete.current) trashRef.current?.focus()
    wasConfirmingDelete.current = confirmingDelete
  }, [confirmingDelete])

  return (
    // biome-ignore lint/a11y/useSemanticElements: the row contains real action buttons, so the outer click target cannot itself be a button
    <div
      ref={sortable?.setNodeRef}
      style={sortable?.style}
      role="button"
      tabIndex={editing ? -1 : 0}
      aria-disabled={editing}
      aria-label={`Open list ${list.name}`}
      onClick={() => {
        if (!editing) onSelect(list.id)
      }}
      onKeyDown={(event) => {
        // A key pressed on one of the row's own buttons is that button's, not the row's.
        if (editing || event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect(list.id)
        }
      }}
      className={cn(
        'w-full text-left px-3 py-2.5 rounded-lg border transition-colors group',
        selectedId === list.id
          ? 'bg-zinc-800 border-zinc-700 text-zinc-100'
          : 'cursor-pointer bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700',
        sortable?.isDragging && 'opacity-60',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        {editing ? (
          <input
            {...rename.inputProps}
            aria-label={`Rename ${list.name}`}
            onClick={(event) => event.stopPropagation()}
            className={cn(
              'min-w-0 flex-1 bg-zinc-800 border rounded px-2 py-1 text-sm font-medium text-zinc-100 focus:outline-none',
              rename.error
                ? 'border-red-500/60 focus:border-red-500'
                : 'border-zinc-700 focus:border-zinc-500',
            )}
          />
        ) : (
          <span className="text-sm font-medium line-clamp-2 wrap-anywhere flex-1">{list.name}</span>
        )}
        <div className="flex items-center gap-1 shrink-0 text-zinc-500">
          {confirmingDelete ? (
            <>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  setConfirmingDelete(false)
                  void onDelete(list.id)
                }}
                className="rounded px-2 py-1 text-xs font-medium text-red-400 hover:bg-red-500/10 hover:text-red-300"
              >
                Move to trash
              </button>
              <button
                ref={cancelDeleteRef}
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  setConfirmingDelete(false)
                }}
                className="rounded px-2 py-1 text-xs font-medium text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                Cancel
              </button>
            </>
          ) : editing ? (
            <RenameActions onSave={() => void rename.submit()} onCancel={rename.cancel} />
          ) : canEdit ? (
            <>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  setConfirmingDelete(false)
                  rename.start()
                }}
                title="Edit name"
                className="p-1.5 text-zinc-500 hover:text-zinc-300"
              >
                <Pencil size={13} />
              </button>
              <button
                ref={trashRef}
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  setConfirmingDelete(true)
                }}
                title="Move to trash"
                className="p-1.5 text-zinc-500 hover:text-red-400"
              >
                <Trash2 size={13} />
              </button>
            </>
          ) : null}
          {sortable ? (
            <button
              ref={sortable.setActivatorNodeRef}
              type="button"
              {...sortable.attributes}
              {...sortable.listeners}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                sortable.listeners?.onKeyDown?.(event)
                event.stopPropagation()
              }}
              aria-label="Reorder list"
              className="shrink-0 p-1.5 text-zinc-600 hover:text-zinc-300 cursor-grab touch-none sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity"
            >
              <GripVertical size={13} />
            </button>
          ) : (
            canEdit && (
              // An editor's row keeps the handle's width, so its buttons line up with sortable rows.
              <span aria-hidden="true" className="shrink-0 p-1.5">
                <span className="block size-[13px]" />
              </span>
            )
          )}
        </div>
      </div>
      <ErrorMessage id={`${list.id}-name-error`} className="mt-1">
        {rename.error}
      </ErrorMessage>
      <div className="flex items-center gap-2 mt-1">
        <TypeBadge type={list.list_type} />
        <span className="text-xs text-zinc-600">
          {list.item_count} item{list.item_count !== 1 ? 's' : ''}
        </span>
      </div>
    </div>
  )
}
