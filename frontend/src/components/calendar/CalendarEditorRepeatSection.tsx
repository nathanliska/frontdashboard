import { memo, useState } from 'react'
import {
  type RecurrenceMode,
  type RepeatChoice,
  repeatMenuOptions,
  repeatUnitLabel,
  WEEKDAY_PICKER_OPTIONS,
} from '../../utils/calendar/calendarEditorDraftUtils'
import { cn } from '../../utils/shared/cn'
import { ErrorMessage } from '../ui/ErrorMessage'
import { EDITOR_LABEL_CLASS, EDITOR_LABEL_INDENT, editorInputClass } from './calendarEditorStyles'

const REPEAT_UNITS = ['daily', 'weekly', 'monthly', 'yearly'] as const

// A row's controls wrap within their own column, so a second line starts under the first control
// rather than under the label.
const CONTROLS_CLASS = 'flex min-w-0 flex-wrap items-center gap-2'
// Held to the first line's height, so the label stays beside the first control when the rest wraps.
const ROW_LABEL_CLASS = cn(EDITOR_LABEL_CLASS, 'flex h-9 items-center')

/**
 * The editor's repeat rows: a menu of ready-made repeats, then how the series ends. Custom adds the
 * controls a rule is built from by hand.
 */
export const CalendarEditorRepeatSection = memo(function CalendarEditorRepeatSection({
  repeatChoice,
  startDate,
  recurrenceMode,
  recurrenceInterval,
  recurrenceEndsOn,
  recurrenceEndError,
  recurrenceWeekdays,
  recurrenceSummary,
  onRepeatChoiceChange,
  onRecurrenceIntervalChange,
  onRecurrenceModeChange,
  onRecurrenceEndsOnChange,
  onToggleRecurrenceWeekday,
}: {
  repeatChoice: RepeatChoice
  startDate: string
  recurrenceMode: RecurrenceMode
  recurrenceInterval: string
  recurrenceEndsOn: string
  recurrenceEndError: string | null
  recurrenceWeekdays: number[]
  recurrenceSummary: string
  onRepeatChoiceChange: (choice: RepeatChoice) => void
  onRecurrenceIntervalChange: (value: string) => void
  onRecurrenceModeChange: (value: RecurrenceMode) => void
  onRecurrenceEndsOnChange: (value: string) => void
  onToggleRecurrenceWeekday: (weekday: number) => void
}) {
  // Held apart from the date because "On date" with no date picked yet is a real state: the field
  // shows, empty and required, rather than the choice snapping back to Never.
  const [endsOnDate, setEndsOnDate] = useState(Boolean(recurrenceEndsOn))
  const isCustom = repeatChoice === 'custom'
  const interval = Math.max(Number(recurrenceInterval) || 1, 1)

  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <label htmlFor="event-repeat" className={EDITOR_LABEL_CLASS}>
          Repeat
        </label>
        <select
          id="event-repeat"
          value={repeatChoice}
          onChange={(event) => onRepeatChoiceChange(event.target.value as RepeatChoice)}
          className={cn(editorInputClass(), 'min-w-0 flex-1')}
        >
          {repeatMenuOptions(startDate).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {isCustom && (
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className={EDITOR_LABEL_CLASS}>
            Every
          </span>
          <input
            type="number"
            min={1}
            inputMode="numeric"
            value={recurrenceInterval}
            onChange={(event) => onRecurrenceIntervalChange(event.target.value)}
            aria-label="Repeat interval"
            className={cn(editorInputClass(), 'w-16 text-center')}
          />
          <select
            value={recurrenceMode}
            onChange={(event) => onRecurrenceModeChange(event.target.value as RecurrenceMode)}
            aria-label="Repeat unit"
            className={editorInputClass()}
          >
            {REPEAT_UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {repeatUnitLabel(unit, interval)}
              </option>
            ))}
          </select>
        </div>
      )}

      {isCustom && recurrenceMode === 'weekly' && (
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

      {repeatChoice !== 'none' && (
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
                  min={startDate}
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
