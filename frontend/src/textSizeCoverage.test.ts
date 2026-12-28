import { describe, expect, it } from 'vitest'

/** 11px is the smallest text the app sets; below it, labels stop being readable on a phone. */
const MIN_TEXT_PX = 11
const PIXEL_TEXT_SIZE = /\btext-\[(\d+(?:\.\d+)?)px\]/g

// Vite resolves this at build time, so it needs no glob dependency of its own.
const sources = import.meta.glob('./**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const scanned = Object.entries(sources).filter(([path]) => !/\.test\.tsx?$/.test(path))

describe('text size floor', () => {
  it('finds sources to scan', () => {
    expect(scanned.length).toBeGreaterThan(0)
  })

  it(`sets no text below ${MIN_TEXT_PX}px`, () => {
    const offenders = scanned.flatMap(([path, source]) =>
      [...source.matchAll(PIXEL_TEXT_SIZE)]
        .filter((match) => Number(match[1]) < MIN_TEXT_PX)
        .map((match) => `${path}: ${match[0]}`),
    )

    expect(offenders).toEqual([])
  })
})
