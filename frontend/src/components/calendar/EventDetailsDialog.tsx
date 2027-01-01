import {
  CalendarDays,
  type LucideIcon,
  MapPin,
  Repeat2,
  TextAlignStart,
  Users,
  X,
} from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import type { CalendarOccurrence } from '../../api/calendar'
import { getCalendarEvent } from '../../resources/calendarData'
import { describeRecurrence } from '../../utils/calendar/calendarEditorDraftUtils'
import { describeOccurrenceWhen } from '../../utils/calendar/calendarUtils'
import { Dialog } from '../ui/Dialog'
import { ParticipantDots } from './ParticipantDots'
import { TagChip } from './TagMarks'

/** Everything about one event, and the way to edit or delete it. */
export function EventDetailsDialog({
  occurrence,
  onClose,
  onEdit,
  onDelete,
}: {
  occurrence: CalendarOccurrence
  onClose: () => void
  /** Both absent for someone who can see the event but not change it. */
  onEdit?: () => void
  onDelete?: () => void
}) {
  const pattern = useRepeatPattern(occurrence)
  const when = describeOccurrenceWhen(occurrence)

  return (
    <Dialog
      title="Event details"
      onClose={onClose}
      hideHeader
      placement="sheet"
      contentClassName="flex flex-col"
      maxWidth="sm:max-w-lg"
    >
      <div className="flex items-start gap-3 pb-3 pl-5 pr-3 pt-4">
        <div className="grid min-w-0 flex-1 justify-items-start gap-2">
          <h2 className="wrap-anywhere text-lg font-semibold leading-snug text-zinc-100">
            {occurrence.title}
          </h2>
          {occurrence.tag && <TagChip tag={occurrence.tag} />}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-mt-1.5 inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
        >
          <X size={17} />
        </button>
      </div>

      <div className="grid min-h-0 gap-3.5 overflow-y-auto px-5 pb-5 pt-1 text-sm text-zinc-200">
        <Row icon={CalendarDays}>
          {when.days}
          {when.time && <p className="text-xs text-zinc-400">{when.time}</p>}
        </Row>
        {occurrence.recurring && (
          <Row icon={Repeat2}>
            {pattern || 'Repeats'}
            {occurrence.is_exception && (
              <p className="text-xs text-zinc-400">This date was changed from the series.</p>
            )}
          </Row>
        )}
        {occurrence.location && <Row icon={MapPin}>{occurrence.location}</Row>}
        {occurrence.participants.length > 0 && (
          <Row icon={Users}>
            <ul aria-label="For" className="flex flex-wrap gap-x-3.5 gap-y-1.5">
              {occurrence.participants.map((participant) => (
                <li key={participant.user_id} className="flex min-w-0 items-center gap-1.5">
                  <span aria-hidden="true" className="flex">
                    <ParticipantDots participants={[participant]} />
                  </span>
                  {participant.display_name}
                </li>
              ))}
            </ul>
          </Row>
        )}
        {occurrence.description && (
          <Row icon={TextAlignStart}>
            <p className="whitespace-pre-wrap text-zinc-300">{occurrence.description}</p>
          </Row>
        )}
      </div>

      {onEdit && onDelete && (
        <div className="flex shrink-0 justify-between gap-2 border-t border-zinc-800 px-5 py-3">
          <button
            type="button"
            onClick={onDelete}
            className="h-11 rounded-xl border border-zinc-800 px-4 text-sm font-medium text-red-300 transition-colors hover:border-zinc-700 sm:h-10"
          >
            {occurrence.recurring ? 'Delete series' : 'Delete event'}
          </button>
          <button
            type="button"
            onClick={onEdit}
            className="h-11 rounded-xl bg-zinc-100 px-5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-white sm:h-10"
          >
            {occurrence.recurring ? 'Edit series' : 'Edit event'}
          </button>
        </div>
      )}
    </Dialog>
  )
}

/**
 * How the series repeats, or '' until it loads and if it can't: an occurrence only says that it
 * does. Read again for each new occurrence object, which is how someone else's edit arrives.
 */
function useRepeatPattern(occurrence: CalendarOccurrence): string {
  const [pattern, setPattern] = useState('')

  useEffect(() => {
    if (!occurrence.recurring) return
    let current = true
    getCalendarEvent(occurrence.event_id).then(
      (event) => {
        if (current) setPattern(describeRecurrence(event))
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [occurrence])

  return pattern
}

function Row({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-zinc-500" />
      <div className="min-w-0 flex-1 wrap-anywhere">{children}</div>
    </div>
  )
}
