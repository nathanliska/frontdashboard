import { X } from 'lucide-react'
import { type FormEvent, memo, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { CalendarEventParticipantResponse } from '../../api/generated/contract'
import {
  type CalendarEditorDraft,
  daysBetweenDateValues,
  draftsDiffer,
  type EditorMode,
  exclusiveAllDayEnd,
  formatRecurrenceSummary,
  getRecurringOverlapWarning,
  inclusiveAllDayEndDate,
  type RecurrenceMode,
  type RepeatChoice,
  type RepeatRule,
  repeatChoiceFromDraft,
  repeatPresetRule,
  shiftDateValue,
  syncCreateDraftToSelectedDate,
} from '../../utils/calendar/calendarEditorDraftUtils'
import {
  formatDuration,
  getDurationMinutes,
} from '../../utils/calendar/calendarEditorDurationUtils'
import { toLocalInputValue } from '../../utils/calendar/calendarUtils'
import { cn } from '../../utils/shared/cn'
import { ErrorMessage } from '../ui/ErrorMessage'
import { CalendarEditorParticipantsSection } from './CalendarEditorParticipantsSection'
import { CalendarEditorRepeatSection } from './CalendarEditorRepeatSection'
import { CalendarEditorTagSection } from './CalendarEditorTagSection'
import { EDITOR_LABEL_CLASS, EDITOR_LABEL_INDENT, editorInputClass } from './calendarEditorStyles'

export const CalendarEditor = memo(function CalendarEditor({
  mode,
  initialDraft,
  selectedDate,
  activeDashboardName,
  dashboardId = null,
  initialParticipants = [],
  onlyDate,
  onClose,
  onUnsavedChange,
  onSubmit,
}: {
  mode: EditorMode
  initialDraft: CalendarEditorDraft
  selectedDate?: Date | null
  activeDashboardName?: string
  dashboardId?: string | null
  initialParticipants?: CalendarEventParticipantResponse[]
  /** Names the one date of a series being edited, and hides what every date shares. */
  onlyDate?: string
  /** Asks to close; whoever owns the dialog decides, knowing what `onUnsavedChange` last said. */
  onClose: () => void
  /** Told whether closing now would lose an edit, when that changes. */
  onUnsavedChange?: (unsaved: boolean) => void
  onSubmit: (draft: CalendarEditorDraft) => Promise<void>
}) {
  const [title, setTitle] = useState(initialDraft.title)
  const [participants, setParticipants] = useState(initialDraft.participants)
  const [tagId, setTagId] = useState(initialDraft.tagId)
  const [description, setDescription] = useState(initialDraft.description)
  const [eventLocation, setEventLocation] = useState(initialDraft.eventLocation)
  const [startsAt, setStartsAt] = useState(initialDraft.startsAt)
  const [endsAt, setEndsAt] = useState(initialDraft.endsAt)
  const [allDay, setAllDay] = useState(initialDraft.allDay)
  const [lastWholeStart, setLastWholeStart] = useState(initialDraft.startsAt)
  // An all-day end that can't be used yet: half typed, or before the start. Shown as it stands, as
  // putting the real end back between keys would undo the typing; the field's `min` refuses it.
  const [unusableEndDate, setUnusableEndDate] = useState<string | null>(null)
  const [repeatChoice, setRepeatChoice] = useState(() => repeatChoiceFromDraft(initialDraft))
  const [recurrenceMode, setRecurrenceMode] = useState<RecurrenceMode>(initialDraft.recurrenceMode)
  const [recurrenceInterval, setRecurrenceInterval] = useState(initialDraft.recurrenceInterval)
  const [recurrenceWeekdays, setRecurrenceWeekdays] = useState(initialDraft.recurrenceWeekdays)
  const [recurrenceEndsOn, setRecurrenceEndsOn] = useState(initialDraft.recurrenceEndsOn)
  const [showLocation, setShowLocation] = useState(Boolean(initialDraft.eventLocation))
  const [showNotes, setShowNotes] = useState(Boolean(initialDraft.description))
  const [keepEndDate, setKeepEndDate] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const titleRef = useRef<HTMLInputElement>(null)
  // A field to focus once it mounts: one a "+" link revealed, or a control the layout just moved
  // between one time row and separate Start/End rows (FDR-006, editor).
  const pendingFocus = useRef<FocusTarget | null>(null)

  // Radix would otherwise land on the close button, the first tabbable in the panel. Not for a touch
  // screen opening an existing event: the keyboard would cover half the sheet, whatever the edit.
  useEffect(() => {
    if (mode === 'edit' && window.matchMedia?.('(pointer: coarse)').matches) return
    titleRef.current?.focus()
  }, [mode])

  const editsSeries = mode === 'edit' && initialDraft.recurrenceMode !== 'none'
  const dashboardLabel = activeDashboardName ?? 'the selected dashboard'
  const [startDate = '', startTime = ''] = startsAt.split('T')
  const [endDate = '', endTime = ''] = endsAt.split('T')
  const isRepeating = recurrenceMode !== 'none'
  // The rule stops at the last second of its end date, so any day from the start's own on is valid.
  const recurrenceEndError =
    isRepeating && recurrenceEndsOn && recurrenceEndsOn < startDate
      ? 'Repeat end date must be on or after the start date.'
      : null
  const recurrenceIntervalNumber = Math.max(Number(recurrenceInterval) || 1, 1)
  const parsedStart = new Date(startsAt)
  const parsedEnd = new Date(endsAt)
  const hasValidStart = !Number.isNaN(parsedStart.getTime())
  const hasValidEnd = !Number.isNaN(parsedEnd.getTime())
  const scheduleError =
    !allDay && hasValidStart && hasValidEnd && parsedEnd <= parsedStart
      ? 'End time must be after the start time.'
      : null
  // A start typed by keyboard is blank between keys, then in year 0002. Until it is whole, the
  // event's length and the layout that follows from it are read from the last start that was.
  const measuredStart = isWhole(startsAt, allDay) ? startsAt : lastWholeStart
  const measuredStartDate = measuredStart.slice(0, 10)
  const durationMinutes = getDurationMinutes(measuredStart, endsAt)
  const allDayEndDate = inclusiveAllDayEndDate(measuredStart, endsAt)
  const allDaySpanDays =
    isDateValue(measuredStartDate) &&
    isDateValue(allDayEndDate) &&
    allDayEndDate >= measuredStartDate
      ? daysBetweenDateValues(measuredStartDate, allDayEndDate) + 1
      : null
  // A timed event ending on another day has to show that day, or the end time reads as today's.
  // Once touched it stays, so editing it back to the start day doesn't pull it from under focus.
  const showEndDate = keepEndDate || endDate !== (measuredStartDate || startDate)
  const splitRows = !allDay && showEndDate
  const overlapWarning = !isRepeating
    ? null
    : getRecurringOverlapWarning(
        startsAt,
        allDay ? exclusiveAllDayEnd(allDayEndDate) : endsAt,
        recurrenceMode,
        recurrenceInterval,
      )
  // Shown only where the controls don't already read as the sentence: picked weekdays or an end
  // date. Never beside an error, where it would describe a schedule that can't be saved.
  const showRecurrenceSummary =
    repeatChoice === 'custom' &&
    (recurrenceMode === 'weekly' || Boolean(recurrenceEndsOn)) &&
    !recurrenceEndError
  const recurrenceSummary = formatRecurrenceSummary(
    recurrenceMode,
    recurrenceIntervalNumber,
    recurrenceWeekdays,
    recurrenceEndsOn,
  )

  const draft: CalendarEditorDraft = {
    title,
    description,
    eventLocation,
    startsAt,
    endsAt,
    allDay,
    recurrenceMode,
    recurrenceInterval,
    recurrenceWeekdays,
    recurrenceEndsOn,
    participants,
    tagId,
  }
  // A new event is moved to the picked day as it opens, which is not an edit anyone made.
  const untouchedDraft =
    mode === 'create' && selectedDate
      ? { ...initialDraft, ...syncCreateDraftToSelectedDate({ ...initialDraft, selectedDate }) }
      : initialDraft
  const unsaved = draftsDiffer(draft, untouchedDraft)
  useEffect(() => onUnsavedChange?.(unsaved), [onUnsavedChange, unsaved])

  const syncSelectedCreateDate = useEffectEvent((nextSelectedDate: Date) => {
    const syncedDraft = syncCreateDraftToSelectedDate({
      selectedDate: nextSelectedDate,
      startsAt,
      endsAt,
      recurrenceMode,
      recurrenceWeekdays,
    })

    if (syncedDraft.startsAt !== startsAt) setStartsAt(syncedDraft.startsAt)
    if (syncedDraft.endsAt !== endsAt) setEndsAt(syncedDraft.endsAt)
    if (syncedDraft.recurrenceWeekdays !== recurrenceWeekdays)
      setRecurrenceWeekdays(syncedDraft.recurrenceWeekdays)
  })

  useEffect(() => {
    if (mode !== 'create' || !selectedDate) return
    syncSelectedCreateDate(selectedDate)
  }, [mode, selectedDate])

  function toggleRecurrenceWeekday(weekday: number) {
    setRecurrenceWeekdays((current) => {
      if (current.includes(weekday)) {
        if (current.length === 1) return current
        return current.filter((value) => value !== weekday)
      }
      return [...current, weekday]
    })
  }

  function seedWeekday(mode: RecurrenceMode, date: string) {
    if (mode === 'weekly' && recurrenceWeekdays.length === 0) {
      setRecurrenceWeekdays(repeatPresetRule('weekly', date).recurrenceWeekdays)
    }
  }

  function handleRepeatChoiceChange(choice: RepeatChoice) {
    setRepeatChoice(choice)
    // Custom starts from the rule it was opened on, or from weekly when there was none.
    if (choice === 'custom' && isRepeating) return
    applyRepeatRule(repeatPresetRule(choice === 'custom' ? 'weekly' : choice, startDate))
  }

  function applyRepeatRule(rule: RepeatRule) {
    setRecurrenceMode(rule.recurrenceMode)
    setRecurrenceInterval(rule.recurrenceInterval)
    setRecurrenceWeekdays(rule.recurrenceWeekdays)
  }

  function handleStartsAtChange(value: string) {
    setStartsAt(value)
    // The menu names the new date's weekday at once, so the rule has to move with it.
    if (repeatChoice === 'custom') seedWeekday(recurrenceMode, value.slice(0, 10))
    else applyRepeatRule(repeatPresetRule(repeatChoice, value.slice(0, 10)))
    setLastWholeStart(measuredStart)
    setUnusableEndDate(null)
    if (!isWhole(value, allDay)) return
    if (allDay) {
      if (allDaySpanDays == null) return
      setEndsAt(exclusiveAllDayEnd(shiftDateValue(value.slice(0, 10), allDaySpanDays - 1)))
    } else if (durationMinutes != null) {
      const newEnd = new Date(value)
      newEnd.setMinutes(newEnd.getMinutes() + durationMinutes)
      setEndsAt(toLocalInputValue(newEnd))
    }
  }

  function handleEndsAtChange(value: string) {
    setEndsAt(value)
    // An end picked while the start is unfinished is meant as it stands, not as a new length.
    if (!isWhole(startsAt, allDay)) setLastWholeStart('')
  }

  function handleAllDayEndChange(date: string) {
    const usable = isWhole(date, true) && date >= startDate
    setUnusableEndDate(usable ? null : date)
    if (usable) handleEndsAtChange(exclusiveAllDayEnd(date))
  }

  function handleRecurrenceModeChange(value: RecurrenceMode) {
    setRecurrenceMode(value)
    seedWeekday(value, startDate)
  }

  // Empty is allowed so a number can be retyped; it saves as 1. The cap is the API's.
  function handleRecurrenceIntervalChange(value: string) {
    const nextValue = Number(value)
    if (value !== '' && (!Number.isFinite(nextValue) || nextValue < 1)) return
    setRecurrenceInterval(value === '' ? '' : String(Math.min(Math.floor(nextValue), MAX_INTERVAL)))
  }

  function revealField(field: FocusTarget) {
    pendingFocus.current = field
    if (field === 'location') setShowLocation(true)
    else if (field === 'notes') setShowNotes(true)
    else setKeepEndDate(true)
  }

  function focusIfPending(field: FocusTarget, element: HTMLElement | null) {
    if (!element || pendingFocus.current !== field) return
    pendingFocus.current = null
    element.focus()
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (scheduleError || recurrenceEndError || submitting) return
    setSubmitting(true)
    try {
      await onSubmit({
        ...draft,
        endsAt: allDay ? exclusiveAllDayEnd(allDayEndDate) : endsAt,
      })
    } finally {
      setSubmitting(false)
    }
  }

  const startTimeInput = (
    <input
      ref={(element) => focusIfPending('startTime', element)}
      type="time"
      value={startTime}
      onChange={(event) => {
        pendingFocus.current = 'startTime'
        handleStartsAtChange(`${startDate}T${event.target.value}`)
      }}
      aria-label="Start time"
      className={cn(editorInputClass(), DATE_SIZING)}
      required
    />
  )
  const endTimeInput = (
    <input
      type="time"
      value={endTime}
      onChange={(event) => handleEndsAtChange(`${endDate}T${event.target.value}`)}
      aria-label="End time"
      aria-invalid={scheduleError ? true : undefined}
      aria-describedby={scheduleError ? 'event-schedule-error' : undefined}
      className={cn(editorInputClass(Boolean(scheduleError)), DATE_SIZING)}
      required
    />
  )
  const allDaySwitch = (
    <AllDaySwitch
      allDay={allDay}
      inputRef={(element) => focusIfPending('allDay', element)}
      onAllDayChange={(checked) => {
        pendingFocus.current = 'allDay'
        setAllDay(checked)
        setUnusableEndDate(null)
      }}
    />
  )
  const durationText = durationMinutes != null && (
    <span className="text-xs text-zinc-500">{formatDuration(durationMinutes)}</span>
  )

  return (
    <form onSubmit={(event) => void handleSubmit(event)} aria-busy={submitting}>
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-4">
        <p className="min-w-0 truncate text-xs text-zinc-500">
          <span className="font-medium text-zinc-300">
            {mode === 'create'
              ? 'New event'
              : onlyDate
                ? `Edit ${onlyDate} only`
                : editsSeries
                  ? 'Edit series'
                  : 'Edit event'}
          </span>{' '}
          · {dashboardLabel}
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-m-1 inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
        >
          <X size={16} />
        </button>
      </div>

      <div className="grid gap-3.5 px-4 pb-4 pt-1">
        <input
          ref={titleRef}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-900/60 px-3.5 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:bg-zinc-900 focus:outline-none sm:h-10 sm:text-sm"
          placeholder="Event title"
          aria-label="Event title"
          required
        />

        <div className="grid gap-2">
          {/* Slots stay in place across layouts so the start date keeps its element and focus. */}
          <div className="flex items-center gap-2">
            {splitRows && <RowLabel>Start</RowLabel>}
            <input
              type="date"
              value={startDate}
              min={EARLIEST_DATE}
              max={LATEST_DATE}
              onChange={(event) =>
                handleStartsAtChange(`${event.target.value}T${allDay ? '00:00' : startTime}`)
              }
              aria-label="Start date"
              className={cn(editorInputClass(), DATE_SIZING)}
              required
            />
            {splitRows && startTimeInput}
            {!allDay && !showEndDate && (
              <button
                type="button"
                onClick={() => revealField('endDate')}
                className="py-1.5 text-xs text-zinc-500 transition-colors hover:text-zinc-300"
              >
                + End date
              </button>
            )}
            {!splitRows && allDaySwitch}
          </div>

          {allDay ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-zinc-500">to</span>
              <input
                type="date"
                value={unusableEndDate ?? allDayEndDate}
                min={startDate}
                max={LATEST_DATE}
                onChange={(event) => handleAllDayEndChange(event.target.value)}
                aria-label="End date"
                className={cn(editorInputClass(), DATE_SIZING)}
                required
              />
              {allDaySpanDays != null && (
                <span className="text-xs text-zinc-500">
                  {formatDuration(allDaySpanDays * 60 * 24)}
                </span>
              )}
            </div>
          ) : splitRows ? (
            <>
              <div className="flex items-center gap-2">
                <RowLabel>End</RowLabel>
                <input
                  ref={(element) => focusIfPending('endDate', element)}
                  type="date"
                  value={endDate}
                  min={startDate}
                  max={LATEST_DATE}
                  onChange={(event) => {
                    setKeepEndDate(true)
                    handleEndsAtChange(`${event.target.value}T${endTime}`)
                  }}
                  aria-label="End date"
                  className={cn(editorInputClass(), DATE_SIZING)}
                  required
                />
                {endTimeInput}
              </div>
              {/* All day has no room on the Start row on a phone; the duration shares its line. */}
              <div className={cn('flex items-center gap-2', EDITOR_LABEL_INDENT)}>
                {durationText}
                {allDaySwitch}
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {startTimeInput}
              <span className="select-none text-zinc-600">–</span>
              {endTimeInput}
              {durationText}
            </div>
          )}
          <ErrorMessage id="event-schedule-error">{scheduleError}</ErrorMessage>
        </div>

        {!onlyDate && (
          <CalendarEditorRepeatSection
            repeatChoice={repeatChoice}
            startDate={startDate}
            recurrenceMode={recurrenceMode}
            recurrenceInterval={recurrenceInterval}
            recurrenceEndsOn={recurrenceEndsOn}
            recurrenceEndError={recurrenceEndError}
            recurrenceWeekdays={recurrenceWeekdays}
            recurrenceSummary={showRecurrenceSummary ? recurrenceSummary : ''}
            onRepeatChoiceChange={handleRepeatChoiceChange}
            onRecurrenceIntervalChange={handleRecurrenceIntervalChange}
            onRecurrenceModeChange={handleRecurrenceModeChange}
            onRecurrenceEndsOnChange={setRecurrenceEndsOn}
            onToggleRecurrenceWeekday={toggleRecurrenceWeekday}
          />
        )}

        {overlapWarning && (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
            {overlapWarning}
          </p>
        )}

        {!onlyDate && (
          <>
            <CalendarEditorParticipantsSection
              dashboardId={dashboardId}
              selected={participants}
              initialParticipants={initialParticipants}
              onToggle={(userId) =>
                setParticipants((current) =>
                  current.includes(userId)
                    ? current.filter((id) => id !== userId)
                    : [...current, userId],
                )
              }
            />

            <CalendarEditorTagSection
              dashboardId={dashboardId}
              selected={tagId}
              onChange={setTagId}
            />
          </>
        )}

        {showLocation && (
          <input
            ref={(element) => focusIfPending('location', element)}
            value={eventLocation}
            onChange={(event) => setEventLocation(event.target.value)}
            aria-label="Location"
            placeholder="Location"
            className={cn(editorInputClass(), 'w-full')}
          />
        )}
        {showNotes && (
          <textarea
            ref={(element) => focusIfPending('notes', element)}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={2}
            aria-label="Notes"
            placeholder="Notes"
            className="resize-none rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
          />
        )}
        {(!showLocation || !showNotes) && (
          <div className="flex gap-4">
            {!showLocation && (
              <AddFieldButton onClick={() => revealField('location')}>Location</AddFieldButton>
            )}
            {!showNotes && (
              <AddFieldButton onClick={() => revealField('notes')}>Notes</AddFieldButton>
            )}
          </div>
        )}
        {onlyDate && (
          <p className="text-xs text-zinc-400">
            Repeat, people and tag stay the same for every date.
          </p>
        )}
      </div>

      {/* Sticky inside the dialog's scroll area, so Create stays in reach on a phone. */}
      <div className="sticky bottom-0 flex items-center gap-2 border-t border-zinc-800/60 bg-zinc-900 px-4 py-3">
        <button
          type="button"
          onClick={onClose}
          className="h-11 shrink-0 rounded-xl border border-zinc-800 px-4 text-sm text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 sm:h-10"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting || Boolean(scheduleError) || Boolean(recurrenceEndError)}
          className="h-11 flex-1 rounded-xl bg-zinc-100 px-4 text-sm font-semibold text-zinc-950 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500 sm:h-10"
        >
          {submitting
            ? mode === 'edit'
              ? 'Saving...'
              : 'Creating...'
            : mode === 'edit'
              ? onlyDate
                ? 'Save this date'
                : editsSeries
                  ? 'Save every date'
                  : 'Save changes'
              : 'Create event'}
        </button>
      </div>
    </form>
  )
})

