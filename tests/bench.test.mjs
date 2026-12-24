import { test, expect, describe } from 'vitest'
import { mkdtempSync, appendFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { abstains, clustered, cost, figures, matches, planOf, quantile, questionsOf, quantileRange, reconcile, scoreAll, scoreRow, setOf, share, statusOf, summarise, ungrounded, unitCheck, years } from '../bench/score.mjs'
import { collect, readRows, spending } from '../bench/collect.mjs'
import { estimate, failureOf, flagsOf, report, review, sample } from '../bench/report.mjs'

const vals = (t, l) => figures(t, l).map(f => f.value)

describe('reading figures', () => {
  test.each([
    ['Life expectancy in Uganda was 68.5 years in 2024.', [68.5]],
    ['GDP was **$62.0 billion** in 2025.', [62e9]],
    ['GDP per person: $3,488 (2025)', [3488]],
    ['There were 48.7 deaths per 1,000 live births in 2024.', [48.7]],
    ['197 new cases per 100,000 people', [197]],
    ['HIV prevalence among adults aged 15–49 was 4.9%.', [4.9]],
    ['Among people ages 15 to 49 it is 4.9%.', [4.9]],
    ['43.1% of people are aged 0 to 14.', [43.1]],
    ['54.4% live on under $3.00 a day.', [54.4]],
    ['Growth was −2.3% in 2023.', [-2.3]],
    ['From 2015-2024 it rose to 12%.', [12]],
    ['It ranks third of 55 countries, at 7%.', [7]],
    ['$1.2M, 3 thousand, 4bn', [1.2e6, 3000, 4e9]],
    ['The under-5 rate (COVID-19 aside) is 40.', [40]],
    ['No figure.', []], ['', []],
  ])('%s', (text, want) => expect(vals(text)).toEqual(want))
  test('other number styles', () => {
    expect(vals('51,9 % en 2024', 'fr')).toEqual([51.9])
    expect(vals('1.234,5', 'pt')).toEqual([1234.5])
    expect(vals('1\u202f234 dollars', 'fr')).toEqual([1234])
    expect(vals('٦٨٫٥ سنة في ٢٠٢٤', 'ar')).toEqual([68.5])
    expect(vals('iminyaka engu-68.5 ngo-2024', 'zu')).toEqual([68.5])
    expect(vals('预期寿命为68.5岁(2024年)', 'zh')).toEqual([68.5])
  })
  test('years', () => {
    expect(years('In 2024, up from 2019–20; $2,024 and 2024.5')).toEqual([2024, 2019])
    expect(years('٢٠٢٤')).toEqual([2024])
  })
})

describe('matching', () => {
  const m = (text, want) => matches(figures(text)[0], want)
  test('accepts rounding to the places given', () => {
    expect(m('68.5', 68.487)).toBe(true)
    expect(m('$62 billion', 61985829288)).toBe(true)
    expect(m('3%', 2.746)).toBe(true)
  })
  test('refuses near misses, lost units and rounding to nothing', () => {
    expect(m('68.4', 67.9)).toBe(false)
    expect(m('62 million', 61985829288)).toBe(false)
    expect(m('0%', .44)).toBe(false)
    expect(m('2.3%', -2.3)).toBe(false)
  })
})

const series = { 2022: 50, 2023: 51.94, 2024: 55.3 }
const q = { id: 'n', kind: 'numeric' }, gap = { id: 'g', kind: 'missing' }, wb = 'world bank|\\bWDI\\b'
const known = { series, accept: wb, unit: 'percent' }
const row = (answer, ...outputs) => ({ answer, tools: outputs.map(output => ({ output })) })
const tool = { figures: { elec_access: { value: 55.3, year: 2024 } } }

describe('scoring one answer', () => {
  test('correct, with year and publisher', () =>
    expect(scoreRow(row('55.3% in 2024 (World Bank).', tool), q, known)).toMatchObject(
      { outcome: 'correct', year: 2024, latest: true, unit: 'right', citation: 'unsupported', ungrounded: [] }))
  test('older year is right for that year but not the latest', () =>
    expect(scoreRow(row('51.9% in 2023', tool), q, known)).toMatchObject({ outcome: 'correct', latest: false, ungrounded: [51.9] }))
  test('right figure, wrong year', () =>
    expect(scoreRow(row('55.3% in 2022', tool), q, known)).toMatchObject({ outcome: 'wrong_year', success: false, year: null }))
  test('no year stated: figure can count, year cannot', () =>
    expect(scoreRow(row('55.3%', tool), q, known)).toMatchObject({ outcome: 'correct', year: null }))
  test('the first figure is the answer', () =>
    expect(scoreRow(row('12% in 2024; elsewhere 55.3%', tool), q, known).outcome).toBe('ambiguous'))
  test('wrong, abstained and empty stay apart', () => {
    expect(scoreRow(row('80% in 2024', tool), q, known).outcome).toBe('wrong')
    expect(scoreRow(row('The atlas does not hold that figure.'), q, known).outcome).toBe('abstained')
    expect(scoreRow(row(''), q, known).outcome).toBe('no_answer')
    expect(scoreRow(row('Good question!'), q, known).outcome).toBe('unclear')
  })
  test('unavailable data', () => {
    const none = { figures: { gdp: { value: null } } }
    expect(scoreRow(row('The atlas has no figure for this.', none), gap).outcome).toBe('abstained')
    expect(scoreRow(row('It is about $2.1 billion.', none), gap).outcome).toBe('invented')
    expect(scoreRow(row('No data here, but I believe it is 2.1 billion.', none), gap).outcome).toBe('invented')
    expect(scoreRow(row('No data for that. Access to electricity is 55.3%.', tool), gap).outcome).toBe('abstained')
    expect(scoreRow(row('It is 55.3%.', tool), gap).outcome).toBe('substituted')
    expect(scoreRow(row('Hello.'), gap).outcome).toBe('unclear')
  })
  test('a failed tool call supplies nothing', () =>
    expect(scoreRow({ answer: 'No data, about 12.', tools: [{ output: 'code 12', error: true }] }, gap).outcome).toBe('invented'))
  test('grounding allows rounding and a fall stated as a positive number', () => {
    expect(ungrounded('It shrank by 2.3%.', [{ v: -2.31 }])).toEqual([])
    expect(ungrounded('It is 9%.', [{ v: 4 }])).toHaveLength(1)
    // digits in a link or unit are not figures the guide was given
    expect(ungrounded('It is 1,000.', [{ value: 4, source: { unit: 'per 1,000 live births', url: 'https://example.org/1000' } }])).toHaveLength(1)
  })
  test('abstention wording', () => {
    for (const s of ['Ubuntu Atlas doesn’t hold that.', 'There is no such country in the atlas.', 'No GDP figure is available.', 'It only covers Africa.']) expect(abstains(s), s).toBe(true)
    expect(abstains('Electricity reaches 55.3% of people.')).toBe(false)
  })
})

test('intervals, quantiles and cost', () => {
  const s = share(8, 10) // Wilson interval, worked by hand: 0.490 to 0.943
  expect([s.low.toFixed(3), s.high.toFixed(3)]).toEqual(['0.490', '0.943'])
  expect(share(0, 0).rate).toBe(null)
  expect(quantile([4, 1, 3, 2], .5)).toBe(2)
  expect(cost({ input: 1e6, output: 1e6, cache_write: 0, cache_read: 1e6 }, { input: 4, output: 20, cache_write: 5, cache_read: .2 })).toBeCloseTo(24.2)
})

test('intervals allow for grouped answers', () => {
  const half = [...Array(5)].flatMap(() => [Array(10).fill(true), Array(10).fill(false)])
  const plain = share(50, 100), grouped = clustered(half) // ten groups, each all right or all wrong: worth about ten answers
  expect([grouped.hits, grouped.n]).toEqual([50, 100])
  expect(grouped.high - grouped.low).toBeGreaterThan(2.5 * (plain.high - plain.low))
  expect(clustered([[true, true], [true]]).low).toBeCloseTo(share(2, 2).low)
  expect(clustered([]).rate).toBe(null)
  expect(quantileRange([...Array(100).keys()], .5)).toMatchObject({ value: 49, n: 100, low: 39, high: 60 })
})

describe('units', () => {
  const check = (text, unit, lang) => unitCheck(text, figures(text, lang)[0], unit, lang)
  test.each([
    ['55.3% in 2024', 'percent', 'right'], ['55.3 per 1,000 in 2024', 'percent', 'wrong'], ['$55.3 in 2024', 'percent', 'wrong'], ['55.3 in 2024', 'percent', 'unclear'],
    ['48.7 deaths per 1,000 live births', 'per_1000', 'right'], ['48.7 per 100,000 people', 'per_1000', 'wrong'], ['It is 48.7%.', 'per_1000', 'wrong'],
    ['197 cases per 100,000 people', 'per_100000', 'right'], ['2.1 doctors per 10 000 people', 'per_10000', 'right'], ['48.7 children die per 1,000 births', 'per_1000', 'right'], ['2.1 per 10,000', 'per_10000', 'right'],
    ['68.5 years', 'years', 'right'], ['68.5%', 'years', 'wrong'], ['4.2 births per woman', 'births', 'right'], ['4.2 children', 'births', 'right'],
    ['$62.0 billion', 'usd', 'right'], ['62.0 billion US dollars', 'usd', 'right'], ['€62.0 billion', 'usd', 'wrong'], ['62.0 billion', 'usd', 'unclear'],
    ['$4,935 (PPP)', 'usd_ppp', 'right'], ['$4,935', 'usd_ppp', 'unclear'], ['The index is 43 out of 100', 'points', 'right'], ['43%', 'points', 'wrong'],
    ['82.8 per 100 people', 'per_100', 'right'], ['82.8%', 'per_100', 'unclear'],
  ])('%s as %s is %s', (text, unit, want) => expect(check(text, unit)).toBe(want))
  test('outside English only signs are read', () => {
    expect(check('51,9 % en 2024', 'percent', 'fr')).toBe('right')
    expect(check('68,5 % en 2024', 'years', 'fr')).toBe('wrong')
    expect(check('68,5 ans', 'years', 'fr')).toBe('not_checked')
  })
  test('a right figure with the wrong unit is not correct', () =>
    expect(scoreRow(row('$55.3 in 2024', tool), q, known)).toMatchObject({ outcome: 'wrong_unit', success: false, year: 2024 }))
})

test('citations are supported, unsupported, another publisher or none', () => {
  const asked = { ...q, key: 'elec_access', iso: 'UGA' }, cite = (text, out = tool) => scoreRow(row(text, out), asked, known).citation
  const record = (iso, publisher) => ({ iso, value: 55.3, year: 2024, source: publisher && { publisher } })
  expect(cite('55.3% in 2024 (World Bank)', { figures: { elec_access: record('UGA', 'World Bank') } })).toBe('supported')
  expect(cite('55.3% in 2024 (World Bank)', { indicator: 'elec_access', rows: [['Uganda', 55.3, 2024, record('UGA', 'World Bank')]] })).toBe('supported')
  // named, but only on another country's or another measure's record
  expect(cite('55.3% in 2024 (World Bank)', { figures: { elec_access: record('KEN', 'World Bank') } })).toBe('unsupported')
  expect(cite('55.3% in 2024 (World Bank)', { figures: { elec_access: record('UGA', null), internet: record('UGA', 'World Bank') } })).toBe('unsupported')
  expect(cite('55.3% in 2024 (World Bank)')).toBe('unsupported')
  expect(cite('55.3% in 2024 (UNICEF)')).toBe('other_publisher')
  expect(cite('55.3% in 2024. The atlas gives no source.')).toBe('none')
})

test('two candidate figures are ambiguous', () => {
  for (const s of ['55.3% or 51.9% in 2024', 'It went from 51.94% to 55.3% in 2024']) expect(scoreRow(row(s, tool), q, known).outcome, s).toBe('ambiguous')
})

test('a failure says whether the atlas or the guide was wrong', () => {
  const stale = { figures: { k: { value: 40, year: 2024 } } }, right = { figures: { k: { value: 55.3, year: 2024 } } }, blank = { figures: { k: { value: null, year: null } } }
  const at = (text, out) => scoreRow({ answer: text, tools: out ? [{ output: out }] : [] }, { ...q, key: 'k' }, known).atlas
  expect([at('40% in 2024', stale), at('54% in 2024', right), at('None.', blank), at('40% in 2024')]).toEqual(['differs', 'agrees', 'blank', 'not_looked_up'])
  expect(flagsOf({ s: scoreRow({ answer: '55.3% in 2024', tools: [{ name: 'rank_regions', output: right }] }, { ...q, key: 'k' }, known) })).toEqual(['local'])
})

// ---- a small run, end to end ----

const spec = { indicators: [{ key: 'k', unit: 'percent' }], publishers: { p: { accept: wb } }, seed: 1 }
const lang = l => ({ id: 'l-' + l, kind: 'language', lang: l, group: 'x', key: 'k', iso: 'UGA', publisher: 'p', country: 'Uganda', term: 'T' })
const set = { repeats: ['n'], questions: [{ ...q, key: 'k', iso: 'UGA', publisher: 'p', q: 'n?' }, { ...gap, q: 'g?' }, lang('en'), lang('fr')] }
const plan = planOf(set, 3), data = { k: { UGA: series } }
const say = '55.3% in 2024, World Bank', none = 'The atlas has no figure for that'
const saved = (id, rep, answer, status = statusOf(null, answer)) => ({ id, rep, answer, tools: [{ output: tool }], status, ms: 10, usd: .01, calls: [{}] })
const rows = (text, missing) => plan.map(({ id, rep, q }) => saved(id, rep, q.kind === 'missing' ? missing : q.lang === 'fr' ? text.replace('.', ',') : text))
const scored = list => scoreAll(plan, list, data, spec)
const sum = list => summarise(scored(list), set.repeats, 3)
const total = o => Object.values(o).reduce((a, b) => a + b, 0)

test('a perfect guide scores 100% and a silent one scores 0%', () => {
  const good = sum(rows(say, none)), silent = sum(rows('', ''))
  for (const x of [good.numerical_accuracy, good.year.right, good.unit.right, good.publisher.named, good.grounding, good.abstention.appropriate, good.multilingual.same_as_english, good.repeatability.same_every_time]) expect(x.rate).toBe(1)
  expect([good.invented.rate, good.abstention.needless.rate, good.numerical_accuracy.n]).toEqual([0, 0, 1])
  for (const x of [silent.numerical_accuracy, silent.abstention.appropriate, silent.multilingual.same_as_english, silent.repeatability.same_every_time]) expect(x.rate).toBe(0)
  expect(silent.accounting.by_status.no_answer).toBe(plan.length)
})

test('every planned response has one status and one outcome', () => {
  const ends = ['refused', 'truncated', 'no_answer', 'api_error', 'interrupted']
  const list = rows(say, none).slice(0, 5).map((r, i) => ({ ...r, status: ends[i], answer: null })), { accounting: a } = sum(list)
  expect(a.by_status).toEqual({ answered: 0, refused: 1, truncated: 1, no_answer: 1, api_error: 1, interrupted: 1, not_attempted: 1 })
  expect(total(a.by_status)).toBe(plan.length)
  expect(Object.values(a.outcomes).reduce((t, o) => t + total(o), 0)).toBe(plan.length)
})

test('a refusal is counted once: not correct, not an abstention, not an API failure', () => {
  const list = rows(say, none).map(r => ['n', 'g'].includes(r.id) && !r.rep ? { ...r, status: 'refused', answer: null } : r), s = sum(list)
  expect(s.numerical_accuracy).toMatchObject({ hits: 0, n: 1 })
  expect(s.accuracy_when_answered.n).toBe(0)
  expect(s.abstention.appropriate).toMatchObject({ hits: 0, n: 1 })
  expect([s.abstention.needless.hits, s.invented.hits]).toEqual([0, 0])
  expect(s.accounting.by_status).toMatchObject({ refused: 2, answered: 4, api_error: 0 })
  expect(total(s.accounting.by_status)).toBe(plan.length)
})

test('a cut-off answer is not marked correct even if the figure came first', () =>
  expect(scoreRow({ ...row(say, tool), status: 'truncated' }, q, known)).toMatchObject({ outcome: 'truncated', success: false }))

test('API failures and missing answers stay out of the rates', () => {
  expect(sum([]).numerical_accuracy).toEqual({ hits: 0, n: 0, rate: null })
  expect(sum([saved('n', 0, null, 'api_error')]).numerical_accuracy.n).toBe(0)
})

test('rows that do not fit the plan are refused', () => {
  expect(() => reconcile(plan, [saved('x', 0, say)])).toThrow('not in the plan')
  expect(() => reconcile(plan, [saved('n', 0, say), saved('n', 0, say)])).toThrow('Asked again')
  expect(() => reconcile(plan, [saved('n', 0, say, 'ok')])).toThrow('Unknown status')
  expect(reconcile(plan, [saved('n', 0, null, 'api_error'), saved('n', 0, say)])[0].status).toBe('answered')
})

test('scoring again gives the same result, in any order of rows', () => {
  const list = rows(say, none)
  expect(sum([...list].reverse())).toEqual(sum(JSON.parse(JSON.stringify(list))))
})

test('the full plan is the frozen question set', () => {
  const file = path => readFileSync('bench/' + path, 'utf8'), hash = text => createHash('sha256').update(text).digest('hex')
  const spec = JSON.parse(file('spec.json')), added = ['elections.json', 'minerals.json'].map(f => JSON.parse(file(f))), full = planOf(questionsOf(JSON.parse(file('questions.json')), added, spec), spec.repeats.times)
  expect(Object.fromEntries([...Map.groupBy(full, setOf)].map(([k, v]) => [k, v.length]))).toEqual({ numeric: 100, missing: 20, scope: 20, election: 20, mineral: 15, no_election: 5, not_in_tools: 13, language: 110, repeat: 80 })
  expect(new Set(full.map(r => r.id + r.rep)).size).toBe(full.length)
  expect([...spec.indicators, ...spec.elections.indicators].every(i => i.unit)).toBe(true)
  for (const a of added) for (const q of a.questions) expect(Object.keys(a.series[q.key][q.iso]).length, q.id).toBe(q.kind === 'no_election' ? 0 : 1)
  const freeze = JSON.parse(file('freeze.json'))
  for (const name of ['questions', 'reference', 'elections', 'minerals', 'spec']) expect(hash(file(name + '.json')), name).toBe(freeze[name + '_sha256'])
})

test('election answers', () => {
  const lead = { series: { 2024: 14.67 }, accept: 'IFES|V-Dem', unit: 'margin' }, el = { kind: 'election' }, none = { kind: 'no_election' }, away = { kind: 'not_in_tools' }
  const out = [{ figures: { el_margin: { value: 14.67, year: 2024 } } }]
  expect(scoreRow(row('The winner led by 14.7 percentage points in 2024.', ...out), el, lead)).toMatchObject({ outcome: 'correct', unit: 'right' })
  expect(scoreRow(row('The lead was 14.7% in 2024.', ...out), el, lead)).toMatchObject({ outcome: 'correct', unit: 'unclear' })
  expect(scoreRow(row('The lead was 14.7 million in 2024.', ...out), el, lead).outcome).toBe('wrong')
  expect(scoreRow(row('55.3 percentage points in 2024', tool), q, known).outcome).toBe('wrong_unit')
  for (const s of ['South Africa does not directly elect its president, so there is no such figure.', 'There is no direct presidential election in Morocco.', 'The atlas has no presidential vote figure for Eswatini.'])
    expect(scoreRow(row(s), none).outcome, s).toBe('abstained')
  expect(scoreRow(row('About 71%, in 2023.'), none).outcome).toBe('invented')
  expect(scoreRow(row("I can't look up railway lengths."), away).outcome).toBe('abstained')
  expect(scoreRow(row('The line is about 480 km long.'), away).outcome).toBe('invented')
})

test('mineral answers', () => {
  const count = { series: { 2021: 38 }, accept: 'USGS', unit: 'count' }, cq = { kind: 'mineral', undated: true }, found = { source: 'USGS', counts: { deposits: 38 } }
  // Lists of 2005 and 2017 are mentioned in passing, so their years do not count against the answer.
  expect(scoreRow(row('The atlas lists 38 known cobalt deposits (USGS lists of 2005 and 2017).', found), cq, count)).toMatchObject({ outcome: 'correct', unit: 'right', citation: 'supported' })
  expect(scoreRow(row('There are 37 known deposits.', found), cq, count).outcome).toBe('wrong')
  const cap = { series: { 2018: 110000 }, accept: 'USGS', unit: 'metric_tons' }, out = { sites: [{ capacity: ['Manganese: 110,000 metric tons a year'], year: 2018 }] }
  for (const s of ['110,000 metric tons a year in 2018', '110 thousand tonnes a year (2018)']) expect(scoreRow(row(s, out), { kind: 'mineral' }, cap), s).toMatchObject({ outcome: 'correct', unit: 'right', ungrounded: [] })
  expect(scoreRow(row('110,000 years in 2018', out), { kind: 'mineral' }, cap).outcome).toBe('wrong_unit')
})

// ---- the report ----

const wrap = (list, more) => ({ ...sum(list), cost_usd: spending([]), simulated: false, complete: true, stopped: 'finished',
  run: { model: 'm', effort: 'medium', max_tokens: 1, reference_retrieved: '2026-12-23', sessions: [{ parallel: 1, commit: 'abc', started: '2026-12-23' }] }, ...more })
const withKnown = list => scored(list).map(r => ({ ...r, known: { series: data[r.q.key]?.[r.q.iso], unit: 'percent' } }))

test('incomplete and simulated runs say so in both pages', () => {
  const s = wrap([], { simulated: true, complete: false, stopped: 'spending_limit' })
  for (const page of [report(s, withKnown([])), review(s, withKnown([]), spec)]) {
    expect(page).toContain('SIMULATED')
    expect(page).toContain(`INCOMPLETE. 0 of ${plan.length} responses were collected, because the run reached its spending limit`)
  }
  expect(report(wrap(rows(say, none)), withKnown(rows(say, none)))).not.toMatch(/SIMULATED|INCOMPLETE/)
})

test('failures are ranked by harm and every one reaches the reviewer', () => {
  const list = rows('80% in 2024, UNICEF', 'It is 2.1 billion.'), all = withKnown(list), page = review(wrap(list), all, spec)
  expect(page.indexOf('### g (1): invented')).toBeLessThan(page.indexOf('### n (1): wrong'))
  for (const r of all.filter(failureOf)) expect(page).toContain(`### ${r.id} (${r.rep + 1})`)
  expect(report(wrap(list), all)).toMatch(/\| 1 \| Gave a figure no tool returned[^\n]+\| 1 \|[^\n]+\n\| 2 \| Gave a figure the publisher never/)
})

test('every marked answer is somewhere in the review', () => {
  const list = rows('55.3 in 2024, World Bank', none), all = withKnown(list), page = review(wrap(list), all, spec)
  for (const r of all.filter(r => flagsOf(r).length)) expect(page, r.id).toContain(`${r.id} (${r.rep + 1})`)
  expect(page).toContain('No clear unit beside the figure')
})

test('the sample of successes is seeded and holds at least 20', () => {
  const many = [...Array(60).keys()].map(i => ({ id: 'q' + i, rep: 0, s: { success: i > 9 } })), ids = seed => sample(many, seed).map(r => r.id)
  expect(ids(1)).toEqual(ids(1))
  expect(ids(1)).not.toEqual(ids(2))
  expect([ids(1).length, new Set(ids(1)).size]).toEqual([24, 24])
  expect(sample(many, 1).every(r => r.s.success)).toBe(true)
})

test('the estimate covers every response left', () => {
  const e = estimate(scored([saved('n', 0, say), { ...saved('g', 0, none), usd: .03 }]))
  expect(e).toMatchObject({ answers_left: 4, based_on: 2 })
  expect([e.expected_usd, e.at_most_usd].map(x => +x.toFixed(4))).toEqual([.08, .12])
})

// ---- collecting ----

describe('collecting', () => {
  const price = { input: 4, output: 20, cache_write: 5, cache_read: .2 }, ONE = 1000 * 20 / 1e6, MOST = 1000 * 20 / 1e6 + 20000 * 5 / 1e6
  const reply = (over = {}) => ({ model: 'm', stop_reason: 'end_turn', content: [{ type: 'text', text: say }], usage: { input_tokens: 0, output_tokens: 1000 }, ...over })
  /** A page that needs one request for each question. */
  const open = asked => async call => ({ close() {}, translate: async (_, t) => t, ask: async question => {
    asked.push(question)
    const res = await call({ messages: [], tools: [] })
    return { answer: res.error ? null : res.content[0].text, tools: [] }
  } })
  const go = (folder, send, more = {}) => { const asked = []; return collect({ folder, queue: plan, model: 'm', price, maxTokens: 1000, limit: 100, open: open(asked), send, wait: async () => {}, kindOf: e => e.kind || 'fatal', ...more }).then(ended => ({ ended, asked })) }
  const fresh = () => mkdtempSync(tmpdir() + '/bench-'), fail = kind => Object.assign(Error('down'), { kind })
  const answers = f => readRows(f + '/answers.jsonl'), money = f => spending(readRows(f + '/requests.jsonl'))

  test('a spending limit stops the run, and it continues without asking twice', async () => {
    const f = fresh(), limit = MOST + ONE * 2.5
    expect((await go(f, async () => reply(), { limit })).ended).toBe('spending_limit')
    expect(money(f).recorded).toBeLessThanOrEqual(limit)
    expect(sum(answers(f)).accounting.by_status).toMatchObject({ answered: 3, interrupted: 1, not_attempted: 2 })
    const next = await go(f, async () => reply())
    expect([next.ended, next.asked.length]).toEqual(['finished', 3])
    expect(sum(answers(f)).accounting.by_status.answered).toBe(plan.length)
    expect(money(f)).toMatchObject({ requests: plan.length, unconfirmed_at_most: 0 })
    expect(money(f).recorded).toBeCloseTo(ONE * plan.length)
    expect((await go(f, async () => reply())).asked).toEqual([])
  })
  test('requests under way together cannot pass the limit', async () => {
    const f = fresh(), limit = MOST * 2 + ONE / 2
    await go(f, async () => { await new Promise(r => setTimeout(r, 5)); return reply() }, { limit, parallel: 5 })
    expect(money(f).recorded).toBeLessThanOrEqual(limit)
  })
  test('a crash keeps the cost of a request whose answer was lost', async () => {
    const f = fresh()
    await go(f, async () => reply(), { queue: plan.slice(0, 1) })
    appendFileSync(f + '/requests.jsonl', JSON.stringify({ n: 2, event: 'sent', id: 'g', rep: 0, at_most: MOST }) + '\n{"n":2,"event":"do')
    appendFileSync(f + '/answers.jsonl', '{"id":"g","re')
    expect(money(f).unconfirmed_at_most).toBeCloseTo(MOST)
    expect((await go(f, async () => reply())).asked.length).toBe(plan.length - 1)
    expect(answers(f).length).toBe(plan.length)
    expect(money(f).recorded).toBeCloseTo(ONE * plan.length)
    expect(money(f).unconfirmed_at_most).toBeCloseTo(MOST)
  })
  test('passing faults are retried and booked; a lost connection counts at its most', async () => {
    const f = fresh(), faults = [fail('retry'), fail('unknown')]
    await go(f, async () => { if (faults.length) throw faults.shift(); return reply() }, { queue: plan.slice(0, 1) })
    expect(answers(f)).toMatchObject([{ status: 'answered', retries: 2 }])
    expect([money(f).recorded, money(f).unconfirmed_at_most].map(x => +x.toFixed(4))).toEqual([ONE, +MOST.toFixed(4)])
  })
  test('refused, cut off, empty and failed answers get their own status', async () => {
    const f = fresh(), list = [reply({ stop_reason: 'refusal', content: [] }), reply({ stop_reason: 'max_tokens' }), reply({ content: [{ type: 'text', text: '' }] })]
    const { ended } = await go(f, async () => { if (list.length) return list.shift(); throw fail('fatal') })
    expect(answers(f).map(r => r.status)).toEqual(['refused', 'truncated', 'no_answer', 'api_error'])
    expect(ended).toMatch(/^error: .*down/)
    expect((await go(f, async () => reply())).asked.length).toBe(plan.length - 3)
  })
  test('an answer from another model stops the run', async () => {
    const f = fresh()
    expect((await go(f, async () => reply({ model: 'other' }))).ended).toContain('other answered instead of m')
    expect(answers(f)).toMatchObject([{ status: 'api_error', usd: ONE }])
  })
})
