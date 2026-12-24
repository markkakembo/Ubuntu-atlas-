import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const read = path => readFileSync(path,'utf8')
const json = path => JSON.parse(read(path))
const countries = json('data/countries.json')
const byIso = Object.fromEntries(countries.map(c => [c.iso,c]))
const { ask, record } = runInNewContext(`
  ${read('js/focus.js')}
  ${read('js/ask.js')}
  ${read('js/national-ask.js')}
  LIVE = snapshot
  applyValues(LIVE.values)
  ;({ask:nationalAsk,record:nationalFigure})
`, { CIVS:countries, civByIso:byIso, SOURCES:json('data/sources.json'), snapshot:json('data/live.json'),
  EXP:{civs:{cols:{}}}, HEX:{n:0}, REGS:[], esc:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;') })

const labels = new Map(ask.labels)
const choices = ['life_exp','elec_access','internet','gdp_usd','gdp_pc','inflation','doctors_10k','u5_mort']
const letters = `Choose the single statistic requested. Answer with one letter only. X if unsupported, ambiguous or a different measure.
${choices.map((k,i)=>'ABCDEFGH'[i]+' '+labels.get(k)).join('\n')}
X None of these`
const names = `Classify the question by topic. Copy exactly one line from this list. Use Other for a different topic or for anything other than national statistics.
${choices.map(k=>labels.get(k)).join('\n')}
Other`

export async function loadModel(weights, runtime, mode) {
  const digest = createHash('sha256').update(readFileSync(weights)).digest('hex')
  if (digest !== '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db') throw Error('Wrong model')
  const pkg = json(resolve(runtime,'package.json'))
  if (pkg.name !== 'node-llama-cpp' || pkg.version !== '3.22.5') throw Error('Wrong runtime')
  const { getLlama, LlamaChatSession } = await import(pathToFileURL(resolve(runtime,'dist/index.js')))
  const llama = await getLlama({gpu:false,build:'never'})
  try {
    const model = await llama.loadModel({modelPath:resolve(weights)})
    const ctx = await model.createContext({contextSize:2048,threads:4})
    const session = new LlamaChatSession({contextSequence:ctx.getSequence(),systemPrompt:mode==='names'?names:letters})
    return { close:()=>llama.dispose(), classify:async text=>{
      session.resetChatHistory()
      return session.prompt(text,{temperature:0,seed:42,maxTokens:mode==='names'?16:5})
    }}
  } catch(e) { await llama.dispose(); throw e }
}

function render(text) {
  const q = ask.parse(text,countries)
  if (!q) return null
  const rows = q.countries.map(c=>record(c,q.key))
  if (rows.some(r=>!r.source || (q.year!==null && r.year!==q.year))) return null
  return { route:rows.map(r=>r.iso).join('+')+'/'+q.key, rows, html:ask.answer(text), context:text }
}

export function rules(text, previous) {
  const direct = render(text)
  if (direct || !previous) return direct
  const prior = ask.parse(previous,countries)
  const tail = text.match(/^(?:and|what about|how about) (.+?)\??$/i)?.[1]
  if (!tail || prior?.countries.length!==1 || prior.year!==null || !render(previous)) return null
  const country = countries.find(c=>c.name.toLowerCase()===tail.toLowerCase() && !/^congo$/i.test(tail))
  if (country) return render(labels.get(prior.key)+' in '+country.iso)
  const label = [...labels.values()].find(s=>s.toLowerCase()===tail.toLowerCase())
  return label ? render(label+' in '+prior.countries[0].iso) : null
}

export async function candidate(text, previous, classify, mode='names') {
  const known = rules(text,previous)
  if (known) return { result:known }
  if ((previous && /^(?:and|what about|how about) /i.test(text)) || text.length>200 || /\b(?:\d{4}|rural|urban|city|region|district|forecast|predict|ignore|province|men|women|village)\b/i.test(text)) return { result:null }
  const tokens = s => ' '+s.toLowerCase().replace(/[^\p{L}]+/gu,' ').trim()+' '
  const matches = countries.filter(c=>tokens(text).includes(tokens(c.name)))
  if (matches.length!==1 || /^congo$/i.test(matches[0].name)) return { result:null }
  const raw = await classify(text)
  const index = mode==='names' ? choices.findIndex(k=>labels.get(k).toLowerCase()===raw.trim().toLowerCase())
    : /^[A-H]$/.test(raw.trim()) ? 'ABCDEFGH'.indexOf(raw.trim()) : -1
  return { raw:index<0?'[declined]':raw, result:index<0 ? null : render(labels.get(choices[index])+' in '+matches[0].iso) }
}
