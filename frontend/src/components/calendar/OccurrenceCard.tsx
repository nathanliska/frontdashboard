import { Clock3, MapPin, TextAlignStart } from 'lucide-react'
import type { CalendarOccurrence } from '../../api/calendar'
import { formatOccurrenceSpan } from '../../utils/calendar/calendarUtils'
import { ParticipantDots } from './ParticipantDots'
import { RepeatMark } from './RepeatMark'
import { TagChip } from './TagMarks'

/** An event on the day list: two lines whatever it holds, opening its details. */
export function OccurrenceCard({
  occurrence,
  onOpen,
}: {
  occurrence: CalendarOccurrence
  onOpen: () => void
}) {
  return (
    <article className="@container relative rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2 transition-colors hover:border-zinc-700 hover:bg-zinc-950">
      <div className="flex min-h-5.5 items-center gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-medium text-zinc-100">
          {/* Stretched over the card, so all of it opens while the button is named by the title. */}
          <button
            type="button"
            onClick={onOpen}
            aria-haspopup="dialog"
            className="block w-full truncate text-left after:absolute after:inset-0 after:rounded-xl focus:outline-none focus-visible:after:ring-2 focus-visible:after:ring-zinc-400"
          >
            {occurrence.title}
          </button>
        </h3>
        {occurrence.tag && (
          <span className="flex max-w-[42%] shrink-0">
            <TagChip tag={occurrence.tag} />
          </span>
        )}
      </div>
      <div className="mt-0.5 flex min-h-5 items-center gap-2 text-xs text-zinc-400">
        <span className="flex min-w-0 items-center gap-1.5">
          <Clock3 size={12} className="shrink-0 text-zinc-500" />
          <span className="truncate">{formatOccurrenceSpan(occurrence)}</span>
        </span>
        {occurrence.recurring && <RepeatMark />}
        {occurrence.description && (
          <span className="shrink-0">
            <TextAlignStart size={12} aria-hidden="true" />
            <span className="sr-only">Has notes</span>
          </span>
        )}
        {occurrence.location && (
          <span className="flex min-w-3 flex-1 items-center gap-1.5">
            <MapPin size={12} className="shrink-0 text-zinc-500" />
            {/* The narrowest cards would cut it to a few letters, so there the pin stands alone. */}
            <span className="truncate @max-2xs:sr-only">{occurrence.location}</span>
          </span>
        )}
        <span className="ml-auto flex shrink-0">
          <ParticipantDots participants={occurrence.participants} />
        </span>
      </div>
    </article>
  )
}
