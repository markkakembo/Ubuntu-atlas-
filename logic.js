// Eight even steps along the colour ramp the full map uses for the same kind of figure (R.seq in hex-map.html).
export const palette = ['#1d2b4f','#224d6e','#226f7f','#279082','#4eae6e','#95c75a','#d4dd65','#fbefa0']
export const shade = value => value == null ? 'url(#hatch)' : palette[Math.min(palette.length-1,Math.floor(value*palette.length/100))]
export const format = value => value == null ? 'No data' : value.toFixed(1)+'%'
export function selection(query, series, codes) {
  const p = new URLSearchParams(query)
  const layer = Object.hasOwn(series,p.get('layer')) ? p.get('layer') : Object.keys(series)[0]
  const years = series[layer].years
  const year = years.includes(+p.get('year')) ? +p.get('year') : years.at(-1)
  const a = codes.includes(p.get('a')) ? p.get('a') : 'UGA'
  let b = codes.includes(p.get('b')) ? p.get('b') : 'KEN'
  if (b === a) b = a === 'KEN' ? 'UGA' : 'KEN'
  return {layer,year,a,b,view:p.get('view')==='table'?'table':'map'}
}

export function csv(layer, countries, source) {
  const quote = v => '"' + String(v ?? '').replaceAll('"','""') + '"'
  const lines = [['iso','country','year','indicator','percent','publisher','retrieved','license','url']]
  for (const c of countries) for (const y of layer.years)
    lines.push([c.iso,c.name,y,layer.code,layer.values[c.iso][y],source.publisher,source.retrieved,source.license,source.url])
  return lines.map(line=>line.map(quote).join(',')).join('\r\n')
}

export function trendPath(row, years, x, y) {
  return years.map(year => row[year] == null ? '' :
    (row[year-1] == null ? 'M' : 'L') + x(year) + ' ' + y(row[year])).join(' ')
}

// Longitude and latitude to the full map's grid, in km (+proj=laea +lat_0=5 +lon_0=20 +datum=WGS84),
// so that both views draw Africa in the same shape. The same formula is in agents/update.py.
const A = 6378.137, E2 = 0.00669437999014, E = Math.sqrt(E2), rad = Math.PI/180
const q = p => (1-E2)*(Math.sin(p)/(1-E2*Math.sin(p)**2) - Math.log((1-E*Math.sin(p))/(1+E*Math.sin(p)))/(2*E))
const QP = q(Math.PI/2), P0 = 5*rad, B0 = Math.asin(q(P0)/QP), RQ = A*Math.sqrt(QP/2)
const DD = A*Math.cos(P0)/Math.sqrt(1-E2*Math.sin(P0)**2)/(RQ*Math.cos(B0))
export function project(lon, lat) {
  const dl = (lon-20)*rad, b = Math.asin(q(lat*rad)/QP)
  const k = RQ*Math.sqrt(2/(1+Math.sin(B0)*Math.sin(b)+Math.cos(B0)*Math.cos(b)*Math.cos(dl)))
  return [k*DD*Math.cos(b)*Math.sin(dl), k/DD*(Math.cos(B0)*Math.sin(b)-Math.sin(B0)*Math.cos(b)*Math.cos(dl))]
}
// The address of a country on the full map. Same rule as slug() in js/focus.js.
export const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
