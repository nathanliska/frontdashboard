import type { ReactNode } from 'react'
import { Dialog } from '../ui/Dialog'

/** Marks a step inside the editor that Escape backs out of, instead of closing the editor. */
export const OWN_ESCAPE = { 'data-own-escape': '' }

/**
 * The event editor's modal shell: a bottom sheet on a phone, a centred panel above `sm`.
 *
 * The editor draws its own header, so the dialog's is hidden and `title` survives only as the
 * accessible name. Scrolling is the inner region's rather than the panel's, which keeps the drag
 * handle in place while a long repeat configuration scrolls under it.
 */
export function CalendarEditorDialog({
  title,
  children,
  onClose,
}: {
  title: string
  children: ReactNode
  onClose: () => void
}) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      onEscape={() => {
        if (!document.activeElement?.closest('[data-own-escape]')) onClose()
      }}
      hideHeader
      placement="sheet"
      contentClassName="flex flex-col"
      maxWidth="sm:max-w-lg"
    >
      {/* The panel caps its own height and the scroll area fills it. A cap of its own would push its
          last rows, Create among them, under the panel's edge. */}
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </Dialog>
  )
}
