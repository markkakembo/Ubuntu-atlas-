import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import binary from '@sparticuz/chromium'
import { chromium } from 'playwright'
import { read } from '../scripts/hash-data.mjs'
import { format } from '../logic.js'

const data=read('data/series.json')
// GitHub Pages serves the site from a subfolder, so the tests do too.
const root=mkdtempSync(join(tmpdir(),'atlas-'))
symlinkSync(resolve(process.env.SITE || 'dist'),join(root,'Ubuntu-atlas-'))
const passed=[]
const note=(...words)=>{ console.log(...words); passed.push(words.join(' ')) }
const server=spawn('python3',['-u','-m','http.server','0','--bind','127.0.0.1','--directory',root],{stdio:['ignore','pipe','ignore']})
let browser
try {
  const [output]=await once(server.stdout,'data')
  const base='http://127.0.0.1:'+output.toString().match(/port (\d+)/)[1]+'/Ubuntu-atlas-/'
  // The bundled Chromium is Linux only. Elsewhere, use the installed Chrome.
  browser=await chromium.launch(process.platform==='linux'
    ? {args:binary.args,executablePath:await binary.executablePath()} : {channel:'chrome'})
  const context=await browser.newContext({permissions:['clipboard-read','clipboard-write']})
  const page=await context.newPage()
  page.setDefaultTimeout(12000)
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort())
  await page.goto(base)
  await page.waitForSelector('main')
  await page.evaluate(async()=>{ await navigator.serviceWorker.ready })
  assert.equal(await page.locator('#land path').count(),55)
  mkdirSync('test-results',{recursive:true})
  for (const [width,height] of [[390,844],[1280,800],[1920,1080]]) {
    await page.setViewportSize({width,height})
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.evaluate(async()=>{
      await document.fonts.ready
      await Promise.all([...document.images].map(im=>im.decode()))
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))
    })
    const shot=()=>page.screenshot({fullPage:false,path:'test-results/'+width+'-first.png',animations:'disabled'})
    await page.screenshot({animations:"disabled"}) // finish the initial compositor pass
    const first=await shot()
    const repeat=await page.screenshot({fullPage:false,path:'test-results/'+width+'.png',animations:'disabled'})
    assert(first.equals(repeat),'Screenshot mismatch at '+width)
    note('Layout fits and draws the same twice at '+width+' × '+height)
  }
  for (const [key,s] of Object.entries(data)) {
    await page.selectOption('#indicator',key)
    await page.locator('#year').press('End')
    assert.equal(await page.textContent('#primary strong'),format(s.values.UGA[s.years.at(-1)]))
    await page.click('#citation')
    assert((await page.textContent('#body')).includes('World Bank'))
    await page.click('dialog button')
  }
  await page.selectOption('#indicator','internet')
  await page.click('#land [data-iso="DZA"]')
  assert.equal(await page.inputValue('#a'),'DZA')
  await page.selectOption('#b','ESH')
  assert.equal(await page.textContent('#secondary strong'),'No data')
  await page.locator('#year').press('Home')
  assert.equal(+await page.inputValue('#year'),data.internet.years[0])
  await page.click('#next')
  await page.click('#tableTab')
  assert.equal(await page.locator('#table tbody tr').count(),55)
  await page.fill('#filter','SYC')
  await page.click('#table tbody button')
  assert.equal(await page.inputValue('#a'),'SYC')
  await page.click('#share')
  const link=await page.evaluate(()=>navigator.clipboard.readText())
  assert.equal(link,page.url())
  const [download]=await Promise.all([page.waitForEvent('download'),page.click('#csv')])
  const records=readFileSync(await download.path(),'utf8').split('\r\n')
  assert.equal(records.length,1+55*data.internet.years.length)
  assert(records.some(row=>row.includes('"ESH"')&&row.includes('"IT.NET.USER.ZS",""')))
  await context.setOffline(true)
  await page.reload()
  await page.waitForSelector('#table')
  assert.equal(await page.inputValue('#a'),'SYC')
  assert.equal(await page.inputValue('#b'),'ESH')
  assert.equal(await page.inputValue('#indicator'),'internet')
  assert.equal(page.url(),link)
  await page.click('#mapTab')
  assert.equal(await page.locator('#land path').count(),55)
  assert(await page.evaluate(async()=>{await Promise.all([...document.images].map(im=>im.decode())); return true}))
  note('Map, table, six layers, missing values, CSV, sharing, offline reload passed')
  await context.setOffline(false)
  await page.route('**/data/hexes.json',r=>r.fulfill({status:404}))
  await page.goto(base+'hex-map.html')
  await page.click('#loading a')
  await page.waitForSelector('#globe')
  note('Full map 404 recovery passed')
  await page.unroute('**/data/hexes.json')
  // Drawing 55,279 hexes takes about 2 s on a laptop, but far longer on CI without a GPU.
  page.setDefaultTimeout(60000)
  const start=Date.now()
  await page.click('#fullMap')
  await page.waitForSelector('#loading',{state:'hidden'})
  note('Full map opened in '+((Date.now()-start)/1000).toFixed(1)+' s on a machine with no graphics card')
  assert(page.url().endsWith('/hex-map.html'))
  for (const [layer,start] of [['g_coverage','Missing genome'],['g_apol1_hr','Kidney-risk'],['dhs_vacc','Child vacc'],['census','Census vs']]) {
    await page.goto(base)
    await page.click(`.start a:has-text("${start}")`)
    await page.waitForSelector('#loading',{state:'hidden'})
    assert.equal(await page.inputValue('#lens'),layer)
    assert.equal(await page.locator('#legend .caution').count(),layer==='g_apol1_hr'?1:0)
    await page.screenshot({path:'test-results/'+layer+'.png'})
  }
  note('Four Start here links open their layers')
  const news=read('data/news.json').countries
  const panels=await page.evaluate(()=>{
    const text=()=>document.querySelector('#iBody .news').textContent
    const links=()=>[...document.querySelectorAll('#iBody .news li a')].map(a=>a.href)
    openCountry('BEN','civ'); const country=text(), sites=links()
    openCountry('TZA','civ'); const gap=text()
    select(CITIES.find(c=>c.iso==='GHA').h); const city=text()
    select([...HEX.c].findIndex((c,i)=>CIVS[c].iso==='COD'&&!cityByHex.get(i)),'hex'); const tile=text()
    return {country,sites,gap,city,tile}
  })
  for (const o of news.BEN.outlets) assert(panels.country.includes(o.name))
  assert.deepEqual(panels.sites,news.BEN.outlets.flatMap(o=>o.site?[o.site]:[]))
  assert(panels.country.includes('state-controlled'))
  assert(panels.gap.includes(news.TZA.gap))
  assert(panels.city.includes('Myjoyonline'))
  assert(panels.tile.includes('Radio Okapi') && panels.tile.includes('run by the UN'))
  await page.locator('#iBody .news').scrollIntoViewIfNeeded()
  await page.screenshot({path:'test-results/news.png'})
  await page.evaluate(()=>closePanels())
  note('News sources on tiles, cities and countries passed')
  await page.goto('about:blank')
  await page.goto(base+'hex-map.html#kenya')
  await page.waitForSelector('#loading',{state:'hidden'})
  await page.waitForSelector('#routes')
  const routes=read('data/routes.json')
  const panel=await page.textContent('#iBody')
  assert(panel.includes('Mombasa: ships able to carry') && panel.includes(routes.countries.KEN.containers[0].toLocaleString('en')))
  assert(panel.includes('Former flights') && panel.includes('Railways closed'))
  assert.equal(await page.locator('.routekey').count(),0)
  await page.click('#lgLayers')
  for (const id of ['rail','sea','air']) await page.check('#ly-'+id)
  assert.equal(await page.locator('.routekey b').count(),3)
  const tip=await page.evaluate(()=>{ const p=ROUTES.ports.find(p=>p.n==='Mombasa'),[x,y]=toScreen(p.x,p.y); return routeTip(routeAt(x,y)) })
  assert(tip.includes('Port of Mombasa'))
  const shown=()=>page.evaluate(()=>ROUTES.items.rail.filter(routeShown).length)
  const all=await shown()
  await page.uncheck('#ly-former')
  assert.equal(all-await shown(),routes.rail.filter(r=>r.iso==='KEN'&&r.s==='closed').length)
  await page.check('#ly-former')
  await page.screenshot({path:'test-results/routes.png'})
  await page.evaluate(()=>{ Object.assign(layersOn,{rail:false,sea:false,air:false}); renderLayers(); renderLegend(); clearFocus() })
  note('Rail, sea and air routes, former routes and capacities passed')
  await page.click('#openAsk')
  assert(await page.isDisabled('#askText')) // chat needs claude.ai, and the panel says so
  assert((await page.textContent('#askLog')).includes('claude.ai'))
  await page.screenshot({path:'test-results/hex-map.png'})
  note('Full map link, grid and signed-out chat passed')
  await page.goto('about:blank')
  await page.goto(base+'#uganda')
  await page.waitForSelector('#loading',{state:'hidden'})
  assert(page.url().includes('hex-map.html#'))
  assert((await page.textContent('#crumb')).includes('Uganda'))
  await page.click('a.brand')
  await page.waitForSelector('#globe')
  note('Old place links and the way back passed')
  const framed=await context.newPage()
  framed.on('pageerror',err=>errors.push(err.message))
  await framed.addInitScript(()=>{ window.saved=[]; window.claude={use:async n=>n==='downloads'?{save:async f=>{window.saved.push(f.filename)}}:null} })
  await framed.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort())
  await framed.goto(base)
  await framed.click('#csv')
  assert.deepEqual(await framed.evaluate(()=>window.saved),['ubuntu-atlas-electricity.csv'])
  assert(await framed.isHidden('#install') && await framed.isHidden('#share'))
  note('claude.ai version hides what its frame blocks')
  await page.goto(base)
  await page.click('.about a')
  await page.waitForSelector('#results:not(:empty)')
  assert.equal(new URL(page.url()).pathname,'/Ubuntu-atlas-/checks.html')
  note('Test results page opens')
  assert.deepEqual(errors,[])
  writeFileSync('test-results/browser.json',JSON.stringify(passed))
} finally {
  await browser?.close()
  server.kill()
  rmSync(root,{recursive:true})
}
