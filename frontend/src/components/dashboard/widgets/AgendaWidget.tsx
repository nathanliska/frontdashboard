import { AlertCircle, CalendarDays, CheckCircle2, Clock3 } from 'lucide-react'
import type { AgendaItem } from '../../../resources/agendaData'
import { useAgendaItems } from '../../../resources/agendaData'
import {
  dateKey,
  formatOccurrenceSpan,
  occurrenceDays,
  parseCalendarDay,
} from '../../../utils/calendar/calendarUtils'
import { cn } from '../../../utils/shared/cn'
import { ParticipantDots } from '../../calendar/ParticipantDots'
import { RepeatMark } from '../../calendar/RepeatMark'
import { TagEdge } from '../../calendar/TagMarks'
import { WidgetErrorState } from '../WidgetErrorState'

const MAX_ITEMS = 10

function isToday(item: AgendaItem): boolean {
  const todayKey = dateKey(new Date())
  if (item.type === 'reminder') return item.dueDate <= todayKey
  return occurrenceDays(item.occurrence).first === todayKey
}

export function AgendaWidget({ dashboardId }: { dashboardId: string }) {
  const { data, error, refetch } = useAgendaItems(dashboardId)
  const all = data ?? []
  const todayItems = all.filter(isToday)
  // Clamped: today alone can exceed the budget, and a negative `slice` count counts from the end —
  // so an overloaded day would show nearly every upcoming item instead of none.
  const upcomingBudget = Math.max(0, MAX_ITEMS - todayItems.length)
  const upcomingItems = all.filter((i) => !isToday(i)).slice(0, upcomingBudget)

  if (error) {
    return (
      <WidgetErrorState
        title="Agenda unavailable"
        detail="Could not load today's priorities."
        onRetry={refetch}
      />
    )
  }

  if (!data && !error) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="h-3.5 w-3.5 animate-spin rounded-full border border-zinc-700 border-t-zinc-500" />
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="shrink-0">
        <p className="text-[11px] uppercase tracking-[0.18em] text-zinc-500">Today</p>
        <p className="text-sm font-medium text-zinc-100">
          {new Intl.DateTimeFormat(undefined, {
            weekday: 'long',
            month: 'short',
            day: 'numeric',
          }).format(new Date())}
        </p>
      </div>

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
        {todayItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1 py-2 text-center">
            <CheckCircle2 size={18} className="text-zinc-700" />
            <p className="text-xs text-zinc-600">Nothing today.</p>
          </div>
        ) : (
          todayItems.map((item) => <AgendaRow key={item.id} item={item} />)
        )}

        {upcomingItems.length > 0 && (
          <>
            <p className="pt-1 text-[11px] uppercase tracking-[0.18em] text-zinc-600">Upcoming</p>
            {upcomingItems.map((item) => (
              <AgendaRow key={item.id} item={item} />
            ))}
          </>
        )}
      </div>
    </div>
  )
}

function AgendaRow({ item }: { item: AgendaItem }) {
  const tone =
    item.type === 'reminder'
      ? item.status === 'overdue'
        ? 'border-red-500/20 bg-red-500/8'
        : 'border-amber-500/20 bg-amber-500/8'
      : 'border-zinc-800 bg-zinc-950/70'

  return (
    <article className={cn('rounded-lg border px-2.5 py-2', tone)}>
      <div className="flex items-start gap-2">
        {item.type === 'event' && <TagEdge tag={item.occurrence.tag} />}
        <span className="mt-0.5 shrink-0">
          {item.type === 'reminder' ? (
            item.status === 'overdue' ? (
              <AlertCircle size={13} className="text-red-300" />
            ) : (
              <Clock3 size={13} className="text-amber-300" />
            )
          ) : (
            <CalendarDays size={13} className="text-zinc-400" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-zinc-100">{item.title}</p>
          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] text-zinc-500">
            <span className="truncate">{formatAgendaMeta(item)}</span>
            {item.type === 'event' && item.occurrence.recurring && <RepeatMark />}
            {item.type === 'event' && (
              <ParticipantDots participants={item.occurrence.participants} size="xs" />
            )}
            {item.type === 'reminder' && item.assignee && (
              <ParticipantDots participants={[item.assignee]} size="xs" />
            )}
          </div>
        </div>
      </div>
    </article>
  )
}

const WEEKDAY_FORMAT = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const DAY_LABEL_FORMAT = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})

function formatAgendaMeta(item: AgendaItem): string {
  if (item.type === 'reminder') {
    return item.status === 'overdue' ? `Overdue · ${item.listName}` : `Due today · ${item.listName}`
  }

  const todayKey = dateKey(new Date())
  const { first, last } = occurrenceDays(item.occurrence)
  const span = formatOccurrenceSpan(item.occurrence)
  // A span across days names its own dates, so the label is the weekday alone — or "Today", for
  // as long as today is one of them.
  if (first !== last) {
    const onToday = first <= todayKey && todayKey <= last
    return `${onToday ? 'Today' : WEEKDAY_FORMAT.format(parseCalendarDay(first))} · ${span}`
  }
  const dayLabel = first === todayKey ? 'Today' : DAY_LABEL_FORMAT.format(parseCalendarDay(first))
  return `${dayLabel} · ${span}`
}