type FocusTarget = 'location' | 'notes' | 'endDate' | 'startTime' | 'allDay'

function isDateValue(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

/** Whether a date and time are finished, rather than blank or showing the first digits of the year. */
function isWhole(value: string, allDay: boolean): boolean {
  const [date = '', time = ''] = value.split('T')
  return isDateValue(date) && date >= EARLIEST_DATE && (allDay || time !== '')
}

function AllDaySwitch({
  allDay,
  inputRef,
  onAllDayChange,
}: {
  allDay: boolean
  inputRef: (element: HTMLInputElement | null) => void
  onAllDayChange: (checked: boolean) => void
}) {
  return (
    <label className="ml-auto flex h-9 shrink-0 cursor-pointer items-center gap-2 text-sm text-zinc-400">
      <input
        ref={inputRef}
        type="checkbox"
        checked={allDay}
        onChange={(event) => onAllDayChange(event.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className="relative h-[18px] w-[30px] rounded-full bg-zinc-700 transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-3.5 after:rounded-full after:bg-zinc-400 after:transition-transform peer-checked:bg-zinc-100 peer-checked:after:translate-x-3 peer-checked:after:bg-zinc-900 peer-focus-visible:ring-2 peer-focus-visible:ring-zinc-500"
      />
      All day
    </label>
  )
}

function RowLabel({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className={EDITOR_LABEL_CLASS}>
      {children}
    </span>
  )
}

function AddFieldButton({ children, onClick }: { children: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="py-1 text-sm text-zinc-400 transition-colors hover:text-zinc-200"
    >
      <span className="text-zinc-600">+</span> {children}
    </button>
  )
}

// Date and time fields keep their content width; `min-w-0` stops a phone's native picker forcing
// the row wider than the sheet.
const DATE_SIZING = 'min-w-0 appearance-none'

// The first year with four digits: an earlier one is still being typed, or was left at "27".
const EARLIEST_DATE = '1000-01-01'
// Without it a browser takes a fifth digit, which nothing here can read.
const LATEST_DATE = '9999-12-31'

// The API's ceiling on `recurrence.interval`.
const MAX_INTERVAL = 366
