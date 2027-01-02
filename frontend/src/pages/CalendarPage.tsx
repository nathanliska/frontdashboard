import { CalendarDays, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { CalendarEvent, CalendarOccurrence, UpdateCalendarEventInput } from '../api/calendar'
import type { CalendarEventParticipantResponse } from '../api/generated/contract'
import { CalendarDayNumber } from '../components/calendar/CalendarDayNumber'
import { CalendarDayOccurrences } from '../components/calendar/CalendarDayOccurrences'
import { CalendarEditor } from '../components/calendar/CalendarEditor'
import { CalendarEditorDialog } from '../components/calendar/CalendarEditorDialog'
import { CalendarTrashPanel } from '../components/calendar/CalendarTrashPanel'
import { dayCellTone } from '../components/calendar/dayCellTone'
import { EventDetailsDialog } from '../components/calendar/EventDetailsDialog'
import { OccurrenceCard } from '../components/calendar/OccurrenceCard'
import { occurrenceDateLabel, WhichDatesDialog } from '../components/calendar/WhichDatesDialog'
import { PAGE_HEADER_RESERVE } from '../components/layout/pageHeaderReserve'
import { DashboardSelect } from '../components/ui/DashboardSelect'
import { useContainerSize } from '../hooks/useContainerSize'
import { useInitialDashboardSelection } from '../hooks/useInitialDashboardSelection'
import { useLocalToday } from '../hooks/useLocalDay'
import { usePageTitle } from '../hooks/usePageTitle'
import {
  createCalendarEvent,
  deleteCalendarEvent,
  getCalendarEvent,
  losesChangedDates,
  skipCalendarOccurrence,
  updateCalendarEvent,
  updateCalendarOccurrence,
  useCalendarOccurrences,
} from '../resources/calendarData'
import { confirm } from '../stores/confirm'
import { useDashboardStore } from '../stores/dashboard'
import { toast } from '../stores/toast'
import {
  buildEventUpdateFromDraft,
  buildOccurrenceUpdate,
  buildScheduleFromDraft,
  type CalendarEditorDraft,
  createCalendarEditorDraftFromEvent,
  createDefaultCalendarEditorDraft,
  createDraftFromOccurrence,
  type EditorMode,
} from '../utils/calendar/calendarEditorDraftUtils'
import {
  CALENDAR_WEEKDAY_LABELS,
  calendarWindow,
  DEFAULT_TIMEZONE,
  dateKey,
  formatDayNumber,
  formatEventCount,
  formatHeadingDate,
  formatMonthLabel,
  monthWeeksInView,
  occurrencesForDate,
  startOfDay,
} from '../utils/calendar/calendarUtils'
import { parseCalendarDate } from '../utils/calendar/parseCalendarDate'
import { cn } from '../utils/shared/cn'

type DashboardContext = {
  id: string
  name: string
  canEdit: boolean
}
type CalendarEditorSession = {
  key: number
  mode: EditorMode
  /** What is being edited; `occurrence` when that is one date of the series alone. */
  event: CalendarEvent | null
  occurrence: CalendarOccurrence | null
  initialDraft: CalendarEditorDraft
  initialParticipants: CalendarEventParticipantResponse[]
}

const EMPTY_OCCURRENCES: CalendarOccurrence[] = []

export function CalendarPage() {
  usePageTitle('Calendar · FrontDashboard')
  const [searchParams, setSearchParams] = useSearchParams()
  const dashboards = useDashboardStore((s) => s.summaries)
  const dashboardsLoading = useDashboardStore((s) => s.summariesLoading)
  const [editorSession, setEditorSession] = useState<CalendarEditorSession | null>(null)
  const [editorLoading, setEditorLoading] = useState(false)
  const editorRequestId = useRef(0)
  const [detailsKey, setDetailsKey] = useState<string | null>(null)
  const [askingDates, setAskingDates] = useState<{
    action: 'edit' | 'delete'
    key: string
  } | null>(null)
  const [showTrash, setShowTrash] = useState(false)
  const requestedDate = searchParams.get('date')
  const [dateBase, setDateBase] = useState(requestedDate)
  const [monthCursor, setMonthCursor] = useState(() => parseCalendarDate(requestedDate))
  const [selectedDate, setSelectedDate] = useState(() => parseCalendarDate(requestedDate))
  if (dateBase !== requestedDate) {
    setDateBase(requestedDate)
    setMonthCursor(parseCalendarDate(requestedDate))
    setSelectedDate(parseCalendarDate(requestedDate))
  }
  const requestedDashboardId = searchParams.get('dashboard_id')
  const [activeDashboardId, setActiveDashboardId, selectionReady] = useInitialDashboardSelection(
    requestedDashboardId,
    'Could not load dashboards for calendar.',
  )
  const effectiveActiveDashboardId = useMemo(() => {
    if (!selectionReady) return null
    if (activeDashboardId && dashboards.some((dashboard) => dashboard.id === activeDashboardId)) {
      return activeDashboardId
    }
    return dashboards[0]?.id ?? null
  }, [activeDashboardId, dashboards, selectionReady])
  const occurrenceWindow = useMemo(() => {
    if (!effectiveActiveDashboardId) return null
    return calendarWindow(monthCursor)
  }, [effectiveActiveDashboardId, monthCursor])
  const occurrencesQuery = useCalendarOccurrences(
    occurrenceWindow?.start ?? null,
    occurrenceWindow?.end ?? null,
    effectiveActiveDashboardId,
  )
  const occurrences = occurrencesQuery.data ?? EMPTY_OCCURRENCES
  const { loading, error: occurrencesError, refetch: refetchOccurrences } = occurrencesQuery
  const monthDays = useMemo(() => monthWeeksInView(monthCursor), [monthCursor])
  // Measured because CSS cannot count rows, and one cell answers for all of them: `auto-rows-fr`
  // gives every cell the same height, so the body of the first is the height of every other.
  const [cellBodyRef, cellBody] = useContainerSize({ width: 0, height: 96 })
  const selectedOccurrences = useMemo(
    () => occurrencesForDate(occurrences, selectedDate),
    [occurrences, selectedDate],
  )
  // Read back from the listing, so an edit made elsewhere shows here and a delete closes it.
  const detailsOccurrence = detailsKey
    ? occurrences.find((occurrence) => occurrenceKey(occurrence) === detailsKey)
    : undefined
  // Forgotten rather than left unmatched, or undoing the delete would open the details again.
  if (detailsKey && !detailsOccurrence) setDetailsKey(null)
  const askingOccurrence = askingDates
    ? occurrences.find((occurrence) => occurrenceKey(occurrence) === askingDates.key)
    : undefined
  if (askingDates && !askingOccurrence) setAskingDates(null)
  const today = useLocalToday()
  const activeDashboard = useMemo<DashboardContext | null>(() => {
    const summary = dashboards.find((d) => d.id === effectiveActiveDashboardId)
    return summary ? { id: summary.id, name: summary.name, canEdit: summary.can_edit } : null
  }, [dashboards, effectiveActiveDashboardId])
  // Read-only until the role is known, so a control is never offered and then withdrawn.
  const canEdit = activeDashboard?.canEdit === true

  const setDashboardParam = useCallback(
    (dashboardId: string | null) => {
      setSearchParams(
        (params) => {
          if (dashboardId) params.set('dashboard_id', dashboardId)
          else params.delete('dashboard_id')
          return params
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  useEffect(() => {
    if (!selectionReady) return
    if (effectiveActiveDashboardId !== activeDashboardId)
      setDashboardParam(effectiveActiveDashboardId)
  }, [activeDashboardId, effectiveActiveDashboardId, setDashboardParam, selectionReady])

  // Both are read only when a close is asked for, so neither needs to redraw the page.
  const editorUnsaved = useRef(false)
  const editorSaving = useRef(false)
  const noteEditorUnsaved = useCallback((unsaved: boolean) => {
    editorUnsaved.current = unsaved
  }, [])

  const closeEditor = useCallback(() => {
    editorUnsaved.current = false
    editorRequestId.current += 1
    setEditorLoading(false)
    setEditorSession(null)
  }, [])

  /** Every way out of the editor short of saving it: Escape, a click outside, Close and Cancel. */
  const requestCloseEditor = useCallback(async () => {
    // A save under way closes the editor itself, or leaves it open to try again.
    if (editorSaving.current) return
    if (
      editorUnsaved.current &&
      !(await confirm('Discard your changes?', {
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
      }))
    )
      return
    closeEditor()
  }, [closeEditor])

  function openCreateEditor() {
    editorRequestId.current += 1
    setEditorLoading(false)
    setEditorSession({
      key: editorRequestId.current,
      mode: 'create',
      event: null,
      occurrence: null,
      initialDraft: createDefaultCalendarEditorDraft(selectedDate),
      initialParticipants: [],
    })
  }

  async function openEditEditor(eventId: string, occurrence: CalendarOccurrence | null = null) {
    editorRequestId.current += 1
    const requestId = editorRequestId.current
    setEditorLoading(true)
    setEditorSession(null)

    try {
      const event = await getCalendarEvent(eventId)
      if (editorRequestId.current !== requestId) return
      setActiveDashboardId(event.dashboard_id)
      setEditorLoading(false)
      setEditorSession({
        key: requestId,
        mode: 'edit',
        event,
        occurrence,
        initialDraft: occurrence
          ? createDraftFromOccurrence(occurrence)
          : createCalendarEditorDraftFromEvent(event),
        initialParticipants: event.participants,
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load event.')
      if (editorRequestId.current !== requestId) return
      setEditorLoading(false)
      setEditorSession(null)
    }
  }

  async function confirmDelete(occurrence: CalendarOccurrence) {
    const label = occurrence.recurring ? 'Delete this entire series?' : 'Delete this event?'
    if (!(await confirm(label))) return
    setDetailsKey(null)
    try {
      await deleteCalendarEvent(occurrence.event_id, effectiveActiveDashboardId)
    } catch {
      // The resource already said so in a toast, and the event is still on the calendar.
    }
  }

  const handleEditorSubmit = useCallback(
    async (draft: CalendarEditorDraft) => {
      const trimmedTitle = draft.title.trim()
      if (!trimmedTitle || !effectiveActiveDashboardId || !editorSession) return

      editorSaving.current = true
      try {
        const { event, occurrence, initialDraft } = editorSession
        if (event && occurrence) {
          await updateCalendarOccurrence(
            event.id,
            event.dashboard_id,
            buildOccurrenceUpdate(draft, occurrence, event, DEFAULT_TIMEZONE),
          )
        } else if (event) {
          await saveEvent(
            event.id,
            buildEventUpdateFromDraft(draft, initialDraft, DEFAULT_TIMEZONE),
          )
        } else {
          const { recurrence, ...schedule } = buildScheduleFromDraft(draft)
          await createCalendarEvent({
            dashboard_id: effectiveActiveDashboardId,
            title: trimmedTitle,
            description: draft.description.trim() || undefined,
            location: draft.eventLocation.trim() || undefined,
            ...schedule,
            timezone: DEFAULT_TIMEZONE,
            recurrence: recurrence ?? undefined,
            participants: draft.participants,
            tag_id: draft.tagId ?? undefined,
          })
        }
      } catch {
        return
      } finally {
        editorSaving.current = false
      }

      closeEditor()
    },
    [closeEditor, editorSession, effectiveActiveDashboardId],
  )

  return (
    <div className="flex min-h-full flex-col gap-4 xl:h-full">
      <div className="flex flex-col gap-2 shrink-0">
        <div className={cn('flex items-center gap-2 min-w-0 min-h-10', PAGE_HEADER_RESERVE)}>
          <h1 className="min-w-0 flex-1 text-xl font-semibold text-zinc-100 truncate">Calendar</h1>
          <DashboardSelect
            value={effectiveActiveDashboardId}
            dashboards={dashboards}
            disabled={dashboardsLoading || dashboards.length === 0}
            onChange={(nextDashboardId) => {
              setActiveDashboardId(nextDashboardId)
              setDashboardParam(nextDashboardId)
            }}
          />
        </div>
        {!activeDashboard && (
          <p className="text-sm text-zinc-500">Choose a dashboard to view and edit its events.</p>
        )}
      </div>

      <div className="grid gap-4 xl:min-h-0 xl:flex-1 xl:grid-cols-[1.35fr_0.9fr]">
        <section className="h-[430px] min-h-0 shrink-0 rounded-2xl border border-zinc-800 bg-zinc-900/70 overflow-hidden flex flex-col sm:h-[560px] xl:h-auto xl:shrink">
          <div className="flex items-center justify-between border-b border-zinc-800 px-3 sm:px-4 py-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setMonthCursor(
                    (current) => new Date(current.getFullYear(), current.getMonth() - 1, 1),
                  )
                }
                className="rounded-lg p-2 text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
                aria-label="Previous month"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setMonthCursor(today)
                  setSelectedDate(today)
                }}
                className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
              >
                Today
              </button>
            </div>
            <div className="text-center">
              <h2 className="text-sm font-semibold text-zinc-100">
                {formatMonthLabel(monthCursor)}
              </h2>
              {/* A phone shows the dashboard picker right above; the line would only repeat it. */}
              <p className={cn('text-xs text-zinc-500', activeDashboard && 'hidden sm:block')}>
                {activeDashboard
                  ? `Events on ${activeDashboard.name}`
                  : 'Choose a dashboard to load events'}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setMonthCursor(
                  (current) => new Date(current.getFullYear(), current.getMonth() + 1, 1),
                )
              }
              className="rounded-lg p-2 text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
              aria-label="Next month"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div className="grid grid-cols-7 border-b border-zinc-800">
            <div className="col-span-7 px-1 sm:px-3 pt-1 sm:pt-3">
              <div className="grid grid-cols-7 gap-0.5 sm:gap-1">
                {CALENDAR_WEEKDAY_LABELS.map((label) => (
                  <div
                    key={label}
                    className="min-w-0 px-1 py-1 text-center text-[11px] uppercase tracking-[0.18em] text-zinc-500"
                  >
                    {label}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="flex flex-1 min-h-0 items-center justify-center">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-zinc-700 border-t-zinc-400" />
            </div>
          ) : occurrencesError ? (
            // A failed window fetch must not render as an eventless month.
            <div className="flex flex-1 min-h-0 flex-col items-center justify-center gap-2">
              <p className="text-sm text-zinc-500">Couldn&apos;t load events for this window.</p>
              <button
                type="button"
                onClick={refetchOccurrences}
                className="rounded border border-zinc-800 px-2.5 py-1 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
              >
                Try again
              </button>
            </div>
          ) : (
            <div className="flex-1 min-h-0 p-1 sm:p-3">
              <div className="grid h-full grid-cols-7 auto-rows-fr gap-0.5 sm:gap-1">
                {monthDays.map((day, index) => {
                  const dayOccurrences = occurrencesForDate(occurrences, day)
                  const inMonth = day.getMonth() === monthCursor.getMonth()
                  const isSelected = dateKey(day) === dateKey(selectedDate)
                  const isToday = dateKey(day) === dateKey(today)
                  return (
                    <button
                      key={day.toISOString()}
                      type="button"
                      onClick={() => setSelectedDate(startOfDay(day))}
                      aria-label={`${formatHeadingDate(day)}: ${formatEventCount(dayOccurrences.length)}. Show day`}
                      className="group min-h-0 min-w-0 appearance-none bg-transparent p-0 text-left"
                    >
                      <div
                        className={cn(
                          'flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-md border p-0.5 sm:p-1 transition-colors',
                          // A hover variant outranks the selected tone, and the pointer is still on
                          // the day it just picked — so the selection would only show once it left.
                          !isSelected && 'group-hover:border-zinc-700 group-hover:bg-zinc-900/80',
                          'group-focus-visible:border-zinc-400 group-focus-visible:ring-1 group-focus-visible:ring-zinc-400/40',
                          dayCellTone({ isToday, isSelected }),
                        )}
                      >
                        <CalendarDayOccurrences
                          heading={
                            <CalendarDayNumber
                              value={formatDayNumber(day)}
                              isToday={isToday}
                              isSelected={isSelected}
                              dimmed={!inMonth}
                              page
                            />
                          }
                          occurrences={dayOccurrences}
                          day={day}
                          height={cellBody.height}
                          density="month"
                          measureRef={index === 0 ? cellBodyRef : null}
                        />
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </section>

        <section className="min-h-0 rounded-2xl border border-zinc-800 bg-zinc-900/70 overflow-hidden flex flex-col sm:max-h-[520px] xl:max-h-none">
          <div className="border-b border-zinc-800 px-3 sm:px-4 py-4">
            {/* Wraps so the buttons drop under the date on a narrow panel instead of squeezing it. */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-zinc-100">
                    {showTrash ? 'Trash' : formatHeadingDate(selectedDate)}
                  </h2>
                  {!showTrash && dateKey(selectedDate) === dateKey(today) && (
                    <span className="rounded-full border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[11px] uppercase tracking-[0.14em] text-zinc-400">
                      Today
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-500">
                  {showTrash
                    ? 'Deleted events, restorable for 30 days'
                    : selectedOccurrences.length === 0
                      ? null
                      : `${selectedOccurrences.length} event${selectedOccurrences.length === 1 ? '' : 's'}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowTrash((value) => !value)}
                  disabled={dashboardsLoading || !effectiveActiveDashboardId}
                  aria-pressed={showTrash}
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100 disabled:cursor-not-allowed disabled:text-zinc-600 aria-pressed:border-zinc-700 aria-pressed:text-zinc-100"
                >
                  <Trash2 size={14} />
                  {showTrash ? 'Back' : 'Trash'}
                </button>
                {activeDashboard && !canEdit && (
                  <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.18em] text-zinc-400">
                    View only
                  </span>
                )}
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      if (editorSession?.mode === 'create') {
                        closeEditor()
                        return
                      }
                      setShowTrash(false)
                      openCreateEditor()
                    }}
                    disabled={dashboardsLoading || !effectiveActiveDashboardId}
                    className="shrink-0 flex items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-2 text-xs font-medium text-zinc-950 hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus size={14} />
                    {editorSession?.mode === 'create' ? 'Close' : 'Add event'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Keyed so another day, or the trash, opens at its top instead of where this one was. */}
          <div
            key={showTrash ? 'trash' : dateKey(selectedDate)}
            className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4"
          >
            {showTrash ? (
              <CalendarTrashPanel dashboardId={effectiveActiveDashboardId} canEdit={canEdit} />
            ) : selectedOccurrences.length > 0 ? (
              <div className="space-y-2">
                {selectedOccurrences.map((occurrence) => (
                  <OccurrenceCard
                    key={occurrenceKey(occurrence)}
                    occurrence={occurrence}
                    onOpen={() => setDetailsKey(occurrenceKey(occurrence))}
                  />
                ))}
              </div>
            ) : (
              <SelectedDayEmptyState activeDashboardName={activeDashboard?.name} />
            )}
          </div>
        </section>
      </div>

      {detailsOccurrence && (
        <EventDetailsDialog
          occurrence={detailsOccurrence}
          onClose={() => setDetailsKey(null)}
          onEdit={
            canEdit
              ? () => {
                  setDetailsKey(null)
                  if (detailsOccurrence.recurring)
                    setAskingDates({ action: 'edit', key: occurrenceKey(detailsOccurrence) })
                  else void openEditEditor(detailsOccurrence.event_id)
                }
              : undefined
          }
          onDelete={
            canEdit
              ? () => {
                  if (!detailsOccurrence.recurring) return void confirmDelete(detailsOccurrence)
                  setDetailsKey(null)
                  setAskingDates({ action: 'delete', key: occurrenceKey(detailsOccurrence) })
                }
              : undefined
          }
        />
      )}

      {askingDates && askingOccurrence && (
        <WhichDatesDialog
          action={askingDates.action}
          occurrence={askingOccurrence}
          onClose={() => setAskingDates(null)}
          onOne={() => {
            setAskingDates(null)
            if (askingDates.action === 'edit')
              void openEditEditor(askingOccurrence.event_id, askingOccurrence)
            else void skipCalendarOccurrence(askingOccurrence, effectiveActiveDashboardId)
          }}
          onAll={() => {
            setAskingDates(null)
            if (askingDates.action === 'edit') void openEditEditor(askingOccurrence.event_id)
            else void confirmDelete(askingOccurrence)
          }}
        />
      )}

      {(editorLoading || editorSession) && (
        <CalendarEditorDialog
          title={editorSession?.mode === 'edit' ? 'Edit event' : 'Add event'}
          onClose={requestCloseEditor}
        >
          {editorLoading && <CalendarEditorLoading />}

          {editorSession && (
            <CalendarEditor
              key={editorSession.key}
              mode={editorSession.mode}
              initialDraft={editorSession.initialDraft}
              dashboardId={effectiveActiveDashboardId}
              initialParticipants={editorSession.initialParticipants}
              onlyDate={
                editorSession.occurrence ? occurrenceDateLabel(editorSession.occurrence) : undefined
              }
              selectedDate={editorSession.mode === 'create' ? selectedDate : null}
              activeDashboardName={activeDashboard?.name}
              onClose={requestCloseEditor}
              onUnsavedChange={noteEditorUnsaved}
              onSubmit={handleEditorSubmit}
            />
          )}
        </CalendarEditorDialog>
      )}
    </div>
  )
}

/** Save an event, asking first where that would lose dates of its series changed on their own. */
async function saveEvent(eventId: string, input: UpdateCalendarEventInput): Promise<void> {
  try {
    await updateCalendarEvent(eventId, input)
  } catch (error) {
    if (!losesChangedDates(error)) throw error
    const agreed = await confirm(error.message, {
      confirmLabel: 'Save anyway',
      cancelLabel: 'Keep editing',
    })
    if (!agreed) throw error
    await updateCalendarEvent(eventId, { ...input, drop_changed_dates: true })
  }
}

function occurrenceKey(occurrence: CalendarOccurrence): string {
  return `${occurrence.event_id}:${occurrence.original_start}`
}

function CalendarEditorLoading() {
  return (
    <div className="grid gap-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-zinc-200">Loading event</p>
          <p className="text-xs text-zinc-500">Fetching the latest event details.</p>
        </div>
      </div>
      <div className="flex items-center justify-center py-10">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-zinc-700 border-t-zinc-400" />
      </div>
    </div>
  )
}

function SelectedDayEmptyState({
  activeDashboardName,
  compact = false,
}: {
  activeDashboardName?: string
  compact?: boolean
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center text-zinc-600',
        compact ? 'rounded-xl border border-dashed border-zinc-800 px-4 py-5' : 'h-full',
      )}
    >
      <CalendarDays size={compact ? 20 : 24} className="mb-3 text-zinc-700" />
      <p className="text-sm">
        {activeDashboardName
          ? 'Nothing scheduled for this dashboard on this day.'
          : 'Choose a dashboard to view events.'}
      </p>
    </div>
  )
}
