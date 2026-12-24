import { test,expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { candidate,rules } from '../bench/conversation/assistant.mjs'
import { score,cases } from '../bench/conversation/score.mjs'

test.each(['names','letters'])('replay %s suggestions without a model or network',async mode=>{
  const {hashes,log,report} = JSON.parse(readFileSync('bench/conversation/'+mode+'.json'))
  expect(cases).toHaveLength(72)
  expect(log.filter(x=>x!==null)).toHaveLength(47)
  for (const [path,digest] of Object.entries(hashes)) if (path.startsWith('bench/conversation/'))
    expect(createHash('sha256').update(readFileSync(path)).digest('hex')).toBe(digest)
  expect(await score(log,mode)).toEqual(report)
})
test('follow-ups do not invent context or drop a year, place or subgroup',()=>{
  expect(rules('And Ghana?','GDP in Kenya')?.route).toBe('GHA/gdp_usd')
  for (const prior of [undefined,'GDP in Kenya and Uganda','GDP in Kenya in 2024','GDP in Kampala'])
    expect(rules('And Ghana?',prior)).toBeNull()
  expect(rules('And children?','Internet in Ghana')).toBeNull()
})
test('generated numbers, links and unlisted measures cannot become a record',async()=>{
  for (const raw of ['42','GDP https://example.com','Other','GDP\nInflation',''])
    expect((await candidate('Tell me about the economy in Uganda',null,async()=>raw)).result).toBeNull()
  const {result} = await candidate('Tell me about the economy in Uganda',null,async()=>'GDP')
  expect(result.route).toBe('UGA/gdp_usd')
  expect(result.html).toContain('country/UGA/indicator/NY.GDP.MKTP.CD')
})
test('scoring rejects missing outputs and unexpected model use',async()=>{
  await expect(score([],'names')).rejects.toThrow()
  await expect(score(cases.map(()=>'GDP'),'names')).rejects.toThrow()
})
test('a complete new question can change topics after a follow-up',async()=>{
  const prior = rules('And Kenya?','Life expectancy in Uganda').context
  const next = await candidate('In Rwanda what proportion of residents can get electricity?',prior,async()=>'Electricity access')
  expect(next.result.route).toBe('RWA/elec_access')
})
