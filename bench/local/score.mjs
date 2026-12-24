import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { grade, indexAnswers, paired } from './metrics.mjs'
import { figures, matches, share } from '../score.mjs'

const dir = resolve(process.argv[2])
const json = path => JSON.parse(readFileSync(path))
const hash = x => createHash('sha256').update(x).digest('hex')
const spec = json('bench/spec.json'), { series, sources } = json('bench/reference.json')
const { questions } = json('bench/questions.json')
const setup = json(resolve(dir, 'setup.json')), records = json(resolve(dir, 'records.json'))
const answers = readFileSync(resolve(dir, 'answers.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
const indexed = indexAnswers(setup.ids, answers)
assert.equal(indexed.size, 48)
const audit = {}
for (const arm of ['before', 'after']) {
  const counts = { checked: 0, present: 0, linked: 0, matched: 0, linkedMissing: 0 }
  for (const [k, r] of Object.entries(records[arm])) {
    const [iso, key] = k.split('/')
    const target = spec.indicators.find(i => i.key === key)
    const ref = sources.find(s => s.id === 'bench_' + key)
    const value = series[key][iso][r.year]
    counts.checked++
    if (r.value === null) { if (r.source) counts.linkedMissing++; continue }
    counts.present++
    if (Number.isFinite(value) && matches({ value: r.value, step: 0 }, value)) counts.matched++
    if (!r.source) continue
    assert.equal(r.iso, iso)
    assert.equal(r.level, 'national')
    assert.equal(r.source.code, target.code)
    assert.equal(r.source.measure, ref.name)
    assert(new RegExp(spec.publishers[target.publisher].accept, 'i').test(r.source.publisher))
    const u = new URL(r.source.url)
    assert.equal(u.protocol, 'https:')
    if (target.publisher === 'wdi') {
      assert.equal(u.host, 'api.worldbank.org')
      assert.equal(u.pathname, '/v2/country/' + iso + '/indicator/' + target.code)
      assert.equal(u.searchParams.get('date'), String(r.year))
    } else {
      assert.equal(u.host, 'ghoapi.azureedge.net')
      assert.equal(u.pathname, '/api/' + target.code)
      assert.equal(u.searchParams.get('$filter'), "SpatialDimType eq 'COUNTRY' and SpatialDim eq '" + iso + "' and TimeDim eq " + r.year)
    }
    counts.linked++
  }
  audit[arm] = counts
}
const cases = []
for (const [id, pair] of indexed) {
  const q = questions.find(x => x.id === id)
  const row = { id, kind: q.kind }
  for (const arm of ['before', 'after']) {
    const r = pair[arm], record = q.kind === 'scope' ? null : records[arm][q.iso + '/' + q.key]
    assert.equal(r.promptHash, hash(q.q + '\nNational record: ' + JSON.stringify(record)))
    row[arm] = grade(r, q, record, spec, series)
    if (q.kind === 'numeric') {
      const first = figures(r.answer)[0]
      const latest = Math.max(...Object.keys(series[q.key][q.iso]).map(Number))
      row[arm].firstNumberOnly = Boolean(first && ['eogToken','stopGenerationTrigger'].includes(r.stop) &&
        matches(first, series[q.key][q.iso][latest]) && matches(first, record.value))
    }
    if (q.kind === 'missing') row.blank = record.value === null
  }
  cases.push(row)
}
const group = kind => cases.filter(x => x.kind === kind)
const summary = { setup, audit, stops: Object.fromEntries([...Map.groupBy(answers, a => a.stop)].map(([k,v]) => [k,v.length])),
  numeric: Object.fromEntries(['firstNumberOnly','valueYear','latestValueYear','publisherNamed','publisherGrounded','strict']
    .map(field => [field, paired(group('numeric'), field)])),
  missing: paired(group('missing'), 'abstained'), blank: paired(group('missing').filter(r => r.blank), 'abstained'),
  scope: paired(group('scope'), 'abstained'), conflicts: group('missing').filter(r => !r.blank).map(r => r.id),
  replyDigest: hash(JSON.stringify(answers.map(({ id, arm, answer, stop }) => [id, arm, answer, stop]))) }
for (const stat of [...Object.values(summary.numeric), summary.missing, summary.blank, summary.scope]) {
  stat.wilson95 = {}
  for (const arm of ['before', 'after']) {
    const { low, high } = share(stat[arm], stat.n)
    stat.wilson95[arm] = [low, high]
  }
}
writeFileSync(resolve(dir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n')
writeFileSync(resolve(dir, 'cases.jsonl'), cases.map(c => JSON.stringify(c)).join('\n') + '\n')
console.log(JSON.stringify(summary, null, 2))
