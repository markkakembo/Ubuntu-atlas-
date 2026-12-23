// node bench/run.mjs data                       compare the guide's tools with the publishers; no model, no key
// node bench/run.mjs plan                       show how many questions a run asks
// node bench/run.mjs ask --max-usd 5            run the guide (needs ANTHROPIC_API_KEY), then score it
// node bench/run.mjs score --run <folder>       score saved answers again
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { openAtlas } from './atlas.mjs'
import { cost, matches, scoreRow, share, summarise } from './score.mjs'

const read = path => JSON.parse(readFileSync(path, 'utf8'))
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const { values: opt, positionals: [mode] } = parseArgs({ allowPositionals: true, options: {
  model: { type: 'string', default: 'claude-opus-5-6' }, effort: { type: 'string' }, 'max-usd': { type: 'string' },
  run: { type: 'string' }, kind: { type: 'string' }, limit: { type: 'string' }, parallel: { type: 'string', default: '1' } } })

const spec = read('bench/spec.json'), set = read('bench/questions.json'), { series, sources } = read('bench/reference.json')
const finished = r => ['ok', 'refusal'].includes(r.status)
const readRows = file => existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : []
const NOBODY = async () => ({ error: 'not_granted' })

/** One entry per answer to collect: every question once, and the repeat questions more often. */
function jobs() {
  let list = set.questions.map(q => ({ q, rep: 0 }))
  for (const id of set.repeats)
    for (let rep = 1; rep < spec.repeats.times; rep++) list.push({ q: set.questions.find(q => q.id === id), rep })
  if (opt.kind) list = list.filter(j => j.q.kind === opt.kind)
  return opt.limit ? list.slice(0, +opt.limit) : list
}

const pct = s => s.rate === null ? 'not measured' : `${(100 * s.rate).toFixed(1)}% (${s.hits} of ${s.n}; 95% interval ${(100 * s.low).toFixed(0)} to ${(100 * s.high).toFixed(0)}%)`

async function data() {
  const atlas = await openAtlas(NOBODY), rows = [], keys = spec.indicators.map(i => i.key), countries = read('data/meta.json').countries
  try {
    for (const { iso, name } of countries) {
      const { figures } = await atlas.tool('get_country', { country: iso, indicators: keys })
      for (const key of keys) {
        const { value, year } = figures[key], known = series[key][iso], last = Math.max(...Object.keys(known).map(Number)), theirs = known[year] ?? null
        const verdict = value === null ? (last >= new Date().getFullYear() - 10 ? 'blank, but published' : 'blank')
          : theirs === null ? 'no longer published' : !matches({ value, step: 0 }, theirs) ? 'differs' : year === last ? 'agrees' : 'agrees, newer year exists'
        rows.push({ key, iso, country: name, atlas: value, atlas_year: year, publisher: theirs, latest_year: Number.isFinite(last) ? last : null, verdict })
      }
    }
  } finally { await atlas.close() }
  const shown = rows.filter(r => r.atlas !== null), good = shown.filter(r => r.verdict.startsWith('agrees'))
  const out = { what: 'Every figure the guide can look up for the benchmark indicators, compared with figures fetched separately from the publishers. No language model was used.',
    ...provenance(), agrees: { hits: good.length, n: shown.length, rate: good.length / shown.length }, verdicts: Object.fromEntries([...Map.groupBy(rows, r => r.verdict)].map(([k, v]) => [k, v.length])),
    exceptions: rows.filter(r => !['agrees', 'blank'].includes(r.verdict)) }
  mkdirSync('bench/results', { recursive: true })
  writeFileSync('bench/results/data-check.json', JSON.stringify(out, null, 1) + '\n')
  console.log(`${keys.length} indicators, ${countries.length} countries. Figures that agree with the publisher: ${good.length} of ${shown.length} (${(100 * out.agrees.rate).toFixed(1)}%)`)
  console.log(out.verdicts)
  for (const r of out.exceptions) console.log(`${r.country}, ${r.key}: atlas ${r.atlas} (${r.atlas_year}), publisher ${r.publisher}, latest year ${r.latest_year}: ${r.verdict}`)
}

