import { candidate,rules } from './assistant.mjs'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

export const cases = readFileSync('bench/conversation/cases.tsv','utf8').trim().split('\n').map(r=>r.split('\t'))
export async function score(log,mode) {
  assert.equal(log.length,cases.length)
  assert.equal(new Set(cases.map(c=>c[2])).size,cases.length)
  const totals = {}
  for (const [i,[group,target,text,prior]] of cases.entries()) {
    const {result,raw} = await candidate(text,prior,async()=>{assert.equal(typeof log[i],'string');return log[i]},mode)
    assert.equal(raw??null,log[i])
    for (const [arm,r] of Object.entries({baseline:rules(text),rules:rules(text,prior),hybrid:result})) {
      const counter = (totals[arm]??={})[group]??={correct:0,wrong:0,abstain:0}
      if (r) for (const row of r.rows) {
        for (const part of [row.country,String(row.year),row.source.unit,row.source.measure,row.source.publisher,row.source.url,row.value.toLocaleString('en-US',{maximumSignificantDigits:5})])
          assert.ok(r.html.includes(part.replaceAll('&','&amp;')) || r.html.includes(part))
      }
      const route = r?.route??'-'
      counter[route===target?'correct':route==='-'?'abstain':'wrong']++
    }
  }
  return totals
}
