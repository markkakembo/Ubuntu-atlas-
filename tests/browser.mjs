import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync } from 'node:fs'
import binary from '@sparticuz/chromium'
import { chromium } from 'playwright'
import { read } from '../scripts/hash-data.mjs'
import { format } from '../logic.js'

const data=read('data/series.json')
const server=spawn('python3',['-u','-m','http.server','0','--bind','127.0.0.1','--directory',process.env.SITE || 'dist'],{stdio:['ignore','pipe','ignore']})
let browser
try {
  const [output]=await once(server.stdout,'data')
  const base='http://127.0.0.1:'+output.toString().match(/port (\d+)/)[1]+'/'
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
    console.log(width,height,'identical screenshots')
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
  console.log('Map, table, six layers, missing values, CSV, sharing, offline reload passed')
  await context.setOffline(false)
  if (!read('tests/fixtures/data-hashes.json')['data/hexes.json']) {
    await page.route('**/data/hexes.json',r=>r.fulfill({status:404}))
    await page.goto(base+'hex-map.html')
    await page.click('#loading a')
    await page.waitForSelector('#globe')
    console.log('Original map 404 recovery passed')
  }
  await page.unrouteAll({behavior:'wait'})
  await page.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort())
  if ((await page.request.get(base+'data/hexes.json')).ok()) {
    await page.goto(base+'hex-map.html')
    await page.waitForSelector('#loading',{state:'hidden'})
    await page.click('#openAsk')
    assert(await page.isDisabled('#askText')) // chat needs claude.ai, and says so elsewhere
    assert((await page.textContent('#askLog')).includes('claude.ai'))
    await page.screenshot({path:'test-results/hex-map.png'})
    console.log('Hex map, agent overlay and signed-out chat passed')
  } else console.log('SKIPPED hex map: data/hexes.json is not installed')
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  server.kill()
}
