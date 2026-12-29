import { Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { CalendarTag, UpdateCalendarTagInput } from '../../api/calendar'
import { useInlineRename } from '../../hooks/useInlineRename'
import { deleteCalendarTag, updateCalendarTag } from '../../resources/calendarTags'
import { confirm } from '../../stores/confirm'
import { cn } from '../../utils/shared/cn'
import { Dialog } from '../ui/Dialog'
import { ErrorMessage } from '../ui/ErrorMessage'
import { RenameActions } from '../ui/RenameActions'
import { editorInputClass } from './calendarEditorStyles'
import { TagColorPicker } from './TagColorPicker'
import { TagChip } from './TagMarks'

const ICON_BUTTON_CLASS =
  'rounded-lg p-2 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200'

/** The dashboard's tags, each to rename, recolor or delete. Every change saves as it is made. */
export function CalendarTagsDialog({
  dashboardId,
  tags,
  onClose,
}: {
  dashboardId: string
  tags: CalendarTag[]
  onClose: () => void
}) {
  return (
    <Dialog
      title="Edit tags"
      onClose={onClose}
      // Radix hears Escape before a rename field can, and there it means "cancel the rename".
      onEscape={() => {
        if (!(document.activeElement instanceof HTMLInputElement)) onClose()
      }}
      maxWidth="max-w-sm"
      contentClassName="flex flex-col"
    >
      <ul className="min-h-0 divide-y divide-zinc-800 overflow-y-auto px-5 py-1">
        {tags.map((tag) => (
          <TagRow key={tag.id} dashboardId={dashboardId} tag={tag} />
        ))}
        {tags.length === 0 && <li className="py-4 text-sm text-zinc-500">No tags left.</li>}
      </ul>
    </Dialog>
  )
}

function TagRow({ dashboardId, tag }: { dashboardId: string; tag: CalendarTag }) {
  const [failure, setFailure] = useState<string | null>(null)
  const errorId = `tag-${tag.id}-error`

  /** Run a write, putting its refusal on this row. Rejects too, so a rename stays open. */
  async function attempt(write: Promise<void>): Promise<void> {
    setFailure(null)
    try {
      await write
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Failed to save the tag.')
      throw error
    }
  }

  const update = (input: UpdateCalendarTagInput) =>
    attempt(updateCalendarTag(dashboardId, tag.id, input))

  const rename = useInlineRename({
    value: tag.name,
    errorId,
    emptyMessage: 'Name the tag.',
    onSave: (name) => update({ name: name.trim() }),
  })
  const error = rename.error ?? failure

  async function remove() {
    const message = `Delete the tag "${tag.name}"? Its events stay, without a tag.`
    if (!(await confirm(message, { confirmLabel: 'Delete tag' }))) return
    await attempt(deleteCalendarTag(dashboardId, tag.id))
  }

  return (
    <li className="grid gap-1.5 py-3">
      <div className="flex min-w-0 items-center gap-1">
        {rename.editing ? (
          <>
            <input
              {...rename.inputProps}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setFailure(null)
                rename.inputProps.onKeyDown(event)
              }}
              maxLength={40}
              aria-label="Tag name"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              className={cn(editorInputClass(Boolean(error)), 'min-w-0 flex-1')}
            />
            <RenameActions
              onSave={() => void rename.submit()}
              onCancel={() => {
                setFailure(null)
                rename.cancel()
              }}
            />
          </>
        ) : (
          <>
            <span className="flex min-w-0 flex-1">
              <TagChip tag={tag} />
            </span>
            <button
              type="button"
              aria-label={`Rename ${tag.name}`}
              onClick={() => {
                setFailure(null)
                rename.start()
              }}
              className={ICON_BUTTON_CLASS}
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              aria-label={`Delete ${tag.name}`}
              onClick={() => void remove().catch(() => undefined)}
              className={cn(ICON_BUTTON_CLASS, 'hover:text-red-400')}
            >
              <Trash2 size={14} />
            </button>
          </>
        )}
      </div>
      <ErrorMessage id={errorId}>{error}</ErrorMessage>
      <TagColorPicker
        label={`Color of ${tag.name}`}
        value={tag.color}
        onChange={(color) => void update({ color }).catch(() => undefined)}
      />
    </li>
  )
}
