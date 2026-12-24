import { test, expect } from 'vitest'
import { load, validate } from '../scripts/validate.mjs'
import { canonical, read } from '../scripts/hash-data.mjs'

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
test('rejects a mineral site with a missing country or an invented negative capacity', () => {
  const data = load()
  data.minerals.deposits[0].iso = 'XXX'
  expect(() => validate(data)).toThrow('Mineral site')
  const mine = load()
  mine.minerals.mines[0].output[0][2] = -999
  expect(() => validate(mine)).toThrow('Mine capacity')
})

test('rejects a news country with neither outlets nor a stated gap', () => {
  const data = load()
  data.news.countries.TZA.gap = ''
  expect(() => validate(data)).toThrow('News outlets or a stated gap TZA')
})
test('rejects a news link that is not https', () => {
  const data = load()
  data.news.countries.BEN.outlets[0].site = 'javascript:alert(1)'
  expect(() => validate(data)).toThrow('News website BEN')
})
test('rejects routes with impossible or unsupported figures', () => {
  const data = load()
  data.routes.air.find(r => r.src === 'openflights').seats = 100
  expect(() => validate(data)).toThrow('Flight seats')
  const status = load()
  status.routes.air.find(r => r.src === 'afts').s = 'open'
  expect(() => validate(status)).toThrow('Flight status')
  const rail = load()
  rail.routes.rail[0].iso = 'XXX'
  expect(() => validate(rail)).toThrow('Railway')
})
test('railways only volunteers map as running are not called open, and no line has an invented capacity', () => {
  const { rail, ferries } = load().routes
  expect(rail.filter(r => r.src === 'osm' && r.s === 'open')).toEqual([])
  expect([...rail, ...ferries].filter(r => 'capacity' in r || 'tons' in r || 'seats' in r)).toEqual([])
})
test('preserves array order and values, ignores object key order', () => {
  expect(canonical({z:[1,2],a:false})).toBe(canonical({a:false,z:[1,2]}))
  expect(canonical([1,2])).not.toBe(canonical([2,1]))
})
test('rejects impossible election figures', () => {
  const data = load()
  data.elections.countries.KEN.president.first[0] = 101
  expect(() => validate(data)).toThrow('Election shares KEN')
  const seats = load()
  seats.elections.countries.KEN.parliament.seats = 999
  expect(() => validate(seats)).toThrow('Election seats KEN')
})
test('election results that differ from the final official result stay blank and are explained', () => {
  const { countries, held_back } = load().elections
  for (const iso of ['CAF', 'COD']) {
    expect(countries[iso].president).toMatchObject({ votes: null, first: null })
    expect(held_back[iso][0][0]).toBe('president')
  }
  expect(countries.GHA.turnout.value).toBe(null)
})
test('results read from a commission or court link to its document', () => {
  const { elections: { countries }, sources } = load()
  for (const iso of ['BEN', 'CIV', 'COG', 'CPV', 'MOZ', 'UGA', 'ZMB']) {
    const p = countries[iso].president
    expect(p.source).toBe('election_' + iso.toLowerCase())
    expect(p.official[1]).toBe(sources.find(s => s.id === p.source).url)
  }
})
test('Western Sahara is whole, marked as disputed, and every tile sits in a region of its own country', () => {
  const [hexes, regions, meta, countries, cities] = ['hexes', 'regions', 'meta', 'countries', 'cities'].map(f => read(`data/${f}.json`))
  const home = Object.fromEntries(regions.map(r => [r.id, r.iso])), n = {}, people = {}
  hexes.c.forEach((c, i) => {
    const iso = countries[c].iso
    if (hexes.a[i] in home && home[hexes.a[i]] !== iso) throw new Error('Tile ' + i)
    n[iso] = (n[iso] || 0) + 1
    people[iso] = (people[iso] || 0) + hexes.p[i]
  })
  for (const iso of ['ESH', 'MAR']) {
    const c = countries.find(c => c.iso === iso)
    expect(n[iso]).toBe(c.hexes)
    expect(Math.abs(people[iso] / c.pop - 1)).toBeLessThan(0.001)
  }
  expect(countries.find(c => c.iso === 'ESH').area_km2).toBeGreaterThan(250000)
  expect(cities.filter(c => c.iso === 'ESH').map(c => c.name)).toEqual(['Laayoune', 'Ad Dakhla'])
  expect(meta.disputed.map(d => d.iso)).toEqual(['ESH'])
})
