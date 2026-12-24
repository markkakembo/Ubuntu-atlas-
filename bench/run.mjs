// node bench/run.mjs data                       compare the guide's tools with the publishers; no model, no key
// node bench/run.mjs plan                       show how many responses a run collects
// node bench/run.mjs freeze                     record the setup that a real run must match
// node bench/run.mjs ask --max-usd 5 --pilot    ask 12 questions, then estimate the cost of the rest (needs ANTHROPIC_API_KEY)
// node bench/run.mjs ask --max-usd 5            ask everything, or continue with --run <folder>
// node bench/run.mjs score --run <folder>       score saved answers again
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { openAtlas, requestOf } from './atlas.mjs'
import { collect, readRows, spending } from './collect.mjs'
import { LABELS, banner, estimate, rate, report, review } from './report.mjs'
import { delivered, knownFor, matches, planOf, questionsOf, scoreAll, setOf, summarise } from './score.mjs'

const read = path => JSON.parse(readFileSync(path, 'utf8')), save = (path, value) => writeFileSync(path, JSON.stringify(value, null, 1) + '\n')
const hash = text => createHash('sha256').update(text).digest('hex'), digest = path => hash(readFileSync(path))
const { values: opt, positionals: [mode] } = parseArgs({ allowPositionals: true, options: {
  model: { type: 'string', default: 'claude-opus-5-6' }, effort: { type: 'string' }, 'max-usd': { type: 'string' }, pilot: { type: 'boolean' },
  run: { type: 'string' }, kind: { type: 'string' }, limit: { type: 'string' }, parallel: { type: 'string', default: '1' } } })

const spec = read('bench/spec.json'), added = ['elections', 'minerals'].map(name => read(`bench/${name}.json`)), { series: indicators, sources } = read('bench/reference.json')
const set = questionsOf(read('bench/questions.json'), added, spec), series = Object.assign({}, indicators, ...added.map(a => a.series))
const plan = planOf(set, spec.repeats.times), PILOT = { numeric: 3, missing: 1, scope: 1, election: 1, mineral: 1, no_election: 1, not_in_tools: 1, language: 2, repeat: 1 }
const MAX_TOKENS = 16000, REAL = 'https://api.anthropic.com', FREEZE = 'bench/freeze.json'
const NOBODY = async () => ({ error: 'not_granted' })
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim()
const filesHash = (...paths) => hash(git('ls-files', ...paths).split('\n').map(f => f + ' ' + digest(f)).join('\n'))

const about = () => ({ date: new Date().toISOString(), commit: git('rev-parse', 'HEAD'), questions_sha256: digest('bench/questions.json'), reference_sha256: digest('bench/reference.json'), reference_retrieved: sources[0].retrieved })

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
    ...about(), agrees: { hits: good.length, n: shown.length, rate: good.length / shown.length }, verdicts: Object.fromEntries([...Map.groupBy(rows, r => r.verdict)].map(([k, v]) => [k, v.length])),
    exceptions: rows.filter(r => !['agrees', 'blank'].includes(r.verdict)) }
  mkdirSync('bench/results', { recursive: true })
  writeFileSync('bench/results/data-check.json', JSON.stringify(out, null, 1) + '\n')
  console.log(`${keys.length} indicators, ${countries.length} countries. Figures that agree with the publisher: ${good.length} of ${shown.length} (${(100 * out.agrees.rate).toFixed(1)}%)`)
  console.log(out.verdicts)
  for (const r of out.exceptions) console.log(`${r.country}, ${r.key}: atlas ${r.atlas} (${r.atlas_year}), publisher ${r.publisher}, latest year ${r.latest_year}: ${r.verdict}`)
}

/** Everything that could change an answer. A run keeps to one setup from start to end. */
async function setup() {
  const model = read('bench/models.json')[opt.model]
  if (!model) throw Error('Add ' + opt.model + ' and its prices to bench/models.json first')
  const atlas = await openAtlas(NOBODY)
  let given
  try { given = await atlas.setup(['en', ...spec.multilingual.languages]) } finally { await atlas.close() }
  return { given, price: model.price, frozen: {
    model: opt.model, effort: opt.effort || model.effort, max_tokens: MAX_TOKENS, sdk: read('node_modules/@anthropic-ai/sdk/package.json').version,
    questions_sha256: digest('bench/questions.json'), reference_sha256: digest('bench/reference.json'), elections_sha256: digest('bench/elections.json'), minerals_sha256: digest('bench/minerals.json'), spec_sha256: digest('bench/spec.json'),
    prompt_sha256: hash(JSON.stringify(given.rules)), tools_sha256: hash(JSON.stringify(given.tools)), tool_code_sha256: hash(JSON.stringify(given.code)),
    data_sha256: filesHash('data', 'i18n'), runner_sha256: filesHash('bench/atlas.mjs', 'bench/collect.mjs') } }
}
const differences = (a, b) => Object.keys(a).filter(k => a[k] !== b[k])