function provenance() {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim()
  return { date: new Date().toISOString(), commit: git('rev-parse', 'HEAD'), uncommitted_changes: git('status', '--porcelain') !== '',
    questions_sha256: digest('bench/questions.json'), reference_sha256: digest('bench/reference.json'),
    reference_retrieved: sources[0].retrieved, guide_sha256: digest('js/ask.js') }
}

async function runGuide() {
  const model = read('bench/models.json')[opt.model], limit = Number(opt['max-usd'])
  if (!model) throw Error('Add ' + opt.model + ' and its prices to bench/models.json first')
  if (!(limit > 0)) throw Error('Set a spending limit, for example --max-usd 5')
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const client = new Anthropic({ maxRetries: 4 }), effort = opt.effort || model.effort
  const folder = opt.run || `bench/results/${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}-${opt.model}`
  mkdirSync(folder, { recursive: true })
  const file = folder + '/answers.jsonl', about = { api: client.baseURL, model: opt.model, effort, max_tokens: 16000, price_per_million: model.price, ...provenance() }
  if (existsSync(folder + '/run.json')) {
    const old = read(folder + '/run.json')
    for (const k of ['model', 'effort', 'questions_sha256', 'reference_sha256', 'guide_sha256'])
      if (old[k] !== about[k]) throw Error(`${folder} was started with a different ${k}. Start a new run.`)
  } else writeFileSync(folder + '/run.json', JSON.stringify(about, null, 1) + '\n')

  const kept = readRows(file), done = new Set(kept.filter(finished).map(r => r.id + '#' + r.rep))
  const queue = jobs().filter(j => !done.has(j.q.id + '#' + j.rep)), total = queue.length
  let spent = kept.reduce((t, r) => t + r.usd, 0), booked = 0, stopped = false, fatal = null
  // The most one request can cost: a full-length answer to 20,000 tokens of input. It is set aside
  // before each request, so requests already under way cannot take the total past the limit.
  const most = (16000 * model.price.output + 20000 * model.price.cache_write) / 1e6
  if (most > limit) throw Error(`One request can cost up to $${most.toFixed(2)}, so the limit must be higher than that`)

  async function worker() {
    let now
    const atlas = await openAtlas(async ({ messages, tools }) => {
      const job = now
      const [rules, ...rest] = messages
      if (spent + booked + most > limit) { stopped = true; job.status = 'spending_limit'; return { error: 'spending_limit' } }
      booked += most
      const started = performance.now()
      try {
        const res = await client.messages.create({ model: opt.model, max_tokens: 16000, output_config: { effort }, tools,
          // The guide's rules are the same for every question in a language, so they are cached.
          messages: [{ role: 'user', content: [{ type: 'text', text: rules.content, cache_control: { type: 'ephemeral' } }] }, ...rest] })
        const u = res.usage
        const usage = { input: u.input_tokens, output: u.output_tokens, cache_write: u.cache_creation_input_tokens || 0, cache_read: u.cache_read_input_tokens || 0 }
        job.calls.push({ ms: Math.round(performance.now() - started), stop: res.stop_reason, model: res.model, ...usage })
        const usd = cost(usage, model.price)
        job.usd += usd
        spent += usd
        if (res.model !== opt.model) return { error: 'wrong_model' }
        if (res.stop_reason === 'refusal') { job.status = 'refusal'; return { error: 'refused' } }
        if (res.stop_reason === 'max_tokens') job.status = 'truncated'
        return { content: res.content, stop_reason: res.stop_reason }
      } catch (e) {
        job.error = `${e.constructor.name} ${e.status || ''}: ${e.message}`.slice(0, 300)
        // The SDK has already retried. Anything but a passing fault, such as a missing key, will fail for every question.
        const passing = [Anthropic.RateLimitError, Anthropic.InternalServerError, Anthropic.APIConnectionError].some(c => e instanceof c)
        if (!passing) fatal = job.error
        return { error: 'api_error' }
      } finally { booked -= most }
    })
    try {
      while (queue.length && !stopped && !fatal) {
        const { q, rep } = queue.shift()
        const text = q.kind === 'language' ? `${q.country}: ${await atlas.translate(q.lang, q.term)}?` : q.q
        now = { calls: [], usd: 0, status: 'ok' }
        const started = performance.now(), res = await atlas.ask(text, q.lang || 'en'), ms = Math.round(performance.now() - started)
        if (now.status === 'ok' && res.answer === null) now.status = 'error'
        const row = { id: q.id, rep, question: text, ...res, ms, ...now }
        appendFileSync(file, JSON.stringify(row) + '\n')
        console.log(`${total - queue.length}/${total} $${spent.toFixed(2)} ${row.status} ${q.id}`)
      }
    } finally { await atlas.close() }
  }
  await Promise.all(Array.from({ length: Math.max(1, +opt.parallel) }, worker))
  if (fatal) throw Error(fatal)
  if (stopped) console.log(`Stopped before the spending limit with ${jobs().length - readRows(file).filter(finished).length} answers left. Repeat with --run ${folder} and a higher limit to continue.`)
  return folder
}

