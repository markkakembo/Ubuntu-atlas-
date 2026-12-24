import { test, expect } from 'vitest'
import { coverage } from '../coverage.js'
import { read } from '../scripts/hash-data.mjs'

const countries = [{ iso: 'A' }, { iso: 'B' }, { iso: 'C' }]
const layer = { years: [2000, 2001, 2002], values: {
  A: { 2000: 0, 2001: null, 2002: 1 }, B: { 1999: 5, 2001: 2 }
} }

test('zero is observed, absent rows and nulls stay missing, years outside the series are excluded', () => {
  const result = coverage(layer, countries, 2000)
  expect(result).toMatchObject({ reported: 1, observations: 3, possible: 9 })
  expect(result.rows[0]).toMatchObject({ observed: [true, false, true], latest: 2002, present: true })
  expect(result.rows[2]).toMatchObject({ latest: undefined, count: 0, present: false })
  expect(coverage(layer, countries, 2001).rows[0].present).toBe(false)
  expect(() => coverage(layer, countries, 1999)).toThrow(RangeError)
})

test('annual totals reconcile to each WDI ledger entry across the whole AU roster', () => {
  const roster = read('data/meta.json').countries
  const ledger = read('data/sources.json')
  for (const series of Object.values(read('data/series.json'))) {
    const annual = series.years.map(year => coverage(series, roster, year))
    const records = ledger.find(s => s.id === series.source).n_records
    expect(annual[0].possible).toBe(55 * series.years.length)
    expect(annual[0].observations).toBe(records)
    expect(annual.reduce((n, a) => n + a.reported, 0)).toBe(records)
  }
})
