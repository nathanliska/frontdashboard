import { CalendarDays, Clock3 } from 'lucide-react'
import { memo } from 'react'
import { Link } from 'react-router'
import type { CalendarOccurrence } from '../../../api/calendar'
import { useContainerSize } from '../../../hooks/useContainerSize'
import { ROUTES } from '../../../routes'
import {
  CALENDAR_WEEKDAY_LABELS,
  CALENDAR_WEEKDAY_LABELS_COMPACT,
  dateKey,
  formatCalendarOccurrenceCellTitle,
  formatDayNumber,
  formatEventCount,
  formatHeadingDate,
  formatMonthLabel,
  formatOccurrenceSpan,
} from '../../../utils/calendar/calendarUtils'
import { tagTone } from '../../../utils/calendar/tagPalette'
import { cn } from '../../../utils/shared/cn'
import { CalendarDayNumber, DAY_NUMBER_HEIGHT } from '../../calendar/CalendarDayNumber'
import {
  CalendarDayOccurrences,
  DAY_HEADING_GAP,
  hiddenOccurrencesTitle,
  MONTH_PILL_HEIGHT,
  OCCURRENCE_ROW_GAP,
} from '../../calendar/CalendarDayOccurrences'
import { dayCellTone } from '../../calendar/dayCellTone'
import { ParticipantDots } from '../../calendar/ParticipantDots'
import { RepeatMark } from '../../calendar/RepeatMark'
import { TagEdge } from '../../calendar/TagMarks'
import { type CalendarWidgetView, WidgetViewTabs } from './CalendarWidgetViewTabs'

const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const WEEKDAY_SHORT = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const WEEKDAY_NARROW = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' })

