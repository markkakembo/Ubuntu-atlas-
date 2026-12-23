export const palette = ['#244e69','#266984','#207e8b','#219586','#38ad89','#79c77e','#bdd878','#f5dd79']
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
