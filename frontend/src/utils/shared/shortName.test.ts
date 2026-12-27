import { expect, it } from 'vitest'
import { shortName } from './shortName'

it('keeps a name of forty characters and shortens a longer one without leaving half a character', () => {
  expect(shortName('🏕'.repeat(40))).toBe('🏕'.repeat(40))
  expect(shortName('🏕'.repeat(41))).toBe(`${'🏕'.repeat(39)}…`)
})