async function ask() {
  const limit = Number(opt['max-usd']), parallel = Math.max(1, +opt.parallel)
  if (!(limit > 0)) throw Error('Set a spending limit, for example --max-usd 5')
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  // collect() retries and books each attempt, so the client must not retry by itself.
  const client = new Anthropic({ maxRetries: 0 }), real = client.baseURL === REAL
  const { given, price, frozen } = await setup()
  if (real && git('status', '--porcelain', '--untracked-files=no', '--', '.', ':!bench/results')) throw Error('Commit your changes first, so that the run points to one code revision')
  if (real) {
    const off = differences(read(FREEZE), frozen).filter(k => !(k === 'model' || k === 'effort') || opt.model === read(FREEZE).model && k === 'effort')
    if (off.length) throw Error(`The setup differs from ${FREEZE}: ${off.join(', ')}. If the change is meant, run "node bench/run.mjs freeze" and record why in DECISIONS.md.`)
  }
  const folder = opt.run || `bench/results/${real ? '' : 'simulated-'}${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}-${opt.model}`, file = folder + '/run.json'
  // The page's own code is held for one run, but not in the freeze: a change there need not touch what the guide is told.
  const same = { ...frozen, page_sha256: filesHash('hex-map.html', 'js'), api: client.baseURL }
  mkdirSync(folder, { recursive: true })
  let run = { ...same, price_per_million: price, reference_retrieved: sources[0].retrieved, sessions: [] }
  if (existsSync(file)) {
    run = read(file)
    const off = differences(same, run)
    if (off.length) throw Error(`${folder} was started with a different ${off.join(', ')}. Start a new run.`)
  } else save(folder + '/prompt.json', given)
  const session = { started: new Date().toISOString(), commit: git('rev-parse', 'HEAD'), node: process.version, max_usd: limit, parallel, ended: 'broke off' }
  run.sessions.push(session)
  save(file, run)

  let queue = plan
  if (opt.pilot) queue = Object.entries(PILOT).flatMap(([k, n]) => plan.filter(j => setOf(j) === k && j.q.lang !== 'en').slice(0, n))
  if (opt.kind) queue = queue.filter(j => j.q.kind === opt.kind)
  if (opt.limit) queue = queue.slice(0, +opt.limit)
  session.ended = await collect({ folder, queue, model: opt.model, price, maxTokens: MAX_TOKENS, limit, parallel, open: openAtlas, log: console.log,
    send: body => client.messages.create(requestOf(frozen, body)),
    kindOf: e => e instanceof Anthropic.APIConnectionError ? 'unknown' : e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError ? 'retry' : 'fatal' })
  save(file, run)
  const all = score(folder)
  const left = estimate(all)
  if (left?.answers_left) console.log(`${left.answers_left} responses left: about $${left.expected_usd.toFixed(2)}, at most $${left.at_most_usd.toFixed(2)} if each costs as much as the dearest of the ${left.based_on} so far. Continue with --run ${folder}`)
  if (session.ended.startsWith('error')) throw Error(session.ended)
}

function score(folder) {
  const run = read(folder + '/run.json')
  for (const [k, path] of [['questions_sha256', 'bench/questions.json'], ['reference_sha256', 'bench/reference.json'], ['elections_sha256', 'bench/elections.json'], ['minerals_sha256', 'bench/minerals.json'], ['spec_sha256', 'bench/spec.json']])
    if (run[k] !== digest(path)) throw Error(`${path} has changed since this run. Its answers cannot be scored against it.`)
  const rows = readRows(folder + '/answers.jsonl'), spent = spending(readRows(folder + '/requests.jsonl'))
  const inAnswers = rows.reduce((t, r) => t + r.usd, 0)
  if (inAnswers > spent.recorded + 1e-6) throw Error(`The answers cost $${inAnswers.toFixed(4)}, but the request record holds $${spent.recorded.toFixed(4)}`)
  const all = scoreAll(plan, rows, series, spec).map(r => ({ ...r, known: knownFor(r.q, series, spec) }))
  const s = { simulated: run.api !== REAL, complete: all.every(r => delivered(r.status)), stopped: run.sessions.at(-1).ended, run, scorer_sha256: digest('bench/score.mjs'),
    ...summarise(all, set.repeats, spec.repeats.times), cost_usd: spent }
  save(folder + '/summary.json', s)
  writeFileSync(folder + '/report.md', report(s, all))
  writeFileSync(folder + '/review.md', review(s, all, spec))
  if (s.complete && !s.simulated) save('bench/results/latest.json', s)
  console.log(banner(s))
  console.log(Object.entries(s.accounting.by_status).map(([k, n]) => `${k} ${n}`).join(', '), '=', s.accounting.planned)
  for (const [name, get] of LABELS) console.log(name.padEnd(42), rate(get(s)))
  console.log(`Cost: $${spent.recorded.toFixed(2)} recorded, up to $${spent.unconfirmed_at_most.toFixed(2)} unconfirmed`)
  return all
}

if (mode === 'data') await data()
else if (mode === 'plan') console.log(plan.length, 'responses:', Object.fromEntries([...Map.groupBy(plan, setOf)].map(([k, v]) => [k, v.length])))
else if (mode === 'freeze') save(FREEZE, (await setup()).frozen)
else if (mode === 'ask') await ask()
else if (mode === 'score' && opt.run) score(opt.run)
else throw Error('Use one of: data, plan, freeze, ask, score --run <folder>')
