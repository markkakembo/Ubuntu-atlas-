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