export const DayCalendarWidget = memo(function DayCalendarWidget({
  occurrences,
  day,
}: {
  occurrences: CalendarOccurrence[]
  day: Date
}) {
  return (
    <div className="h-full flex flex-col gap-3">
      <div className="shrink-0">
        <p className="text-sm font-medium text-zinc-100">
          {new Intl.DateTimeFormat(undefined, {
            weekday: 'long',
            month: 'short',
            day: 'numeric',
          }).format(day)}
        </p>
      </div>

      {occurrences.length === 0 ? (
        <EmptyState message="No events today." />
      ) : (
        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {occurrences.map((occurrence) => (
            <article
              key={`${occurrence.event_id}:${occurrence.original_start}`}
              className="flex gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-2"
            >
              <TagEdge tag={occurrence.tag} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <p className="text-xs font-medium text-zinc-100 truncate">{occurrence.title}</p>
                  <ParticipantDots participants={occurrence.participants} size="xs" />
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-zinc-500">
                  <Clock3 size={11} className="shrink-0" />
                  <span className="truncate">{formatOccurrenceSpan(occurrence)}</span>
                  {occurrence.recurring && <RepeatMark />}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
})

/** Room for four pills and their gaps: a listed day past that shows "+N" rather than a wall. */
const LIST_DAY_HEIGHT = 4 * (MONTH_PILL_HEIGHT + OCCURRENCE_ROW_GAP)

export const WeekCalendarWidget = memo(function WeekCalendarWidget({
  dashboardId,
  days,
  occurrencesByDate,
  list = false,
}: {
  dashboardId: string
  days: Date[]
  occurrencesByDate: Map<string, CalendarOccurrence[]>
  /** One full-width row per day, for a widget too narrow for seven readable columns. */
  list?: boolean
}) {
  // Measured because CSS cannot count rows, and one cell answers for all seven: they share a grid
  // track, so the body of the first is the height of every other.
  const [cellBodyRef, cellBody] = useContainerSize({ width: 0, height: 200 })

  return (
    <div className="h-full flex flex-col">
      {/* Listed, each day is as tall as its events, so an empty one is just its heading. Rows are
          `max-content`: an auto row may shrink to its `min-h-0` day, squeezing a busy week. */}
      <div
        className={cn(
          'grid gap-1 flex-1 min-h-0',
          list ? 'auto-rows-max content-start overflow-y-auto' : 'grid-cols-7',
        )}
      >
        {days.map((day, index) => {
          const dayOccurrences = occurrencesByDate.get(dateKey(day)) ?? []
          const isToday = dateKey(day) === dateKey(new Date())

          return (
            <Link
              key={day.toISOString()}
              to={`${ROUTES.calendar}?${new URLSearchParams({ dashboard_id: dashboardId, date: dateKey(day) })}`}
              aria-label={`${formatHeadingDate(day)}: ${formatEventCount(dayOccurrences.length)}. Open day`}
              className={cn(
                '@container rounded-lg border p-1.5 min-h-0 min-w-0 overflow-hidden flex flex-col focus-visible:outline-2 focus-visible:outline-sky-400',
                dayCellTone({ isToday }),
              )}
            >
              <CalendarDayOccurrences
                heading={
                  list ? (
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="w-7 text-[11px] uppercase leading-none text-zinc-500">
                        {WEEKDAY_SHORT.format(day)}
                      </span>
                      <CalendarDayNumber value={formatDayNumber(day)} isToday={isToday} />
                    </div>
                  ) : (
                    <div className="flex min-w-0 flex-1 items-center justify-between gap-1">
                      {/* Three letters, a date and a "+N" need ~52px; one letter needs ~40px; below
                          that the date alone carries the day, and the link's label names it. */}
                      <span className="min-w-0 truncate text-[11px] uppercase text-zinc-500">
                        <span className="@max-[52px]:hidden">{WEEKDAY_SHORT.format(day)}</span>
                        <span className="hidden @min-[40px]:@max-[52px]:inline">
                          {WEEKDAY_NARROW.format(day)}
                        </span>
                      </span>
                      <CalendarDayNumber
                        value={formatDayNumber(day)}
                        isToday={isToday}
                        className="shrink-0"
                      />
                    </div>
                  )
                }
                occurrences={dayOccurrences}
                day={day}
                height={list ? LIST_DAY_HEIGHT : cellBody.height}
                density={list ? 'month' : 'week'}
                measureRef={!list && index === 0 ? cellBodyRef : null}
              />
            </Link>
          )
        })}
      </div>
    </div>
  )
})

/** Mirrors `gap-1` on the month's day grid, and `gap-0.5` when `tight`. */
const MONTH_GRID_GAP = { roomy: 4, tight: 2 } as const
/** A month cell's border and `py-1`, top and bottom. */
const MONTH_CELL_FRAME = 2 + 8
/** What a month cell spends besides its date and pills: its frame, then the heading gap. */
const MONTH_CELL_CHROME = MONTH_CELL_FRAME + DAY_HEADING_GAP

/**
 * Whether a month cell `cellHeight` pixels tall is too short for a pill under its date, and so
 * lays out as one line of date, first title and "+N".
 */
export function monthCellIsOneLine(cellHeight: number): boolean {
  return cellHeight - MONTH_CELL_CHROME - MONTH_PILL_HEIGHT < DAY_NUMBER_HEIGHT
}

export const MonthCalendarWidget = memo(function MonthCalendarWidget({
  dashboardId,
  days,
  occurrencesByDate,
  compact,
  tight,
  monthDate,
  view,
  viewCompact,
  onViewChange,
}: {
  dashboardId: string
  days: Date[]
  occurrencesByDate: Map<string, CalendarOccurrence[]>
  compact: boolean
  /** Tighter spacing around the grid, decided by the widget's size rather than the grid's. */
  tight: boolean
  monthDate: Date
  view: CalendarWidgetView
  viewCompact: boolean
  onViewChange: (value: CalendarWidgetView) => void | Promise<void>
}) {
  const weekdayLabels = compact ? CALENDAR_WEEKDAY_LABELS_COMPACT : CALENDAR_WEEKDAY_LABELS
  // Measured because CSS cannot count rows. The grid rather than a cell: its size is set by the
  // widget and `tight`, never by what the cells hold, so the layout it picks cannot change the
  // measurement that picked it — and equal fractional tracks make every cell's size derivable.
  const [gridRef, grid] = useContainerSize({ width: 0, height: 400 })
  const rows = Math.ceil(days.length / 7)
  const gap = MONTH_GRID_GAP[tight ? 'tight' : 'roomy']
  const cellHeight = (grid.height - gap * (rows - 1)) / rows
  const oneLine = monthCellIsOneLine(cellHeight)
  const bodyHeight = cellHeight - MONTH_CELL_CHROME - DAY_NUMBER_HEIGHT

  return (
    <div className="h-full flex flex-col">
      {/* Margins fixed, so `tight` moves only the gaps inside the grid and never the grid's own
          height — the measurement the layout is chosen from is never one spacing out of date. */}
      <WidgetViewTabs
        label={formatMonthLabel(monthDate)}
        compact={viewCompact}
        value={view}
        onChange={onViewChange}
        className="mb-1"
      />

      <div
        className={cn(
          'grid grid-cols-7 mb-0.5 text-[11px] uppercase tracking-[0.18em] text-zinc-500',
          tight ? 'gap-0.5' : 'gap-1',
        )}
      >
        {weekdayLabels.map((label, index) => (
          <div key={WEEKDAY_KEYS[index]} className="min-w-0 text-center">
            {label}
          </div>
        ))}
      </div>

      <div
        ref={gridRef}
        className={cn(
          'grid grid-cols-7 auto-rows-fr flex-1 min-h-0',
          tight ? 'gap-0.5' : 'gap-1',
          // Unmeasured, the layout is a guess; showing it flashes the wrong one for a frame.
          grid.width === 0 && 'invisible',
        )}
      >
        {days.map((day) => {
          const dayOccurrences = occurrencesByDate.get(dateKey(day)) ?? []
          const inMonth = day.getMonth() === monthDate.getMonth()
          const isToday = dateKey(day) === dateKey(new Date())
          const dayNumber = (
            <CalendarDayNumber
              value={formatDayNumber(day)}
              isToday={isToday}
              dimmed={!inMonth}
              // A one-line row can be shorter than the badge, which then shrinks to fit it.
              className={oneLine ? 'max-h-full' : undefined}
            />
          )

          return (
            <Link
              key={day.toISOString()}
              to={`${ROUTES.calendar}?${new URLSearchParams({ dashboard_id: dashboardId, date: dateKey(day) })}`}
              aria-label={`${formatHeadingDate(day)}: ${formatEventCount(dayOccurrences.length)}. Open day`}
              className={cn(
                'border min-h-0 min-w-0 overflow-hidden flex focus-visible:outline-2 focus-visible:outline-sky-400',
                oneLine
                  ? 'rounded px-0.5 items-center justify-between gap-0.5'
                  : cn('rounded-md py-1 flex-col', tight ? 'px-0.5' : 'px-1'),
                !inMonth && 'opacity-45',
                dayCellTone({ isToday }),
              )}
            >
              {oneLine ? (
                <>
                  <div className="flex shrink-0 items-center self-stretch">{dayNumber}</div>
                  <div className="@container flex min-w-0 flex-1 items-center gap-0.5">
                    {dayOccurrences[0] && (
                      <>
                        <span
                          title={formatCalendarOccurrenceCellTitle(dayOccurrences[0], day)}
                          className={cn(
                            'flex min-w-0 flex-1 rounded px-0.5 text-[11px] leading-3 @max-[36px]:hidden',
                            tagTone(dayOccurrences[0].tag).pill,
                          )}
                        >
                          <span className="min-w-0 flex-1 overflow-hidden whitespace-nowrap fade-end">
                            {dayOccurrences[0].title}
                          </span>
                        </span>
                        {/* Too narrow for a title beside the date and "+N", a dot says there is one. */}
                        <span
                          className={cn(
                            'hidden h-1.5 w-1.5 shrink-0 rounded-full @max-[36px]:block',
                            tagTone(dayOccurrences[0].tag).solid,
                          )}
                        />
                      </>
                    )}
                    {dayOccurrences.length > 1 && (
                      <span
                        className="shrink-0 text-[11px] leading-3 text-zinc-400"
                        title={hiddenOccurrencesTitle(dayOccurrences.slice(1), day)}
                      >
                        +{dayOccurrences.length - 1}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <CalendarDayOccurrences
                  heading={dayNumber}
                  occurrences={dayOccurrences}
                  day={day}
                  height={bodyHeight}
                  density="month"
                />
              )}
            </Link>
          )
        })}
      </div>
    </div>
  )
})

function EmptyState({ message }: { message: string }) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-2 text-center">
      <CalendarDays size={18} className="text-zinc-700" />
      <p className="text-xs text-zinc-600">{message}</p>
    </div>
  )
}
