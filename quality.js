import { coverage } from './coverage.js'

const get = id => document.getElementById(id)
const write = (id, value) => { get(id).textContent = value }
async function load(name) {
  const response = await fetch('data/' + name + '.json')
  if (!response.ok) throw Error(name)
  return response.json()
}

async function init() {
  const [{ countries }, series, sources] = await Promise.all(['meta', 'series', 'sources'].map(load))
  countries.sort((a, b) => a.name.localeCompare(b.name, 'en'))
  const layer = get('layer'), year = get('year'), params = new URLSearchParams(location.search)
  for (const [key, item] of Object.entries(series)) layer.add(new Option(item.label, key))
  if (Object.hasOwn(series, params.get('layer'))) layer.value = params.get('layer')

  function chooseYear(preferred) {
    const { years } = series[layer.value]
    year.replaceChildren(...years.slice().reverse().map(y => new Option(y, y)))
    if (years.includes(preferred)) year.value = preferred
    render()
  }

  function render() {
    const item = series[layer.value], y = Number(year.value)
    const { years } = item, range = years[0] + '–' + years.at(-1)
    const source = sources.find(s => s.id === item.source)
    const stats = coverage(item, countries, y)
    history.replaceState(null, '', '?' + new URLSearchParams({ layer: layer.value, year: y }))
    write('reported', stats.reported + ' / ' + countries.length)
    write('period', 'Reporting in ' + y)
    write('missing', countries.length - stats.reported)
    write('total', stats.observations + ' / ' + stats.possible)
    write('range', 'Country-years available · ' + range)
    write('publisher', source.publisher + ' · ' + source.name)
    get('publisher').href = source.url
    write('details', [item.code, 'Retrieved ' + source.retrieved, source.license].join(' · '))
    write('chosen', y)
    write('timeline', range + ' · Solid = reported, striped = missing')

    function filterRows() {
      const query = get('search').value.trim().toLowerCase(), mode = get('filter').value
      const tbody = document.querySelector('tbody')
      tbody.replaceChildren()
      for (const row of stats.rows) {
        if (!(row.name + ' ' + row.iso).toLowerCase().includes(query)) continue
        if ((mode === 'missing' && row.present) || (mode === 'none' && row.count)) continue
        const tr = tbody.insertRow(), link = document.createElement('a')
        link.href = 'index.html?' + new URLSearchParams({ layer: layer.value, year: y, a: row.iso })
        link.textContent = row.name
        tr.insertCell().append(link)
        const status = tr.insertCell()
        status.textContent = row.present ? 'Reported' : 'Missing'
        if (!row.present) status.className = 'missing'
        const cell = tr.insertCell(), strip = document.createElement('div')
        cell.className = 'history'
        strip.className = 'strip'
        strip.setAttribute('aria-hidden', 'true')
        row.observed.forEach((present, i) => {
          const bar = document.createElement('i')
          if (!present) bar.className = 'gap'
          if (years[i] === y) bar.classList.add('selected')
          bar.title = years[i] + (present ? ' reported' : ' missing')
          strip.append(bar)
        })
        cell.append(strip)
        tr.insertCell().textContent = row.count + '/' + years.length
        tr.insertCell().textContent = row.latest ?? 'None'
      }
      write('matches', 'Showing ' + tbody.rows.length + ' of ' + countries.length + ' countries. Totals above cover all members.')
    }
    get('filter').onchange = get('search').oninput = filterRows
    filterRows()
  }
  layer.onchange = () => chooseYear(Number(year.value))
  year.onchange = render
  chooseYear(Number(params.get('year')))
  get('status').hidden = true
  get('report').hidden = false
}

init().catch(() => write('status', 'Coverage unavailable. Check your connection and reload the page.'))
