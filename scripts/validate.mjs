import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { hashes, read, baseline } from './hash-data.mjs'

export function load() {
  return {
    countries: read('data/countries.json'), meta: read('data/meta.json'),
    sources: read('data/sources.json'), series: read('data/series.json'),
    outlines: read('data/outlines.json'), news: read('data/news.json'), elections: read('data/elections.json'),
    routes: read('data/routes.json'), minerals: read('data/minerals.json'),
    climate: read('data/climate.json'), hazards: read('data/hazards.json'),
    flags: readdirSync('flags').filter(f => f.endsWith('.svg')).map(f => f.slice(0, -4))
  }
}

export function validate({ countries, meta, sources, series, outlines, elections, news, routes, minerals, climate, hazards, flags }) {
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
  const sites = ['deposits', 'mines', 'exploration'].flatMap(k => minerals[k])
  assert.equal(cite(minerals.source).n_records, sites.length)
  assert.equal(new Set(sites.map(p => p.id)).size, sites.length, 'Duplicate mineral site')
  for (const p of sites) {
    assert(codes.includes(p.iso) && p.name && p.metals.length, 'Mineral site ' + p.id)
    assert(Math.abs(p.x) < 6000 && Math.abs(p.y) < 6000 && (p.h === null || p.h >= 0 && p.h < 55279), 'Mineral position ' + p.id)
  }
  for (const p of minerals.mines) for (const [m, , n] of p.output) assert(p.metals.includes(m) && (n === null || n >= 0), 'Mine capacity ' + p.id)
  for (const p of minerals.deposits) assert(['2005', '2017'].includes(p.list), 'Deposit list ' + p.id)
  assert.equal(cite(news.source).n_records, Object.values(news.countries).flatMap(c => c.outlets).length)
  assert.deepEqual(Object.keys(news.countries).sort(), codes, 'News ISO mismatch')
  for (const [iso, { outlets, gap }] of Object.entries(news.countries)) {
    assert(outlets.length ? !gap : gap, 'News outlets or a stated gap ' + iso)
    for (const o of outlets) {
      assert(o.name && o.medium, 'News outlet ' + iso)
      assert([undefined, 'state', 'private', 'independent', 'exile', 'un'].includes(o.control), 'News label ' + iso)
      assert(o.site === undefined || new URL(o.site).protocol === 'https:', 'News website ' + iso)
    }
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
  const { rail, ferries, lanes, ports, sailing, airports, air } = routes
  const path = c => c.length >= 4 && c.length % 2 === 0 && c.every(Number.isFinite)
  const known = list => list.every(iso => codes.includes(iso))
  for (const r of rail) {
    assert(known([r.iso]) && ['open', 'closed', 'building', 'planned', 'unknown'].includes(r.s), 'Railway ' + r.n)
    assert(r.km >= 0 && r.c.length && r.c.every(path), 'Railway path ' + r.n)
  }
  for (const f of ferries) assert(f.iso.length && known(f.iso) && f.km >= 3 && path(f.c), 'Ferry ' + f.n)
  for (const s of sailing) assert(s.iso.length && known(s.iso) && s.y > 1600 && s.y < 1900 && path(s.c), 'Logbook ' + s.ship)
  for (const p of ports) assert(known([p.iso]) && [p.tons, p.calls].every(v => v === null || v > 0), 'Port ' + p.n)
  assert(lanes.every(path), 'Shipping lane')
  const flown = new Set()
  for (const r of air) {
    const ends = [airports[r.a], airports[r.b]], pair = r.a + '-' + r.b
    assert(ends.every(Boolean) && ends.some(e => codes.includes(e[4])) && !flown.has(pair) && path(r.c), 'Flight ' + pair)
    flown.add(pair)
    assert(r.src === 'openflights' ? r.seats === null : r.seats > 0, 'Flight seats ' + pair)
    // Only Eurostat reports every year, so only it can show that a flight still runs or has ended.
    assert(r.s === 'dated' ? r.year < routes.air_latest : r.src === 'eurostat' && (r.s === 'open') === (r.year === routes.air_latest), 'Flight status ' + pair)
  }
  const from = src => [...rail, ...air].filter(r => r.src === src).length
  assert.deepEqual(Object.keys(routes.countries).sort(), codes, 'Route totals ISO mismatch')
  for (const [id, n] of Object.entries({ afts: from('afts') + ports.length + lanes.length, osm_overture: from('osm') + ferries.length,
    eurostat_air: from('eurostat'), openflights: from('openflights'), cliwoc: sailing.length,
    wdi_transport: Object.values(routes.countries).reduce((a, c) => a + Object.keys(c).length, 0) })) assert.equal(cite(id).n_records, n, 'Route records ' + id)
  const tileCount = 55279, cells = climate.mean[0].length, within = (rows, n, lo, hi) => rows.length === 12 && rows.every(r => r.length === n && r.every(v => v === null || Number.isInteger(v) && v >= lo && v <= hi))
  assert(climate.cell.length === tileCount && climate.cell.every(k => k >= 0 && k < cells), 'Climate cells')
  assert(climate.dry.length === tileCount && climate.dry.every(k => k === null || climate.classes[k]), 'Dryness class')
  for (const key of ['mean', 'high', 'low']) assert(within(climate[key], cells, -30, 60), 'Climate ' + key)
  assert(climate.high.every((r, m) => r.every((v, k) => v >= climate.mean[m][k] && climate.mean[m][k] >= climate.low[m][k])), 'High below low')
  assert(within(climate.wind, cells, 0, 300) && within(climate.u, cells, -300, 300) && within(climate.v, cells, -300, 300), 'Wind')
  assert(within(climate.rain, tileCount, 0, 3000), 'Rain')
  assert.equal(climate.arrows.length % climate.arrow_cols, 0)
  const [weather, rain, dry, deserts] = climate.sources.map(cite)
  assert.deepEqual([weather, rain, dry, deserts].map(s => s.n_records), [cells, climate.rain[0].filter(v => v !== null).length, climate.dry.filter(v => v !== null).length, climate.deserts.length], 'Climate records')
  for (const [kind, { source, placed, unplaced }] of Object.entries(hazards)) {
    assert.equal(cite(source).n_records, placed.length + unplaced.length, 'Hazard records ' + kind)
    for (const h of [...placed, ...unplaced]) assert(h.year && known(h.over ? Object.keys(h.over) : [h.iso]), 'Hazard ' + kind + ' ' + h.name)
    for (const h of placed) assert(h.c ? path(h.c) : Number.isFinite(h.x) && Number.isFinite(h.y), 'Hazard position ' + h.name)
  }
  return warnings
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = load()
  console.warn('Review tertiary sources:', validate(data).join(', '))
  const current = hashes()
  assert.equal(createHash('sha256').update(readFileSync('data/hexes.json')).digest('hex'),
      '8562b623a60933a18b9e5a296f72fb3b3498ccc2adb8205b7758a9303781d135')
  assert.deepEqual(current, read(baseline), 'Unexpected changes to data or translations')
  console.log(data.countries.length, 'countries,', data.sources.length, 'sources,', Object.keys(current).length, 'hashes')
}
