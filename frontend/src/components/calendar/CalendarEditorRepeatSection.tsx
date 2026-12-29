import { memo, useState } from 'react'
import {
  type RecurrenceMode,
  repeatUnitLabel,
  WEEKDAY_PICKER_OPTIONS,
} from '../../utils/calendar/calendarEditorDraftUtils'
import { cn } from '../../utils/shared/cn'
import { ErrorMessage } from '../ui/ErrorMessage'
import { EDITOR_LABEL_CLASS, EDITOR_LABEL_INDENT, editorInputClass } from './calendarEditorStyles'

const REPEAT_OPTIONS: ReadonlyArray<{ mode: RecurrenceMode; label: string }> = [
  { mode: 'none', label: "Doesn't repeat" },
  { mode: 'daily', label: 'Daily' },
  { mode: 'weekly', label: 'Weekly' },
  { mode: 'monthly', label: 'Monthly' },
  { mode: 'yearly', label: 'Yearly' },
]

// Once repeating, the menu reads as the unit of "Every [n] ___", so it names units instead.
function optionLabel(mode: RecurrenceMode, repeating: boolean, interval: number, label: string) {
  return repeating && mode !== 'none' ? repeatUnitLabel(mode, interval) : label
}

// A row's controls wrap within their own column, so a second line starts under the first control
// rather than under the label.
const CONTROLS_CLASS = 'flex min-w-0 flex-wrap items-center gap-2'
// Held to the first line's height, so the label stays beside the first control when the rest wraps.
const ROW_LABEL_CLASS = cn(EDITOR_LABEL_CLASS, 'flex h-9 items-center')

export const CalendarEditorRepeatSection = memo(function CalendarEditorRepeatSection({
  recurrenceMode,
  recurrenceInterval,
  recurrenceEndsOn,
  recurrenceEndsOnMin,
  recurrenceEndError,
  recurrenceWeekdays,
  recurrenceSummary,
  onRecurrenceIntervalChange,
  onRecurrenceModeChange,
  onRecurrenceEndsOnChange,
  onToggleRecurrenceWeekday,
}: {
  recurrenceMode: RecurrenceMode
  recurrenceInterval: string
  recurrenceEndsOn: string
  recurrenceEndsOnMin: string
  recurrenceEndError: string | null
  recurrenceWeekdays: number[]
  recurrenceSummary: string
  onRecurrenceIntervalChange: (value: string) => void
  onRecurrenceModeChange: (value: RecurrenceMode) => void
  onRecurrenceEndsOnChange: (value: string) => void
  onToggleRecurrenceWeekday: (weekday: number) => void
}) {
  // Held apart from the date because "On date" with no date picked yet is a real state: the field
  // shows, empty and required, rather than the choice snapping back to Never.
  const [endsOnDate, setEndsOnDate] = useState(Boolean(recurrenceEndsOn))
  const isRepeating = recurrenceMode !== 'none'
  const interval = Math.max(Number(recurrenceInterval) || 1, 1)

  return (
    <div className="grid gap-2">
      <div className="flex items-start gap-2">
        <label htmlFor="event-repeat" className={ROW_LABEL_CLASS}>
          Repeat
        </label>
        <div className={CONTROLS_CLASS}>
          {/* Before the menu, not after it, so the menu keeps its element and focus as this appears. */}
          {isRepeating && (
            <span className="flex items-center gap-2">
              <span className="text-xs text-zinc-500">Every</span>
              <input
                type="number"
                min={1}
                inputMode="numeric"
                value={recurrenceInterval}
                onChange={(event) => onRecurrenceIntervalChange(event.target.value)}
                aria-label="Repeat interval"
                className={cn(editorInputClass(), 'w-16 text-center')}
              />
            </span>
          )}
          <select
            id="event-repeat"
            value={recurrenceMode}
            onChange={(event) => onRecurrenceModeChange(event.target.value as RecurrenceMode)}
            className={editorInputClass()}
          >
            {REPEAT_OPTIONS.map((option) => (
              <option key={option.mode} value={option.mode}>
                {optionLabel(option.mode, isRepeating, interval, option.label)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {recurrenceMode === 'weekly' && (
        <fieldset className="flex min-w-0 items-center gap-2">
          <legend className="sr-only">Repeat on</legend>
          <span aria-hidden="true" className={EDITOR_LABEL_CLASS}>
            On
          </span>
          <div className="flex gap-1">
            {WEEKDAY_PICKER_OPTIONS.map((option) => {
              const selected = recurrenceWeekdays.includes(option.value)
              return (
                <button
                  key={option.name}
                  type="button"
                  onClick={() => onToggleRecurrenceWeekday(option.value)}
                  aria-pressed={selected}
                  aria-label={option.name}
                  className={cn(
                    'inline-flex size-8 items-center justify-center rounded-lg border text-xs font-semibold transition-colors',
                    selected
                      ? 'border-zinc-100 bg-zinc-100 text-zinc-950'
                      : 'border-zinc-800 text-zinc-500 hover:border-zinc-700 hover:text-zinc-200',
                  )}
                >
                  {option.label}
                </button>
              )
            })}
          </div>
        </fieldset>
      )}

      {isRepeating && (
        <>
          <div className="flex items-start gap-2">
            <label htmlFor="event-repeat-ends" className={ROW_LABEL_CLASS}>
              Ends
            </label>
            <div className={CONTROLS_CLASS}>
              <select
                id="event-repeat-ends"
                value={endsOnDate ? 'date' : 'never'}
                onChange={(event) => {
                  const onDate = event.target.value === 'date'
                  setEndsOnDate(onDate)
                  if (!onDate) onRecurrenceEndsOnChange('')
                }}
                className={editorInputClass()}
              >
                <option value="never">Never</option>
                <option value="date">On date</option>
              </select>
              {endsOnDate && (
                <input
                  type="date"
                  value={recurrenceEndsOn}
                  min={recurrenceEndsOnMin}
                  onChange={(event) => onRecurrenceEndsOnChange(event.target.value)}
                  aria-label="Recurrence end date"
                  aria-invalid={recurrenceEndError ? true : undefined}
                  aria-describedby={recurrenceEndError ? 'recurrence-end-error' : undefined}
                  required
                  className={cn(
                    editorInputClass(Boolean(recurrenceEndError)),
                    'min-w-0 appearance-none',
                  )}
                />
              )}
            </div>
          </div>
          <ErrorMessage id="recurrence-end-error" className={EDITOR_LABEL_INDENT}>
            {recurrenceEndError}
          </ErrorMessage>
          {recurrenceSummary && (
            <p className={cn(EDITOR_LABEL_INDENT, 'text-xs text-zinc-500')}>{recurrenceSummary}</p>
          )}
        </>
      )}
    </div>
  )
})
