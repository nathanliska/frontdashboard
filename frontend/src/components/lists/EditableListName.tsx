import { Pencil } from 'lucide-react'
import { useInlineRename } from '../../hooks/useInlineRename'
import { cn } from '../../utils/shared/cn'
import { ErrorMessage } from '../ui/ErrorMessage'
import { RenameActions } from '../ui/RenameActions'

export function EditableListName({
  name,
  activeDashboardName,
  onRename,
}: {
  name: string
  activeDashboardName?: string
  onRename: (name: string) => Promise<void>
}) {
  const rename = useInlineRename({
    value: name,
    errorId: 'list-name-error',
    emptyMessage: 'List name cannot be empty.',
    onSave: onRename,
  })

  if (rename.editing) {
    return (
      <>
        <input
          {...rename.inputProps}
          name="list-name"
          aria-label="List name"
          className={cn(
            'min-w-0 flex-1 bg-zinc-800 border rounded px-2 py-1 text-sm font-medium text-zinc-100 focus:outline-none',
            rename.error
              ? 'border-red-500/60 focus:border-red-500'
              : 'border-zinc-700 focus:border-zinc-500',
          )}
        />
        <ErrorMessage
          id="list-name-error"
          className="order-last basis-full sm:order-0 sm:basis-auto"
        >
          {rename.error}
        </ErrorMessage>
        {!rename.error && (
          <p className="order-last basis-full sm:order-0 sm:basis-auto text-xs text-zinc-500">
            Managed by {activeDashboardName ?? 'this dashboard'}.
          </p>
        )}
        <RenameActions onSave={() => void rename.submit()} onCancel={rename.cancel} />
      </>
    )
  }

  return (
    <>
      <ListName name={name} />
      <button
        type="button"
        onClick={rename.start}
        className="-m-1 p-1.5 text-zinc-500 hover:text-zinc-300"
        aria-label="Edit list name"
      >
        <Pencil size={14} />
      </button>
    </>
  )
}

/** The list's name as plain text, for anyone who can't rename it and for the editor at rest. */
export function ListName({ name }: { name: string }) {
  return (
    <span className="min-w-0 flex-1 text-sm sm:text-base font-medium text-zinc-100 line-clamp-2 wrap-anywhere">
      {name}
    </span>
  )
}
