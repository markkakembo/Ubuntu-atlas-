import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const read = name => readFileSync(name,'utf8')
const CIVS = JSON.parse(read('data/countries.json'))
const { parse, labels } = runInNewContext(read('js/national-ask.js') + '\nnationalAsk')
test('all national selector combinations resolve to the requested indicator and ISO', () => {
  for (const c of CIVS) for (const [key, label] of labels) {
    const query = parse(label+' in '+c.iso, CIVS)
    expect(query?.key, label+' in '+c.iso).toBe(key)
    expect(query.countries.map(x=>x.iso)).toEqual([c.iso])
  }
})
test('multiword names and units remain intact', () => {
  const ask = s => parse(s,CIVS)
  expect(ask('What is the GDP per capita of South Sudan in 2024?')).toMatchObject({key:'gdp_pc',year:2024,countries:[{iso:'SSD'}]})
  expect(ask('Life expectancy in Uganda and Kenya').countries.map(c=>c.iso)).toEqual(['UGA','KEN'])
  expect(ask('Doctors per 10,000 people in Kenya').year).toBeNull()
  expect(ask('GDP in Guinea-Bissau').countries[0].iso).toBe('GNB')
})
test('unsupported places, dates and compound questions cannot borrow a figure', () => {
  for(const question of ['GDP in Kampala, Uganda','GDP in Congo','GDP in France','GDP 2020 to 2024 Uganda',
    'GDP and literacy in Uganda','GDP in Uganda or France','Why is GDP low in Uganda?','GDP in Uganda region'])
    expect(parse(question,CIVS), question).toBeNull()
})
