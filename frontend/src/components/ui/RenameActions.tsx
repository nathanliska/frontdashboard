/**
 * The Save and Cancel pair beside an inline rename field, as siblings for the caller's flex row.
 *
 * Without `onSave`, Save submits the surrounding form. Clicks stop here because a rename usually
 * sits inside something clickable, such as a list row that opens the list.
 */
export function RenameActions({
  onSave,
  onCancel,
  saving = false,
}: {
  onSave?: () => void
  onCancel: () => void
  saving?: boolean
}) {
  return (
    <>
      <button
        type={onSave ? 'button' : 'submit'}
        disabled={saving}
        onClick={(event) => {
          event.stopPropagation()
          onSave?.()
        }}
        className="rounded px-2 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
      >
        Save
      </button>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          onCancel()
        }}
        className="rounded px-2 py-1 text-xs font-medium text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
      >
        Cancel
      </button>
    </>
  )
}
