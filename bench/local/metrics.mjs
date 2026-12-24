import assert from 'node:assert/strict'
import { abstains, figures, matches, unitCheck, years } from '../score.mjs'

// This test is deliberately narrower than free-text factuality.
// Match the target record only. Metadata, other tools and dates are never numeric evidence.
export function grade({ answer, stop }, q, record, spec, series) {
  const complete = ['eogToken', 'stopGenerationTrigger'].includes(stop)
  const nums = figures(answer)
  const dates = years(answer)
  if (q.kind !== 'numeric') {
    return { abstained: complete && abstains(answer) && !nums.length && !dates.length }
  }
  const indicator = spec.indicators.find(i => i.key === q.key)
  const refs = series[q.key][q.iso]
  const first = nums[0]
  const year = dates.length === 1 ? dates[0] : null
  const rightYear = year !== null && year === record.year
  const named = new RegExp(spec.publishers[q.publisher].accept, 'i').test(answer)
  const source = record.source
  const publisherNamed = complete && named
  const publisherGrounded = publisherNamed && record.iso === q.iso &&
    source?.code === indicator.code && new RegExp(spec.publishers[q.publisher].accept, 'i').test(source.publisher)
  const valueYear = complete && rightYear && !!first && Number.isFinite(refs[year]) &&
    matches(first, refs[year]) && matches(first, record.value)
  const unit = first && unitCheck(answer, first, indicator.unit) === 'right' &&
    (indicator.unit !== 'points' || /\b(points?|index)\b/i.test(answer))
  return { valueYear, publisherNamed, publisherGrounded,
    latestValueYear: valueYear && year === Math.max(...Object.keys(refs).map(Number)),
    strict: Boolean(valueYear && nums.length === 1 && unit && publisherGrounded) }
}

export function paired(rows, field) {
  const out = { n: rows.length, before: 0, after: 0, gains: 0, losses: 0 }
  for (const row of rows) {
    const a = row.before[field], b = row.after[field]
    assert.equal(typeof a, 'boolean')
    assert.equal(typeof b, 'boolean')
    out.before += Number(a)
    out.after += Number(b)
    out.gains += Number(!a && b)
    out.losses += Number(a && !b)
  }
  return out
}

export function indexAnswers(ids, replies) {
  assert.equal(new Set(ids).size, ids.length)
  const pairs = new Map(ids.map(id => [id, {}]))
  for (const r of replies) {
    const pair = pairs.get(r.id)
    assert(pair && ['before','after'].includes(r.arm) && !pair[r.arm], 'Unexpected or duplicate reply')
    pair[r.arm] = r
  }
  assert.equal(replies.length, 2 * ids.length, 'Incomplete comparison')
  return pairs
}
