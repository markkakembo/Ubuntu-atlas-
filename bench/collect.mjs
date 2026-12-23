// Asks the questions and keeps the books. The page and the API client are passed in, so the tests
// can run this without a browser, a network or a key.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cost, delivered, statusOf } from './score.mjs'

/** Saved lines. A last line cut off by a crash is left out. */
export function readRows(file) {
  if (!existsSync(file)) return []
  const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean), rows = []
  lines.forEach((line, i) => {
    try { rows.push(JSON.parse(line)) } catch { if (i < lines.length - 1) throw Error(`${file} line ${i + 1} is damaged`) }
  })
  return rows
}

/** What a run has cost. A request whose outcome is unknown counts at the most it could have cost. */
export function spending(ledger) {
  const open = new Map()
  let recorded = 0
  for (const e of ledger) {
    if (e.event === 'sent') open.set(e.n, e.at_most)
    else if (e.usd !== null) { recorded += e.usd; open.delete(e.n) }
  }
  return { recorded, unconfirmed_at_most: [...open.values()].reduce((a, b) => a + b, 0), requests: new Set(ledger.map(e => e.n)).size }
}

const pause = ms => new Promise(done => setTimeout(done, ms))

/**
 * Returns why it ended: 'finished', 'spending_limit' or 'error: ...'.
 * @param queue responses to collect, from planOf(); those already finished in the folder are skipped
 * @param send request => API response
 * @param open call => page, as openAtlas() returns
 * @param kindOf error => 'retry' (failed, not billed), 'unknown' (may have been billed) or 'fatal'
 */
export async function collect({ folder, queue, model, price, maxTokens, limit, parallel = 1, open, send, kindOf, wait = pause, log = () => {} }) {
  mkdirSync(folder, { recursive: true })
  const answers = folder + '/answers.jsonl', requests = folder + '/requests.jsonl'
  const kept = readRows(answers), ledger = readRows(requests)
  // Take a half-written last line out before adding to a file.
  for (const [file, rows] of [[answers, kept], [requests, ledger]])
    if (existsSync(file) && !readFileSync(file, 'utf8').endsWith('\n')) writeFileSync(file, rows.map(r => JSON.stringify(r) + '\n').join(''))
  const finished = new Set(kept.filter(r => delivered(r.status)).map(r => r.id + '#' + r.rep))
  const todo = queue.filter(j => !finished.has(j.id + '#' + j.rep)), total = todo.length
  const before = spending(ledger)
  let spent = before.recorded + before.unconfirmed_at_most, booked = 0, last = Math.max(0, ...ledger.map(e => e.n)), stop = null
  const note = entry => appendFileSync(requests, JSON.stringify({ ...entry, at: new Date().toISOString() }) + '\n')

  async function request(job, body) {
    // A token is nearly always at least one character, so the length bounds the input.
    const most = (maxTokens * price.output + Math.max(20000, JSON.stringify(body).length) * price.cache_write) / 1e6
    for (let attempt = 0; ; attempt++) {
      // Booked before sending, so requests already under way cannot take the total past the limit.
      if (!stop && spent + booked + most > limit) stop = 'spending_limit'
      if (stop) { job.end = 'interrupted'; return { error: 'stopped' } }
      booked += most
      const n = ++last, started = performance.now()
      note({ n, event: 'sent', id: job.id, rep: job.rep, at_most: most })
      try {
        const res = await send(body), u = res.usage
        const usage = { input: u.input_tokens, output: u.output_tokens, cache_write: u.cache_creation_input_tokens || 0, cache_read: u.cache_read_input_tokens || 0 }
        const usd = cost(usage, price)
        const call = { n, request_id: res._request_id ?? null, model: res.model, stop: res.stop_reason, ms: Math.round(performance.now() - started), ...usage, usd }
        note({ ...call, event: 'done' })
        job.calls.push(call)
        job.usd += usd
        spent += usd
        if (res.model !== model) {
          job.end = 'api_error'
          job.error = `${res.model} answered instead of ${model}`
          stop = 'error: ' + job.error
          return { error: 'wrong_model' }
        }
        if (res.stop_reason === 'refusal') { job.end = 'refused'; return { error: 'refused' } }
        if (res.stop_reason === 'max_tokens') job.end = 'truncated'
        return { content: res.content, stop_reason: res.stop_reason }
      } catch (e) {
        const kind = kindOf(e)
        job.error = `${e.constructor.name} ${e.status || ''}: ${e.message}`.slice(0, 300)
        note({ n, event: 'failed', usd: kind === 'unknown' ? null : 0, error: job.error })
        if (kind === 'unknown') spent += most
        if (kind !== 'fatal' && attempt < 4) { job.retries++; await wait(2000 * 2 ** attempt); continue }
        job.end = 'api_error'
        // A missing key or a bad request will fail for every question, so stop at once.
        if (kind === 'fatal') stop = 'error: ' + job.error
        return { error: 'api_error' }
      } finally { booked -= most }
    }
  }

  async function worker() {
    let job
    const page = await open(body => request(job, body))
    try {
      while (todo.length && !stop) {
        const { id, rep, q } = todo.shift()
        const question = q.kind === 'language' ? `${q.country}: ${await page.translate(q.lang, q.term)}?` : q.q
        job = { id, rep, calls: [], usd: 0, retries: 0, end: null, error: undefined }
        const started = performance.now(), { answer, tools } = await page.ask(question, q.lang || 'en')
        const { end, calls, usd, retries, error } = job, status = statusOf(end, answer)
        appendFileSync(answers, JSON.stringify({ id, rep, status, question, answer, tools, ms: Math.round(performance.now() - started), usd, retries, calls, error }) + '\n')
        log(`${total - todo.length}/${total} $${spent.toFixed(2)} ${status} ${id}`)
      }
    } finally { await page.close() }
  }
  const ends = await Promise.allSettled(Array.from({ length: parallel }, worker)), broken = ends.find(e => e.status === 'rejected')
  return broken ? 'error: ' + String(broken.reason?.message).slice(0, 300) : stop || 'finished'
}
