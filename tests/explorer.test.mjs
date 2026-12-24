import { test, expect } from 'vitest'
import { selection, trendPath, shade, format, csv, project } from '../logic.js'
import { readFileSync } from 'node:fs'
import { read } from '../scripts/hash-data.mjs'
const layers=read('data/series.json')
const codes=Object.keys(layers.internet.values)

test('unknown URLs and duplicate countries resolve safely',()=>{
  const state=selection('?a=KEN&b=KEN&year=0&view=anything&layer=__proto__',layers,codes)
  expect(state.a).not.toBe(state.b)
  expect(state.view).toBe('map')
  expect(state.year).toBe(layers[state.layer].years.at(-1))
})
test('unreported years break lines while zero remains measurable',()=>{
  expect(trendPath({1:0,3:8,4:2},[1,2,3,4],x=>x,y=>y)).toBe('M1 0  M3 8 L4 2')
  expect(shade(null)).not.toBe(shade(0))
  expect(format(0)).toBe('0.0%')
  expect(shade(100)).toBeDefined()
})
test('all downloaded observations retain source precision in CSV',()=>{
  const sources=read('data/sources.json')
  const {countries}=read('data/meta.json')
  for(const layer of Object.values(layers)){
    const src=sources.find(s=>s.id===layer.source)
    const rows=csv(layer,countries,src).split('\r\n').slice(1)
    const expected=countries.flatMap(c=>layer.years.map(year=>String(layer.values[c.iso][year]??'')))
    expect(rows.map(r=>r.split('","')[4])).toEqual(expected)
  }
})
test('Trends draws countries on the grid of the full map',()=>{
  const cities=read('data/cities.json')
  expect(cities.length).toBe(500)
  for (const c of cities) {
    const [x,y]=project(c.lon,c.lat)
    expect(Math.hypot(x-c.x,y-c.y),c.name).toBeLessThan(.2) // km; the file rounds to 0.1
  }
})
test('every page takes its colours from shell.css',()=>{
  for (const page of ['index.html','hex-map.html','checks.html','quality.html']) {
    const html=readFileSync(page,'utf8')
    expect(html).toContain('href="shell.css"')
    expect(html).not.toMatch(/--panel:/)
  }
  expect(readFileSync('atlas.css','utf8')).not.toMatch(/--panel:/)
})
