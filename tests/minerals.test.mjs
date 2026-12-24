import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { test } from 'vitest'
import { read } from '../scripts/hash-data.mjs'

const { mineralsOf, mineralGroup } = runInNewContext(readFileSync('js/minerals.js', 'utf8') + ';({ mineralsOf, mineralGroup })', {})
const { mines } = read('data/points.json')
const names = text => Array.from(mineralsOf(text))

test('reads the USGS commodity lists', () => {
  assert.deepEqual(names('Columbium (Niobium), REE,'), ['Niobium', 'Rare earths'])
  assert.deepEqual(names('Gem (ruby, sapphire), Gold'), ['Gem', 'Gold'])
  assert.deepEqual(names('Cooper, Gold)'), ['Copper', 'Gold'])
})

test('every deposit has a named mineral, and rare earths match the source text', () => {
  for (const p of mines) assert(names(p.commodity).length && names(p.commodity).every(m => /^[A-Z][A-Za-z ]+$/.test(m)), p.name + ': ' + p.commodity)
  const count = m => mines.filter(p => names(p.commodity).includes(m)).length
  assert.equal(count('Rare earths'), mines.filter(p => /\bREE\b/.test(p.commodity)).length)
  assert.equal(count('Niobium'), mines.filter(p => /Niobium/.test(p.commodity)).length)
  assert.equal(mineralGroup('Lithium'), 'rare')
  assert.equal(mineralGroup('Limestone'), 'other')
})
