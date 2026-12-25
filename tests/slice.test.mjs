import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { test } from 'vitest'
import { read } from '../scripts/hash-data.mjs'

const { GEO } = runInNewContext(readFileSync('js/street.js', 'utf8') + '\n;({ GEO })', {})
const sliceApi = runInNewContext(
  readFileSync('js/slice.js', 'utf8') + '\n;({ SLICE_PRESETS, geodesicKm, sampleTransect, parseSliceParam, sliceCutParams, sliceCsv })',
  {},
)
const { SLICE_PRESETS, geodesicKm, sampleTransect, parseSliceParam, sliceCutParams, sliceCsv } = sliceApi

const META = read('data/meta.json')
const HEX = read('data/hexes.json')
const CIVS = read('data/countries.json')
const REGS = read('data/regions.json')
const CITIES = read('data/cities.json')
const GEN = read('data/genomics.json')
const MINERALS = read('data/minerals.json')

const S3 = Math.sqrt(3)
const D = META.spacing_km
const N = HEX.n
const HX = new Float32Array(N)
const HY = new Float32Array(N)
const keyToHex = new Map()
for (let i = 0; i < N; i++) {
  HX[i] = D * (HEX.q[i] + HEX.r[i] / 2)
  HY[i] = D * S3 / 2 * HEX.r[i]
  keyToHex.set(HEX.q[i] * 100000 + HEX.r[i], i)
}
const regById = Object.fromEntries(REGS.map(r => [r.id, r]))
const AX = [[1, 0, 0], [0, 1, 60], [-1, 1, 120], [-1, 0, 180], [0, -1, 240], [1, -1, 300]]
const minCounts = new Map()
for (const k of ['deposits', 'mines', 'exploration']) {
  for (const p of MINERALS[k]) if (p.h != null) minCounts.set(p.h, (minCounts.get(p.h) || 0) + 1)
}
const hexAt = (x, y) => {
  const r = y / (D * S3 / 2), q = x / D - r / 2
  let rx = Math.round(q), rz = Math.round(r), ry = Math.round(-q - r)
  const dx = Math.abs(rx - q), dy = Math.abs(ry + q + r), dz = Math.abs(rz - r)
  if (dx > dy && dx > dz) rx = -ry - rz
  else if (!(dy > dz)) rz = -rx - ry
  return keyToHex.get(rx * 100000 + rz)
}
const makeEnv = (lens) => ({
  D, HX, HY, HEX, N, hexAt, keyToHex, AX,
  toLonLat: GEO.toLonLat,
  civ: i => CIVS[HEX.c[i]],
  reg: i => regById[HEX.a[i]],
  terrainName: i => META.terrain[HEX.t[i]],
  lens,
  colorFn: () => '#7ea548',
  cities: CITIES,
  disputedIsos: new Set(META.disputed.map(d => d.iso)),
  mineralCountsByHex: minCounts,
})
const elevLens = { id: 'elev', name: 'Elevation', val: i => HEX.e[i], unit: ' m', src: 'AWS Terrain Tiles (SRTM/GMTED)' }
const apol1Lens = {
  id: 'g_apol1',
  name: 'APOL1 kidney-risk allele',
  val: i => { const r = GEN.countries[CIVS[HEX.c[i]].iso]; return r ? r.layers.apol1 * 100 : null },
  unit: '%',
  src: '1000 Genomes phase 3 via Ensembl REST',
}

test('geodesicKm matches great-circle distances between African cities', () => {
  const city = name => CITIES.find(c => c.name === name)
  const kinMom = geodesicKm(city('Kinshasa').lon, city('Kinshasa').lat, city('Mombasa').lon, city('Mombasa').lat)
  const algLag = geodesicKm(city('Algiers').lon, city('Algiers').lat, city('Lagos').lon, city('Lagos').lat)
  const cptCai = geodesicKm(city('Cape Town').lon, city('Cape Town').lat, city('Cairo').lon, city('Cairo').lat)
  assert(kinMom > 2650 && kinMom < 2750, `Kinshasa-Mombasa=${kinMom}`)
  assert(algLag > 3330 && algLag < 3420, `Algiers-Lagos=${algLag}`)
  assert(cptCai > 7200 && cptCai < 7300, `Cape Town-Cairo=${cptCai}`)
})

