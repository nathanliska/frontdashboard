import type { ListItem } from '../../api/lists'
import {
  addDays,
  dateKey,
  formatCalendarDay,
  parseCalendarDay,
} from '../../utils/calendar/calendarUtils'

/**
 * How an item's due date reads on `todayKey`: near days by name, and a tone for what needs doing.
 * A checked item is done, so its date never calls for attention.
 */
export function describeDueDay(
  dueDate: string,
  checked: ListItem['checked'],
  todayKey: string,
): { label: string; tone: 'overdue' | 'today' | 'neutral' } {
  const tomorrowKey = dateKey(addDays(parseCalendarDay(todayKey), 1))
  const label =
    dueDate === todayKey
      ? 'Today'
      : dueDate === tomorrowKey
        ? 'Tomorrow'
        : formatCalendarDay(dueDate)
  if (checked || dueDate > todayKey) return { label, tone: 'neutral' }
  return { label, tone: dueDate < todayKey ? 'overdue' : 'today' }
}
