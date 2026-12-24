import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const read = f => readFileSync(f,'utf8')
const json = f => JSON.parse(read(f))
const CIVS = json('data/countries.json')
const { lookup, labels } = runInNewContext(`
  ${read('js/focus.js')}
  ${read('js/ask.js')}
  ${read('js/national-ask.js')}
  LIVE = snapshot
  applyValues(LIVE.values)
  ;nationalAsk
`, { CIVS, civByIso:Object.fromEntries(CIVS.map(c=>[c.iso,c])), SOURCES:json('data/sources.json'),
  snapshot:json('data/live.json'), EXP:{civs:{cols:{}}}, HEX:{n:0}, REGS:[], esc:String })

test.each([
  ['GDP in Uganda','And Kenya?','KEN','gdp_usd'],
  ['Internet use in Morocco','How about Ghana?','GHA','internet'],
  ['Life expectancy in Kenya','What about Uganda?','UGA','life_exp'],
  ['GDP in Zambia','And inflation?','ZMB','inflation'],
  ['Internet use in Ghana','What about GDP per capita?','GHA','gdp_pc'],
  ['Life expectancy in Kenya','And electricity access?','KEN','elec_access'],
  ['Electricity access in Ghana','And Morocco?','MAR','elec_access'],
  ['Under-five mortality in Kenya','How about Nigeria?','NGA','u5_mort']
])('%s then %s', (first,second,iso,key)=>{
  expect(lookup(second,lookup(first).context).context).toEqual({iso,key})
})

test('an unsupported turn, comparison or explicit year clears context',()=>{
  const prior = lookup('GDP in UGA').context
  for (const text of ['And Kampala?', 'And women?', 'Compare with Uganda','How about Congo?',
    'And Kenya in 2040?', 'GDP in Uganda in 2025', 'Compare with Kenya', 'GDP in France']) {
    const next = lookup(text,prior)
    expect(next.context,text).toBeNull()
    expect(lookup('And Kenya?',next.context).html).toContain('outside this lookup')
  }
})
test('new standalone queries override previous context and comparisons retain input order',()=>{
  const prior = lookup('GDP in UGA').context
  expect(lookup('Life expectancy in Ghana',prior).context).toEqual({iso:'GHA',key:'life_exp'})
  const html = lookup('Compare with Kenya',prior).html
  expect(html).toMatch(/Uganda.*Kenya/)
  expect(lookup('GDP in Kenya and UGA').html).toMatch(/Kenya.*Uganda/)
})

test('citations retain the publisher query, revision status and scope',()=>{
  const held = lookup('GDP in CAF')
  expect(held.citation).toContain('Revision under review')
  expect(held.citation).toContain('country/CAF/indicator/NY.GDP.MKTP.CD?date=')
  const who = lookup('Doctors per 10,000 people in Kenya')
  expect(who.citation).toContain('World Health Organization')
  expect(who.citation).toContain('HWF_0001')
  for(const question of ['GDP in Uganda in 1901','GDP in Kampala','GDP in France'])
    expect(lookup(question).citation).toBeNull()
})
test('all menu citations agree with the answer, including suppressed records',()=>{
  let sourced = 0
  for (const c of CIVS) for(const [,label] of labels){
    const {html,citation} = lookup(label+' in '+c.iso)
    const url = html.match(/href="([^"]+)"/)?.[1]
    if (!url) { expect(citation).toBeNull(); continue }
    sourced++
    expect(citation).toContain(url)
    for (const part of html.replace(/<[^>]+>/g,'\n').split('\n').filter(Boolean))
      expect(citation).toContain(part)
  }
  expect(sourced).toBeGreaterThan(0)
})
test('different years are visible in both the comparison and its citation',()=>{
  const pair = CIVS.map(c=>lookup('Doctors per 10000 people in Kenya and '+c.iso)).find(r=>r.html.includes('Different observation years'))
  expect(pair.citation).toContain('Different observation years')
  expect(pair.citation.match(/https:/g)).toHaveLength(2)
})
