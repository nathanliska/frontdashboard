import { Repeat2 } from 'lucide-react'

/** Says an event repeats, on a row too tight for the word. */
export function RepeatMark() {
  return (
    <span title="Repeats" className="shrink-0 text-zinc-400">
      <Repeat2 size={10} aria-hidden="true" />
      <span className="sr-only">Repeats</span>
    </span>
  )
}
