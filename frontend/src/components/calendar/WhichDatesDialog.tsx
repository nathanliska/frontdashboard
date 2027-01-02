import type { CalendarOccurrence } from '../../api/calendar'
import {
  formatMonthDay,
  occurrenceDays,
  parseCalendarDay,
} from '../../utils/calendar/calendarUtils'
import { Dialog } from '../ui/Dialog'

const CHOICES = {
  edit: {
    title: 'Edit which dates?',
    one: 'Other dates stay as they are',
    all: 'Changes the whole series',
  },
  delete: {
    title: 'Delete which dates?',
    one: 'Skips this one and keeps the rest',
    all: 'Moves the whole series to the trash',
  },
} as const

/** Asked before a repeating event is edited or deleted: this date alone, or all of them. */
export function WhichDatesDialog({
  action,
  occurrence,
  onOne,
  onAll,
  onClose,
}: {
  action: keyof typeof CHOICES
  occurrence: CalendarOccurrence
  onOne: () => void
  onAll: () => void
  onClose: () => void
}) {
  const { title, one, all } = CHOICES[action]
  return (
    <Dialog title={title} onClose={onClose} placement="sheet" maxWidth="sm:max-w-sm">
      <div className="grid gap-2 p-4">
        <Choice onClick={onOne} hint={one}>
          Only {occurrenceDateLabel(occurrence)}
        </Choice>
        <Choice onClick={onAll} hint={all}>
          Every date
        </Choice>
      </div>
    </Dialog>
  )
}

/** The day one date of a series is named by: its first, where it runs over several. */
export function occurrenceDateLabel(occurrence: CalendarOccurrence): string {
  return formatMonthDay(parseCalendarDay(occurrenceDays(occurrence).first))
}

function Choice({
  children,
  hint,
  onClick,
}: {
  children: React.ReactNode
  hint: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-xl border border-zinc-800 px-4 py-3 text-left text-sm font-medium text-zinc-100 transition-colors hover:border-zinc-600 hover:bg-zinc-800/40"
    >
      {children}
      <span className="block text-xs font-normal text-zinc-400">{hint}</span>
    </button>
  )
}
