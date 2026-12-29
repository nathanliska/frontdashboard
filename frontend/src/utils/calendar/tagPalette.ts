import { TagColor } from '../../api/generated/contract'

type TagTone = { pill: string; solid: string }

/**
 * How each tag color is drawn: `pill` tints a surface carrying text, `solid` fills a bare mark.
 *
 * Total over the generated enum, so a color added in the backend is a compile error here. Whole
 * class names, because Tailwind only emits the ones it can read in source.
 */
const TAG_TONES: Record<TagColor, TagTone> = {
  red: { pill: 'bg-red-500/16 text-red-300', solid: 'bg-red-300' },
  orange: { pill: 'bg-orange-500/16 text-orange-300', solid: 'bg-orange-300' },
  amber: { pill: 'bg-amber-500/16 text-amber-300', solid: 'bg-amber-300' },
  lime: { pill: 'bg-lime-500/16 text-lime-300', solid: 'bg-lime-300' },
  emerald: { pill: 'bg-emerald-500/16 text-emerald-300', solid: 'bg-emerald-300' },
  cyan: { pill: 'bg-cyan-500/16 text-cyan-300', solid: 'bg-cyan-300' },
  blue: { pill: 'bg-blue-500/16 text-blue-300', solid: 'bg-blue-300' },
  violet: { pill: 'bg-violet-500/16 text-violet-300', solid: 'bg-violet-300' },
  pink: { pill: 'bg-pink-500/16 text-pink-300', solid: 'bg-pink-300' },
}

const UNTAGGED: TagTone = { pill: 'bg-zinc-700/50 text-zinc-300', solid: 'bg-zinc-300' }

export const TAG_COLORS = TagColor.options

export function tagTone(tag: { color: TagColor } | null | undefined): TagTone {
  return tag ? TAG_TONES[tag.color] : UNTAGGED
}

/** The first color no tag uses yet, so a new tag starts out distinguishable. */
export function nextTagColor(tags: readonly { color: TagColor }[]): TagColor {
  const used = new Set(tags.map((tag) => tag.color))
  return TAG_COLORS.find((color) => !used.has(color)) ?? TAG_COLORS[0]
}