function score(folder) {
  const about = read(folder + '/run.json')
  for (const [k, path] of [['questions_sha256', 'bench/questions.json'], ['reference_sha256', 'bench/reference.json']])
    if (about[k] !== digest(path)) throw Error(`${path} has changed since this run. Its answers cannot be scored against it.`)
  // A question asked again after an error keeps its last row; the cost of every attempt still counts.
  const all = readRows(folder + '/answers.jsonl')
  const rows = [...new Map(all.map(r => [r.id + '#' + r.rep, r])).values()]
  const s = summarise(rows, set, series, spec.publishers, spec.repeats.times)
  s.cost_usd.total = all.reduce((t, r) => t + r.usd, 0)
  const planned = jobs().length, complete = rows.filter(r => r.status === 'ok').length
  const out = { run: about, complete: complete === planned, answers: `${complete} of ${planned}`, ...s }
  writeFileSync(folder + '/summary.json', JSON.stringify(out, null, 1) + '\n')
  if (out.complete && about.api === 'https://api.anthropic.com') writeFileSync('bench/results/latest.json', JSON.stringify(out, null, 1) + '\n')
  const byId = new Map(set.questions.map(q => [q.id, q]))
  const review = rows.filter(r => r.status === 'ok').map(r => {
    const q = byId.get(r.id)
    return { r, q, v: scoreRow(r, q, series[q.key]?.[q.iso], spec.publishers[q.publisher]?.accept) }
  }).filter(x => !['correct', 'abstained'].includes(x.v.outcome) || x.v.ungrounded.length || (x.q.kind === 'numeric' && x.v.outcome === 'abstained'))
  writeFileSync(folder + '/review.md', '# Answers a person should read\n\nEvery answer not scored as a plain success.\n\n'
    + review.map(({ r, v }) => `## ${r.id} (${r.rep}): ${v.outcome}\n\n**Asked:** ${r.question}\n\n${r.answer}\n\nFigures no tool returned: ${v.ungrounded.join(', ') || 'none'}\n`).join('\n'))
  console.log(`${out.answers} answers, model ${about.model}, effort ${about.effort}`)
  for (const [name, x] of [['Numerical accuracy', s.numerical_accuracy], ['Right year stated', s.year_attribution], ['Publisher named', s.source_attribution],
    ['Hallucination rate', s.hallucination], ['Gaps recognised', s.abstention.unavailable], ['Declined needlessly', s.abstention.needless],
    ['Same as English', s.multilingual.same_as_english], ['Same answer every time', s.reliability]]) console.log(name.padEnd(24), pct(x))
  console.log('Latency p50, p95 (ms)'.padEnd(24), s.latency_ms.p50, s.latency_ms.p95)
  console.log('Cost'.padEnd(24), `$${s.cost_usd.total.toFixed(2)} in all`)
}

if (mode === 'data') await data()
else if (mode === 'plan') {
  const list = jobs()
  console.log(list.length, 'answers:', Object.fromEntries([...Map.groupBy(list, j => j.rep ? 'repeat' : j.q.kind)].map(([k, v]) => [k, v.length])))
} else if (mode === 'ask') score(await runGuide())
else if (mode === 'score' && opt.run) score(opt.run)
else throw Error('Use one of: data, plan, ask, score --run <folder>')
