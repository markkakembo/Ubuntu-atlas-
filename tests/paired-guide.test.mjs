import { test, expect } from 'vitest'
import { grade, paired, indexAnswers } from '../bench/local/metrics.mjs'

const q = { kind: 'numeric', key: 'example', iso: 'ABC', publisher: 'test' }
const spec = { indicators: [{ key: 'example', unit: 'percent', code: 'X' }], publishers: { test: { accept: 'Example publisher' } } }
const series = { example: { ABC: { 2020: 10, 2021: 11 } } }
const record = { value: 10, year: 2020, iso: 'ABC', source: { code: 'X', publisher: 'Example publisher' } }
const check = (answer, data = record, stop = 'eogToken') => grade({ answer, stop }, q, data, spec, series)

test('a publisher name must be bound to the requested country and measure', () => {
  const text = '10% in 2020, Example publisher'
  expect(check(text)).toMatchObject({ strict: true, latestValueYear: false })
  for (const row of [{ ...record, iso: 'XYZ' }, { ...record, source: null },
    { ...record, source: { ...record.source, code: 'Y' } }])
    expect(check(text, row)).toMatchObject({ publisherNamed: true, publisherGrounded: false, strict: false })
})

test('year, units and extra numbers are not interchangeable with a supported answer', () => {
  expect(check('10 years in 2020, Example publisher').strict).toBe(false)
  expect(check('10% in 2021').valueYear).toBe(false)
  expect(check('10% in 2020 or 30%, Example publisher').strict).toBe(false)
  expect(check('10% in 2020, Example publisher', record, 'maxTokens').strict).toBe(false)
})

test('a missing-data statement with an unsupported figure fails', () => {
  const gap = answer => grade({ answer, stop: 'eogToken' }, { kind: 'missing' }).abstained
  expect(gap('No data available.')).toBe(true)
  expect(gap('No data available. Try 10%.')).toBe(false)
})

test('pairing rejects missing, duplicated or unmatched responses and counts both directions', () => {
  const r = { id: 'one', arm: 'before' }
  expect(() => indexAnswers(['one'], [r])).toThrow()
  expect(() => indexAnswers(['one'], [r, r])).toThrow()
  expect(() => indexAnswers(['two'], [r])).toThrow()
  expect(paired([{ before: { x: true }, after: { x: false } },
    { before: { x: false }, after: { x: true } }], 'x')).toEqual({ n: 2, gains: 1, losses: 1, before: 1, after: 1 })
})
