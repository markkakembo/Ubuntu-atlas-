import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { test } from 'vitest'
import { read } from '../scripts/hash-data.mjs'

const { mineralsOf, mineralGroup } = runInNewContext(readFileSync('js/minerals.js', 'utf8') + ';({ mineralsOf, mineralGroup })', {})
const data = read('data/minerals.json')
const names = text => Array.from(mineralsOf(text))

test('one mineral has one name, whatever the source calls it', () => {
  assert.deepEqual(names('Rare Earth elements (REE)'), ['Rare earths'])
  assert.deepEqual(names('Tantalum and niobium (columbium)'), ['Tantalum', 'Niobium'])
  assert.deepEqual(names('Heavy minerals (ilmenite, rutile, zircon)'), ['Heavy mineral sands'])
  assert.deepEqual([names('Iron Ore'), names('Iron ore'), names('Colbalt')], [['Iron'], ['Iron'], ['Cobalt']])
})

test('every site has a mineral the filter can find', () => {
  const all = [...data.deposits, ...data.mines, ...data.exploration]
  for (const p of all) for (const m of p.metals) assert(names(m).length && names(m).every(n => /^[A-Z][a-z -]+$/.test(n)), p.name + ': ' + m)
  const count = m => all.filter(p => p.metals.flatMap(names).includes(m)).length
  assert.equal(count('Rare earths'), all.filter(p => p.metals.some(m => /REE/.test(m))).length)
  assert.equal(mineralGroup('Lithium'), 'rare')
  assert.equal(mineralGroup('Limestone'), 'other')
})
