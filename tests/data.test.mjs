import { test, expect } from 'vitest'
import { load, validate } from '../scripts/validate.mjs'
import { canonical } from '../scripts/hash-data.mjs'

test('clean data passes and Wikipedia warns', () => {
  expect(validate(load())).toContain('afcfta')
})
test('rejects a missing lens / legend source', () => {
  const data = load()
  data.series.electricity.source = 'absent'
  expect(() => validate(data)).toThrow('Unknown source absent')
})
test('rejects a missing advisor source', () => {
  const data = load()
  Object.values(data.countries[0].briefings).flat()[0][1] = 'absent'
  expect(() => validate(data)).toThrow('Unknown source absent')
})
test.each(['publisher','url','license','retrieved'])('requires %s', key => {
  const data = load()
  data.sources[0][key] = ' '
  expect(() => validate(data)).toThrow('missing ' + key)
})
test('detects ISO drift', () => {
  const data = load()
  data.flags.pop()
  expect(() => validate(data)).toThrow('Flag ISO mismatch')
})
test('preserves array order and values, ignores object key order', () => {
  expect(canonical({z:[1,2],a:false})).toBe(canonical({a:false,z:[1,2]}))
  expect(canonical([1,2])).not.toBe(canonical([2,1]))
})
test('rejects impossible election figures', () => {
  const data = load()
  data.elections.countries.KEN.president.winner = 101
  expect(() => validate(data)).toThrow('Election figure KEN')
})
test('election figures that differ from the official result stay blank and are explained', () => {
  const { countries, held_back } = load().elections
  expect(countries.CIV.president).toMatchObject({ year: 2025, winner: null, second: null })
  expect(countries.GHA.turnout).toEqual({ year: 2024, value: null })
  expect(Object.keys(held_back).sort()).toEqual(['CIV', 'GHA', 'GNB', 'MOZ', 'TUN'])
})