test('all five preset corridors cross real monotonic tiles and expected countries', () => {
  const expectIso = {
    rift: ['COG', 'COD', 'KEN'],
    sahara: ['DZA', 'NER', 'NGA'],
    horn: ['SDN', 'ETH', 'DJI'],
    cape: ['ZAF', 'BWA', 'TZA'],
    sahel: ['SEN', 'MLI', 'KEN'],
  }
  const env = makeEnv(elevLens)
  for (const preset of SLICE_PRESETS) {
    const p = sampleTransect(preset.a, preset.b, env)
    assert(p.tiles.length > 40, `${preset.id} tiles=${p.tiles.length}`)
    assert(p.stats.totalKm > 1000, `${preset.id} km=${p.stats.totalKm}`)
    for (let i = 1; i < p.tiles.length; i++) {
      assert(p.tiles[i].d > p.tiles[i - 1].d, `${preset.id} distance monotonic at ${i}`)
    }
    for (const tile of p.tiles) {
      assert(tile.e >= -2000 && tile.e <= 6000, `${preset.id} elev=${tile.e}`)
    }
    for (const iso of expectIso[preset.id]) {
      assert(p.stats.countries.includes(iso), `${preset.id} missing ${iso}: ${p.stats.countries.join(',')}`)
    }
  }
})

test('ocean gaps and missing genomic records are never interpolated or filled', () => {
  const beira = CITIES.find(c => c.name === 'Beira')
  const tana = CITIES.find(c => c.name === 'Antananarivo')
  const overSea = sampleTransect([beira.x, beira.y], [tana.x, tana.y], makeEnv(elevLens))
  assert(overSea.stats.gapCount >= 1, 'Mozambique Channel should produce a water gap')
  assert(overSea.samples.some(s => s.gap && s.d1 - s.d0 > 200), 'channel gap should be >200 km wide')

  const rift = SLICE_PRESETS.find(p => p.id === 'rift')
  const genProfile = sampleTransect(rift.a, rift.b, makeEnv(apol1Lens))
  assert(genProfile.stats.validCount < genProfile.stats.landCount, 'APOL1 should leave unsampled countries null')
  const csv = sliceCsv(genProfile, apol1Lens)
  assert(!csv.includes(',null,') && !csv.includes(',NaN,') && !csv.includes(',undefined,'))
  const lines = csv.split('\r\n')
  assert.equal(lines[0], 'distance_km,tile_index,lon,lat,iso,country,region,terrain,elevation_m,population,layer_id,layer_name,layer_value,layer_unit,elevation_source,layer_source')
  assert.equal(lines.length, 1 + genProfile.stats.landCount)
  assert(lines[1].includes('AWS Terrain Tiles') && lines[1].includes('1000 Genomes'))
  // At least one row should have an empty layer_value column (index 12)
  assert(lines.slice(1).some(row => row.includes(',g_apol1,APOL1 kidney-risk allele,,%')))
})

test('parseSliceParam validates presets and bounds-checks custom coordinates', () => {
  assert.deepEqual(parseSliceParam('rift', SLICE_PRESETS, GEO.toGrid).preset, 'rift')
  assert.equal(parseSliceParam('HORN', SLICE_PRESETS, GEO.toGrid).preset, 'horn')
  const custom = parseSliceParam('3.05,36.76,36.82,-1.28', SLICE_PRESETS, GEO.toGrid)
  assert.equal(custom.preset, 'custom')
  assert(Number.isFinite(custom.a[0]) && Number.isFinite(custom.b[1]))
  for (const bad of ['', 'unknown', '1,2,3', '1,2,3,4,5', 'NaN,0,10,10', '90,0,10,10', '10,50,12,10', '10,10,10.01,10.01', '10,,20,10']) {
    assert.equal(parseSliceParam(bad, SLICE_PRESETS, GEO.toGrid), null, `should reject "${bad}"`)
  }
})

test('sliceCutParams aligns the 3D cut plane with A left of B and clamps cut to 0..95', () => {
  for (const preset of SLICE_PRESETS) {
    const p = sliceCutParams(preset.a, preset.b, [-4500, 4500])
    const rad = p.yaw * Math.PI / 180
    const s = Math.sin(rad), c = Math.cos(rad)
    const backA = -s * preset.a[0] + c * preset.a[1]
    const backB = -s * preset.b[0] + c * preset.b[1]
    const screenAX = c * preset.a[0] + s * preset.a[1]
    const screenBX = c * preset.b[0] + s * preset.b[1]
    assert(Math.abs(backA - backB) < 1e-3, `${preset.id} plane drift=${Math.abs(backA - backB)}`)
    assert(screenAX < screenBX, `${preset.id} A should lie left of B`)
    assert(p.cut >= 0 && p.cut <= 95, `${preset.id} cut=${p.cut}`)
  }
  assert.equal(sliceCutParams([0, 99999], [100, 99999], [-100, 100]).cut, 95)
  assert.equal(sliceCutParams([0, -99999], [100, -99999], [-100, 100]).cut, 0)
})
