import { palette, shade, format, selection, csv, trendPath, project, slug } from './logic.js'

const $ = selector => document.querySelector(selector)
const escape = text => String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const get = async name => {
  const r = await fetch('data/'+name+'.json')
  if (!r.ok) throw new Error(name+' '+r.status)
  return r.json()
}
function modal(title, html) {
  $('#dialog-title').textContent = title
  $('#body').innerHTML = html
  $('dialog').showModal()
}
// A claude.ai page runs in a frame: no install, no service worker, no direct downloads,
// and location.href is the frame's address, not the link people share.
const onClaude=Boolean(window.claude?.use)
if (onClaude) $('#install').hidden=$('#share').hidden=$('#csv').hidden=true

const menu = open => { $('#menu').hidden=!open; $('#openMenu').setAttribute('aria-expanded',String(open)) }
$('#openMenu').onclick = () => menu($('#menu').hidden)
$('#menu').onclick = e => { if (e.target.closest('button,a')) menu(false) }
addEventListener('pointerdown', e => { if (!e.target.closest('.menuwrap')) menu(false) })
addEventListener('keydown', e => { if (e.key==='Escape' && !$('#menu').hidden) { menu(false); $('#openMenu').focus() } })

let install
addEventListener('beforeinstallprompt', e => { e.preventDefault(); install=e })
$('#install').onclick = async () => {
  if (install) {
    const prompt=install
    install=null
    await prompt.prompt()
    return
  }
  modal('Install Ubuntu Atlas', '<p>On iPhone or iPad, open in Safari and choose Share → Add to Home Screen. In Chrome or Edge, open the browser menu and choose Install or Add to Home screen if offered.</p><p>Use HTTPS or localhost. After a complete first visit, Trends works offline. External source links and the Map view require a connection.</p>')
}
$('#share').onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href)
    $('#share').textContent='Copied!'
    setTimeout(()=>$('#share').textContent='Copy link',1800)
  } catch {
    modal('Share this view', '<input aria-label="Link to this view" readonly>')
    $('#body input').value=location.href
    $('#body input').select()
  }
}

