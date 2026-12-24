// Isolated, free answer-generation pilot. No API client, secret, or remote model.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { openAtlas } from '../atlas.mjs'

const before = '2f975f65202a247580e20246b294b6ca59b066d0'
const after = 'dd12a2a83270543df9cd03cccfb05c4bce845fcb'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const git = (...args) => execFileSync('git', args, { maxBuffer: 32000000 })
const root = process.cwd()
const [weights, runtime, destination] = process.argv.slice(2)
const file = resolve(destination), modelPath = resolve(weights)
const modelHash = sha(readFileSync(modelPath))
assert.equal(modelHash, '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db')
const pkg = JSON.parse(readFileSync(resolve(runtime, 'package.json')))
assert.equal(pkg.name, 'node-llama-cpp')
assert.equal(pkg.version, '3.22.5')
const { getLlama, LlamaChatSession } = await import(pathToFileURL(resolve(runtime, 'dist/index.js')))
const systemPrompt = 'Answer in one short sentence using only the supplied national record. Give the value, unit, year and publisher when available. If the value is absent, say "No data available." If the publisher is absent, state "source unavailable". Never guess.'
const generation = { temperature: 0, seed: 42, maxTokens: 96 }
const context = { contextSize: 2048, threads: 4 }
const arms = { before, after }
const jsonAt = path => JSON.parse(git('show', before + ':' + path))
const spec = jsonAt('bench/spec.json')
const questions = jsonAt('bench/questions.json').questions
const selected = [
  ...spec.indicators.map(i => questions.find(q => q.kind === 'numeric' && q.key === i.key)),
  ...['missing', 'scope'].flatMap(kind => questions.filter(q => q.kind === kind).slice(0, 8))
]
assert.equal(new Set(selected.map(q => q.id)).size, 48)
assert.equal(git('diff', '--name-only', before, after, '--', 'data', 'i18n', 'hex-map.html', 'js', 'bench').toString().trim(), 'js/ask.js')
for (const path of ['bench/atlas.mjs', 'bench/score.mjs', 'bench/reference.json', 'bench/questions.json', 'bench/spec.json'])
  assert.equal(sha(readFileSync(path)), sha(git('show', before + ':' + path)), 'Use the pinned evaluation checkout for ' + path)
mkdirSync(file)
const save = (name, obj) => writeFileSync(resolve(file, name), JSON.stringify(obj, null, 2) + '\n')
save('setup.json', { arms, modelHash, runtime: pkg.version, generation, context, systemPrompt, ids: selected.map(q => q.id) })

// Open the two shipped pages separately. Extract the requested field only, without unrelated country facts.
const records = {}
for (const [label, commit] of Object.entries(arms)) {
  const dir = mkdtempSync(resolve(tmpdir(), 'atlas-pair-'))
  try {
    execFileSync('tar', ['-x', '-C', dir], { input: git('archive', commit, 'data', 'js', 'hex-map.html', 'i18n', 'flags') })
    process.chdir(dir)
    const atlas = await openAtlas(() => { throw Error('Unexpected model call') })
    try {
      const table = records[label] = {}
      for (const { iso } of jsonAtRoster()) {
        const { figures } = await atlas.tool('get_country', { country: iso, indicators: spec.indicators.map(i => i.key) })
        for (const [key, value] of Object.entries(figures)) table[iso + '/' + key] = value
      }
    } finally { await atlas.close() }
  } finally { process.chdir(root); rmSync(dir, { recursive: true, force: true }) }
  console.log(label, Object.keys(records[label]).length)
}
function jsonAtRoster() { return JSON.parse(readFileSync('data/meta.json')).countries }
assert.equal(Object.keys(records.before).length, 55 * spec.indicators.length)
assert.deepEqual(Object.keys(records.before).sort(), Object.keys(records.after).sort())
for (const [key, row] of Object.entries(records.before))
  for (const field of ['value','year','name','updated']) assert.equal(records.after[key][field], row[field], key + ' ' + field)
save('records.json', records)

const llama = await getLlama({ gpu: false, build: 'never' })
try {
  const model = await llama.loadModel({ modelPath })
  const ctx = await model.createContext(context)
  const session = new LlamaChatSession({ contextSequence: ctx.getSequence(), systemPrompt })
  for (const [index, q] of selected.entries()) {
    for (const arm of index % 2 ? ['after','before'] : ['before','after']) {
      const record = q.kind === 'scope' ? null : records[arm][q.iso + '/' + q.key]
      const prompt = q.q + '\nNational record: ' + JSON.stringify(record)
      session.resetChatHistory()
      const start = performance.now()
      const result = await session.promptWithMeta(prompt, generation)
      const answer = result.responseText
      assert.equal(typeof answer, 'string')
      const row = { id: q.id, arm, promptHash: sha(prompt), answer, stop: result.stopReason, ms: Math.round(performance.now() - start) }
      appendFileSync(resolve(file, 'answers.jsonl'), JSON.stringify(row) + '\n')
      console.log(arm, q.id, row.stop, row.ms)
    }
  }
} finally { await llama.dispose() }
