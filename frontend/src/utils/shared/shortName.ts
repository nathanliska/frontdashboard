const MAX_LENGTH = 40

/** Shortens a user-written name for a toast, so a long one can't fill a phone's screen. */
export function shortName(name: string): string {
  // By code point: a UTF-16 slice can leave half a character.
  const characters = [...name]
  if (characters.length <= MAX_LENGTH) return name
  return `${characters
    .slice(0, MAX_LENGTH - 1)
    .join('')
    .trimEnd()}…`
}
