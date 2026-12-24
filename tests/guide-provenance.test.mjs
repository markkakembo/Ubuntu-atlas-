import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { execFileSync } from 'node:child_process'

const text = path => readFileSync(path, 'utf8')
const json = path => JSON.parse(text(path))
const live = json('data/live.json')
const countries = json('data/countries.json')
const ledger = json('data/sources.json')
const indicators = json('bench/spec.json').indicators.filter(i => ['wdi', 'gho'].includes(i.publisher))
const keys = indicators.map(i => i.key)

// Exercise the shipping classic scripts, with no network, UI or language model.
const lookup = Object.fromEntries(countries.map(c => [c.iso, c]))
const { tools, record, catalog } = runInNewContext(`
  ${text('js/focus.js')}
  ${text('js/ask.js')}
  LIVE = snapshot
  findPlaces = () => []
  applyValues(LIVE.values)
  ;({ tools: TOOLS, record: nationalFigure, catalog: GUIDE_SERIES })
`, { CIVS: countries, civByIso: lookup, SOURCES: ledger, snapshot: live,
  EXP: { civs: { cols: Object.fromEntries(keys.map(k => [k, k])) } }, HEX: { n: 0 }, REGS: [] })
const invoke = (name, args) => tools.find(t => t.name === name).run(args)

test('all World Bank codes match the updater and both WHO codes match the reference metadata', () => {
  const wdi = JSON.parse(execFileSync('python3', ['-c',
    'from agents.update import WDI; import json; print(json.dumps({k:v[0] for k,v in WDI.items()}))']))
  for (const [key, code] of Object.entries(wdi)) {
    expect(catalog[key][0]).toBe(code)
    expect(live.names[key]).toBeTruthy()
  }
  for (const i of indicators) expect(catalog[i.key][0]).toBe(i.code)
})

test('every national benchmark lookup preserves the snapshot and binds metadata to that ISO and year', () => {
  for (const c of countries) {
    const { figures } = invoke('get_country', { country: c.iso, indicators: keys })
    for (const i of indicators) {
      const row = figures[i.key]
      expect(row.level).toBe('national')
      expect(row.iso).toBe(c.iso)
      if (c[i.key] == null) {
        expect(row).toMatchObject({ status: 'missing', value: null, source: null })
        continue
      }
      expect(row.value).toBe(+c[i.key].toPrecision(5))
      expect(row.year).toBe(c.years[i.key])
      const id = i.publisher === 'gho' ? 'who' : 'wdi'
      expect(row.source.publisher).toBe(ledger.find(s => s.id === id).publisher)
      expect(row.source.measure).toBeTruthy()
      expect(row.source.unit).toBeTruthy()
      const url = new URL(row.source.url)
      expect(url.protocol).toBe('https:')
      if (id === 'who') {
        expect(url.host).toBe('ghoapi.azureedge.net')
        expect(url.pathname).toBe('/api/' + i.code)
        expect(url.searchParams.get('$filter')).toBe(`SpatialDimType eq 'COUNTRY' and SpatialDim eq '${c.iso}' and TimeDim eq ${row.year}`)
      } else {
        expect(url.host).toBe('api.worldbank.org')
        expect(url.pathname).toBe('/v2/country/' + c.iso + '/indicator/' + i.code)
        expect(url.searchParams.get('date')).toBe(String(row.year))
      }
    }
  }
})

test('rankings keep original columns and use each country’s own observation year', () => {
  const ranked = invoke('rank_countries', { indicator: 'literacy', limit: 15 })
  expect(ranked.rows.length).toBe(15)
  expect(new Set(ranked.rows.map(row => row[2])).size).toBeGreaterThan(1)
  for (const [name, value, year, row] of ranked.rows) {
    expect(lookup[row.iso].name).toBe(name)
    expect(row).toEqual(record(lookup[row.iso], 'literacy'))
    expect([row.value, row.year]).toEqual([value, year])
  }
})

test('held updates retain the published snapshot and carry a warning', () => {
  for (const h of live.held) {
    const row = record(lookup[h.iso], h.key)
    expect(row.status).toBe('update under review')
    expect(row.value).toBe(+h.old.toPrecision(5))
  }
})

test('unknown sources, missing dates and web overrides never inherit a citation', () => {
  const c = { iso: 'UGA', life_exp: 0, years: { life_exp: 2020 }, unmapped: 1 }
  expect(record(c, 'life_exp')).toMatchObject({ value: 0, source: { unit: 'years' } })
  expect(record(c, 'unmapped').source).toBeNull()
  expect(record({ ...c, years: {} }, 'life_exp').source).toBeNull()
  for (const update of [[0, 2020, null, null, 'web'], [1, 2020, null, null, 'wdi'],
    [0, 2019, null, null, 'wdi'], Object.assign([0, 2020, null, null, 'wdi'], { saved: true })]) {
    expect(record({ ...c, fresh: { life_exp: update } }, 'life_exp'))
      .toMatchObject({ source: null, status: 'unverified override' })
  }
})

test('explicit unknown keys cannot produce unrelated default evidence', () => {
  expect(() => invoke('get_country', { country: 'UGA', indicators: ['unknown'] })).toThrow()
  expect(() => invoke('rank_countries', { indicator: 'constructor' })).toThrow()
})
