export function getDurationMinutes(startsAt: string, endsAt: string): number | null {
  const start = new Date(startsAt)
  const end = new Date(endsAt)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null
  return Math.round((end.getTime() - start.getTime()) / 60000)
}

/** How long an event runs, as the editor reads it out: `45 min`, `1 hr 30 min`, `2 days`. */
export function formatDuration(minutes: number): string {
  const days = Math.floor(minutes / (60 * 24))
  const hours = Math.floor((minutes % (60 * 24)) / 60)
  const rest = minutes % 60
  const parts: string[] = []
  if (days) parts.push(`${days} day${days === 1 ? '' : 's'}`)
  if (hours) parts.push(`${hours} hr`)
  if (rest) parts.push(`${rest} min`)
  return parts.join(' ')
}
