import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { hashes, read, baseline } from './hash-data.mjs'

export function load() {
  return {
    countries: read('data/countries.json'), meta: read('data/meta.json'),
    sources: read('data/sources.json'), series: read('data/series.json'),
    outlines: read('data/outlines.json'), elections: read('data/elections.json'),
    flags: readdirSync('flags').filter(f => f.endsWith('.svg')).map(f => f.slice(0, -4))
  }
}

export function validate({ countries, meta, sources, series, outlines, elections, flags }) {
  const ids = new Map()
  const warnings = []
  for (const s of sources) {
    for (const key of ['id', 'publisher', 'url', 'license', 'retrieved'])
      assert(typeof s[key] === 'string' && s[key].trim(), s.id + ' missing ' + key)
    assert(!ids.has(s.id), 'Duplicate source ' + s.id)
    assert(/^https?:$/.test(new URL(s.url).protocol), 'Invalid URL ' + s.id)
    if (/wikipedia|wikidata/i.test(s.publisher + s.url)) warnings.push(s.id)
    ids.set(s.id, s)
  }
  function cite(id) {
    assert(ids.has(id), 'Unknown source ' + id)
    return ids.get(id)
  }
  const codes = countries.map(c => c.iso).sort()
  assert(codes.every(s => /^[A-Z]{3}$/.test(s)))
  assert.equal(codes.length, 55)
  assert.equal(new Set(codes).size, codes.length)
  assert.deepEqual(flags.sort(), codes, 'Flag ISO mismatch')
  assert.deepEqual(meta.countries.map(c => c.iso).sort(), codes, 'Metadata ISO mismatch')
  for (const c of countries)
    for (const rows of Object.values(c.briefings))
      for (const [, id] of rows) cite(id)
  for (const id of ['au', 'flags']) cite(id)
  assert.equal(cite(outlines.source).n_records, codes.length)
  assert.deepEqual(Object.keys(outlines.polygons).sort(), codes)
  for (const polygons of Object.values(outlines.polygons)) {
    assert(polygons.length)
    for (const rings of polygons) {
      assert(rings.length)
      for (const ring of rings) {
        assert(ring.length >= 4)
        assert.deepEqual(ring[0], ring.at(-1))
        for (const [lon, lat] of ring) assert(Math.abs(lon) <= 180 && Math.abs(lat) <= 90)
      }
    }
  }
  assert(Object.keys(series).length)
  for (const [key, layer] of Object.entries(series)) {
    const source = cite(layer.source)
    assert.equal(source.id, 'wdi_' + key)
    assert(source.url.includes('/indicator/' + layer.code + '?'))
    assert.deepEqual(Object.keys(layer.values).sort(), codes)
    const years = new Set()
    let count = 0
    for (const row of Object.values(layer.values)) {
      for (const [year, value] of Object.entries(row)) {
        assert(/^\d{4}$/.test(year) && Number.isFinite(value) && value >= 0 && value <= 100, key)
        years.add(Number(year))
        count++
      }
    }
    assert(count > 0)
    assert.equal(count, source.n_records)
    assert.deepEqual([...years].sort((a,b) => a-b), layer.years)
  }
  assert.deepEqual(Object.keys(elections.countries).sort(), codes, 'Election ISO mismatch')
  const counted = Object.fromEntries(elections.sources.map(id => [id, 0]))
  const share = v => v === null || (v >= 0 && v <= 100)
  for (const [iso, vote] of Object.entries(elections.countries)) {
    const { president: p, parliament: s, turnout: v } = vote
    for (const part of [p, s, v].filter(Boolean)) {
      assert(/^\d{4}-\d\d-\d\d$/.test(part.date) && +part.date.slice(0, 4) >= elections.since && part.date <= elections.checked, 'Election date ' + iso)
      if (part.source) { cite(part.source); counted[part.source]++ }
    }
    for (const pair of [p?.shares, p?.first].filter(Boolean))
      assert(pair.length === 2 && pair.every(share) && pair[0] + pair[1] <= 100.5, 'Election shares ' + iso)
    if (p?.votes) assert(p.votes[0] >= p.votes[1] && p.names.length === 2, 'Election votes ' + iso)
    if (s?.seats) assert(s.party && s.seats <= s.total, 'Election seats ' + iso)
    if (v) assert(share(v.value) && (!v.cast || Math.abs(100 * v.cast / v.registered - v.value) < 0.01), 'Election turnout ' + iso)
  }
  for (const id of elections.sources) assert.equal(cite(id).n_records, counted[id], 'Election records ' + id)
  return warnings
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = load()
  console.warn('Review tertiary sources:', validate(data).join(', '))
  const current = hashes()
  assert.equal(createHash('sha256').update(readFileSync('data/hexes.json')).digest('hex'),
      '037af88e61b35b95fbfee867e99e32ec455e0a3c6a3632db193d306483659b17')
  assert.deepEqual(current, read(baseline), 'Unexpected changes to data or translations')
  console.log(data.countries.length, 'countries,', data.sources.length, 'sources,', Object.keys(current).length, 'hashes')
}
