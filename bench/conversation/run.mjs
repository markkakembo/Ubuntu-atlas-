import { loadModel,candidate } from './assistant.mjs'
import { readFileSync,writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { cases,score } from './score.mjs'

const [weights,runtime,out,mode='names'] = process.argv.slice(2)
if (!['names','letters'].includes(mode)) throw Error('Unknown mode')
const model = await loadModel(weights,runtime,mode)
try {
  if (out==='--chat') {
    const rl = createInterface({input:process.stdin,output:process.stdout})
    let previous
    try {
      for (;;) {
        const text = (await rl.question('Atlas > ')).trim()
        if (!text) break
        const { result, raw } = await candidate(text,previous,model.classify,mode)
        previous = undefined
        if (!result) { console.log('No supported national lookup.'); continue }
        if (raw!==undefined && (await rl.question('Use national snapshot for '+result.rows[0].country+' ('+result.rows[0].iso+'), '+result.rows[0].source.measure+'? [y/N] ')).trim().toLowerCase()!=='y') continue
        console.log(result.html.replace(/<br>|<\/p>/g,'\n').replace(/<[^>]*>/g,''))
        for (const row of result.rows) console.log(row.source.url)
        previous = result.context
      }
    } finally { rl.close() }
  } else {
    const log = []
    for (const [,,text,prior] of cases) {
      const {raw} = await candidate(text,prior,model.classify,mode)
      log.push(raw??null)
    }
    const report = await score(log,mode)
    const inputs = ['js/ask.js','js/focus.js','js/national-ask.js','data/countries.json','data/live.json','data/sources.json',
      ...['cases.tsv','assistant.mjs','score.mjs','run.mjs'].map(f=>'bench/conversation/'+f)]
    const hashes = Object.fromEntries(inputs.map(f=>[f,createHash('sha256').update(readFileSync(f)).digest('hex')]))
    writeFileSync(out,JSON.stringify({mode,hashes,log,report},null,2)+'\n',{flag:'wx'})
    console.log(report.hybrid)
  }
} finally { await model.close() }
