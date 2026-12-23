import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const read = file => JSON.parse(readFileSync(file, 'utf8'))
export const baseline = 'tests/fixtures/data-hashes.json'
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort()
    .map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}'
  return JSON.stringify(value)
}

export function hashes() {
  const files = ['data', 'i18n'].flatMap(folder => readdirSync(folder).sort()
    .filter(name => name.endsWith('.json')).map(name => folder + '/' + name))
  return Object.fromEntries(files.map(file =>
    [file, createHash('sha256').update(canonical(read(file))).digest('hex')]))
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const current = hashes()
  delete current['data/hexes.json'] // not in git; validate.mjs checks its digest
  writeFileSync(baseline, JSON.stringify(current, null, 2) + '\n')
}