async function init() {
  const [meta,series,outlines,sources] = await Promise.all(['meta','series','outlines','sources'].map(get))
  const {countries} = meta
  countries.sort((a,b)=>a.name.localeCompare(b.name,'en'))
  const codes = countries.map(c=>c.iso)
  const country = Object.fromEntries(countries.map(c=>[c.iso,c]))
  const ledger = Object.fromEntries(sources.map(s=>[s.id,s]))
  const state = selection(location.search,series,codes)
  // Take a country to the Map only once someone has picked one, here or on the Map (whose link has no view).
  const asked = new URLSearchParams(location.search)
  let picked = asked.has('a') && !asked.has('view'), pickedLayer = asked.has('layer') && !asked.has('view')
  const {polygons} = outlines
  const disputed = meta.disputed
  const value = iso => series[state.layer].values[iso][state.year]
  const name = iso => escape(country[iso].name)
  let sort='value', direction=-1

  for (const [id,l] of Object.entries(series)) $('#indicator').add(new Option(l.label,id))
  for (const c of countries) for (const slot of ['a','b']) $('#'+slot).add(new Option(c.name,c.iso))
  $('#scale').innerHTML=palette.map(fill=>`<i style="background:${fill}"></i>`).join('')
  const centers={}
  for (const [iso,parts] of Object.entries(polygons)) {
    const paths=parts.flat().map(ring=>'M'+ring.map(([x,y])=>project(x,y)).map(([x,y])=>x.toFixed(1)+' '+(-y).toFixed(1)).join('L')+'Z')
    const el=document.createElementNS('http://www.w3.org/2000/svg','path')
    el.setAttribute('d',paths.join(''))
    el.setAttribute('fill-rule','evenodd')
    el.dataset.iso=iso
    $('#land').append(el)
    const mainland=parts.map(rings=>rings[0]).sort((a,b)=>b.length-a.length)[0]
    centers[iso]=[0,1].map(i=>{
      const points=mainland.map(p=>project(...p)[i])
      return (Math.min(...points)+Math.max(...points))/2*(i===1?-1:1)
    })
  }
  // Western Sahara: the dashed line is the sand wall between the part Morocco administers and the rest.
  $('#disputed').innerHTML=disputed.map(({iso,wall})=>{
    let d=''; for (let i=0;i<wall.length;i+=2) d+=(i?'L':'M')+wall[i]+' '+-wall[i+1]
    return `<path d="${d}"/><text x="${centers[iso][0]+420}" y="${centers[iso][1]}">disputed</text>`
  }).join('')
  // Labels keep one size on screen, whatever the map's scale.
  const globe=$('#globe')
  const size=()=>{
    const {width,height}=globe.getBoundingClientRect(), {width:w,height:h}=globe.viewBox.baseVal
    if (width) globe.style.setProperty('--px',Math.max(w/width,h/height)+'px')
  }
  new ResizeObserver(size).observe(globe)
  // The bar wraps to two rows on a phone. What sits below it starts where it ends.
  new ResizeObserver(()=>document.documentElement.style.setProperty('--bar-h',Math.round($('.bar').getBoundingClientRect().height)+'px')).observe($('.bar'))
  // The seas and neighbouring lands of the full map, once the figures are up.
  get('landmarks').then(({water,neighbours})=>{
    const line=ring=>{ let d=''; for (let i=0;i<ring.length;i+=2) d+=(i?'L':'M')+ring[i]+' '+-ring[i+1]; return d+'Z' }
    const text=(c,kind,name)=>`<text class="${kind}" x="${c.x}" y="${-c.y}">${escape(name)}</text>`
    $('#around').innerHTML=neighbours.countries.map(c=>`<path d="${c.rings.map(line).join('')}"/>`).join('')+
      water.filter(w=>w.kind==='ocean').map(w=>text(w,'ocean',w.name.toUpperCase())).join('')+
      water.filter(w=>w.kind!=='ocean' && w.rank<=1).map(w=>text(w,'sea',w.name)).join('')
  }).catch(()=>{})
  const color = slot => slot==='a'?'#d9a441':'#5cc0b4'
  function choose(slot,iso) {
    const other=slot==='a'?'b':'a'
    if (iso===state[other]) state[other]=state[slot]
    state[slot]=iso
    if (slot==='a') picked=true
    $('#tip').hidden=true
    render()
  }
  $('#land').onclick=e=>{if(e.target.dataset.iso) choose('a',e.target.dataset.iso)}
  $('#land').onpointermove=e=>{
    const iso=e.target.dataset.iso
    if (!iso || e.pointerType==='touch') return
    const tip=$('#tip')
    tip.textContent=country[iso].name+(disputed.some(d=>d.iso===iso)?' (disputed)':'')+' · '+format(value(iso))
    tip.hidden=false
    tip.style.left=Math.min(e.clientX+12,innerWidth-tip.offsetWidth-8)+'px'
    tip.style.top=Math.max(0,e.clientY-46)+'px'
  }
  $('#land').onpointerleave=()=>$('#tip').hidden=true
  function drawMap() {
    for (const el of $('#land').children) el.setAttribute('fill',shade(value(el.dataset.iso)))
    $('#labels').innerHTML=['a','b'].map((slot,i)=>{
      const iso=state[slot], [x,y]=centers[iso]
      const path=$('#land [data-iso="'+iso+'"]').getAttribute('d')
      // The northern country's label goes above its dot, so that neighbours do not cover each other.
      const above=y<centers[state[i?'a':'b']][1] || (y===centers[state[i?'a':'b']][1] && !i)
      return `<path d="${path}" stroke="${color(slot)}"/>
        <circle cx="${x}" cy="${y}" fill="${color(slot)}"/>
        <text x="${x}" y="${y}" dy="${above?'-.8em':'1.6em'}">${name(iso)}</text>`
    }).join('')
  }
  function drawTable() {
    const q=$('#filter').value.trim().toLowerCase()
    const rows=countries.filter(c=>(c.name+' '+c.iso).toLowerCase().includes(q))
    rows.sort((a,b)=>{
      const x=value(a.iso),y=value(b.iso)
      if (sort==='name') return direction*a.name.localeCompare(b.name,'en')
      if (x==null || y==null) return (x==null)-(y==null)
      return direction*(x-y)
    })
    $('#empty').hidden=!!rows.length
    const arrow=direction===1?' ↑':' ↓'
    $('#sortName').textContent='Country'+(sort==='name'?arrow:'')
    $('#sortValue').textContent='Share'+(sort==='value'?arrow:'')
    $('#table tbody').innerHTML=rows.map(({iso,region})=>`
      <tr class="${[state.a,state.b].includes(iso)?'selected':''}">
        <td><button data-iso="${iso}"><img src="flags/${iso}.svg" alt="">${name(iso)}</button></td>
        <td>${escape(region)}</td><td>${format(value(iso))}</td>
      </tr>`).join('')
  }
  function compare(layer) {
    const {a,b,year}=state
    const {values,years}=layer
    for (const slot of ['a','b']) {
      const iso=state[slot],menu=$('#'+slot),card=menu.parentElement
      menu.value=iso
      card.querySelector('img').src='flags/'+iso+'.svg'
      card.querySelector('strong').textContent=format(value(iso))
      card.querySelector('small').textContent=country[iso].region+' Africa'+(disputed.some(d=>d.iso===iso)?' · disputed':'')
      card.querySelector('strong').classList.toggle('none',value(iso)==null)
    }
    const gap = Math.abs(value(a)-value(b)).toFixed(1)
    $('#difference').textContent=value(a)==null || value(b)==null
      ? 'A comparison needs observations for both countries in '+year+'.'
      : `The gap in ${year} was ${gap} percentage points.`
    const x=y=>36+293*(y-years[0])/(years.at(-1)-years[0])
    const y=v=>145-1.32*v
    const chart=$('#chart')
    chart.setAttribute('aria-label',layer.label+' over time for '+country[a].name+' and '+country[b].name+'. See annual values below.')
    chart.innerHTML=[0,25,50,75,100].map(v=>`
      <text x="0" y="${y(v)+4}">${v}%</text>
      <path d="M36 ${y(v)}H329" stroke="#2c3f48"/>`).join('')+
      `<path stroke="#9fb0b4" stroke-dasharray="3 3" d="M${x(year)} 10V146"/>`+
      years.filter(yr=>yr%5===0 && yr<=years.at(-1)-3 || yr===years.at(-1)).map(yr=>
        `<text x="${x(yr)}" y="166" text-anchor="${yr===years.at(-1)?'end':'middle'}">${yr}</text>`).join('')+
      ['a','b'].map(slot=>{
        const iso=state[slot],row=values[iso]
        return `<path d="${trendPath(row,years,x,y)}" fill="none" stroke="${color(slot)}" stroke-width="2.2"/>`+
          years.filter(yr=>row[yr]!=null).map(yr=>`
          <circle cx="${x(yr)}" cy="${y(row[yr])}" r="${year===yr?4:1.6}" fill="${color(slot)}">
            <title>${name(iso)}, ${yr} · ${format(row[yr])}</title>
          </circle>`).join('')
      }).join('')
    $('#annual').innerHTML=`<thead><tr><th>Year</th><th>${name(a)}</th><th>${name(b)}</th></tr></thead><tbody>`+
      [...years].reverse().map(yr=>`<tr><td>${yr}</td><td>${format(values[a][yr])}</td><td>${format(values[b][yr])}</td></tr>`).join('')+'</tbody>'
  }
  function render() {
    const {layer:key,year,view}=state
    const layer=series[key],src=ledger[layer.source],years=layer.years
    $('#indicator').value=key
    $('#lgTitle').textContent=layer.label
    $('#compareSub').textContent='Share of population · '+year
    const there=new URLSearchParams(), same={electricity:'electric',internet:'internet'}[key] // the same figure on the Map
    if (pickedLayer && same) there.set('layer',same)
    $('#fullMap').href='hex-map.html'+(there.size?'?'+there:'')+(picked?'#'+slug(country[state.a].name):'')
    $('#year').min=years[0]
    $('#year').max=years.at(-1)
    $('#year').value=year
    $('#date').value=year
    $('#back').disabled=year===years[0]
    $('#next').disabled=year===years.at(-1)
    $('#first').textContent=years[0]
    $('#last').textContent=years.at(-1)
    $('#coverage').textContent=codes.filter(c=>value(c)!=null).length+' of '+codes.length+' countries'
    $('#citation').textContent=src.publisher+' · '+layer.code+''
    $('#limits').textContent=src.name+'. National figures may include estimates by the source. Gaps mean no observation. CSV retains the published precision.'
    for (const mode of ['map','table']) {
      $('#'+mode).hidden=view!==mode
      $('#'+mode+'Tab').setAttribute('aria-pressed',view===mode)
    }
    if (view==='map') drawMap()
    else drawTable()
    compare(layer)
    history.replaceState(null,'','?'+new URLSearchParams(state))
    document.title=layer.label+' · '+year+' · Ubuntu Atlas'
  }
  for (const slot of ['a','b']) $('#'+slot).onchange=e=>choose(slot,e.target.value)
  for (const view of ['map','table']) $('#'+view+'Tab').onclick=()=>{state.view=view;render()}
  $('#indicator').onchange=e=>{
    state.layer=e.target.value
    pickedLayer=true
    const years=series[state.layer].years
    if (!years.includes(state.year)) state.year=years.at(-1)
    render()
  }
  $('#year').oninput=e=>{state.year=+e.target.value;render()}
  $('#next').onclick=()=>{state.year++;render()}
  $('#back').onclick=()=>{state.year--;render()}
  $('#filter').oninput=drawTable
  $('#table tbody').onclick=e=>{
    const button=e.target.closest('button')
    if (button) { choose('a',button.dataset.iso); $('#a').focus() }
  }
  for (const type of ['name','value']) $(type==='name'?'#sortName':'#sortValue').onclick=()=>{
    direction=sort===type?-direction:type==='name'?1:-1
    sort=type
    drawTable()
  }
  let downloads
  if (onClaude) window.claude.use('downloads').then(d=>{ downloads=d; $('#csv').hidden=!d }).catch(()=>{})
  $('#csv').onclick=()=>{
    const layer=series[state.layer]
    const data=new Blob([csv(layer,countries,ledger[layer.source])],{type:'text/csv;charset=utf-8'})
    const filename='ubuntu-atlas-'+state.layer+'.csv'
    if (onClaude) return void downloads.save({filename,data}).catch(()=>{}) // the viewer may decline
    const a=document.createElement('a')
    a.href=URL.createObjectURL(data)
    a.download=filename
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),3000)
  }
  $('#citation').onclick=$('#sources').onclick=()=>{
    const layer=series[state.layer]
    const section=id=>{
      const s=ledger[id]
      return `<h3>${escape(s.publisher)}</h3><p><a href="${escape(s.url)}" target="_blank" rel="noopener">${escape(s.name)}</a><br>${escape(s.license)} · Retrieved ${escape(s.retrieved)}</p><p>${escape(s.notes)}</p>`
    }
    modal('Sources & limits',section(layer.source)+section(outlines.source)+disputed.map(d=>section(d.source)).join('')+section('au')+section('flags')+
      '<p><a href="data/sources.json">Full source ledger</a></p><h3>Map view</h3><p>The Map view uses a 25 km grid. Its GDP tiles are national totals shared out by population, not local measurements. Country figures do not describe individual locations. <a href="hex-map.html">Open the Map</a></p>')
  }
  $('#status').hidden=true
  $('main').hidden=false
  render()
}
init().catch(err=>{
  console.error(err)
  $('#status').hidden=false
  $('#status').textContent='Unable to load the country data. Check your connection and reload.'
})
if (!onClaude && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.warn)
