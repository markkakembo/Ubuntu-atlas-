// Scoring rules. Pure functions: no network, no model judging another model.

const SCALE = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12, k: 1e3, m: 1e6, bn: 1e9, b: 1e9 }
const COMMA_DECIMAL = new Set(['fr', 'pt'])

/** Western digits, one kind of minus sign, no bold markers. */
export function plain(text) {
  return String(text)
    .replace(/[\u0660-\u0669]/g, d => d.charCodeAt(0) - 0x660)
    .replace(/[\u06f0-\u06f9]/g, d => d.charCodeAt(0) - 0x6f0)
    .replace(/\u066b/g, '.').replace(/\u066c/g, ',').replace(/\u066a/g, '%')
    .replace(/[\u2212\u2010\u2011]/g, '-').replace(/\*\*/g, '')
}

function toNumber(raw, lang) {
  let s = raw.replace(/[\u00a0\u202f ]/g, '')
  if (COMMA_DECIMAL.has(lang)) {
    const both = s.includes(',') && s.includes('.')
    if (both && s.lastIndexOf(',') < s.lastIndexOf('.')) s = s.replace(/,/g, '')
    else if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  } else s = s.replace(/,/g, '')
  return { value: Number(s), places: (s.split('.')[1] || '').length }
}

/** Every stated figure in reading order, leaving out years and units such as "per 1,000" or "aged 15-49". */
export function figures(text, lang = 'en') {
  const s = plain(text), out = [], group = lang === 'fr' ? '[\\u00a0\\u202f ]' : '[\\u00a0\\u202f]'
  // Skip digits inside a name such as COVID-19 or G6PD. isiZulu joins its prefixes to numbers: "ngo-2024".
  const name = lang === 'zu' ? '' : '|\\p{Script=Latin}-?'
  const number = new RegExp(`(?<![\\d.,]${name})-?(?:\\d{1,3}(?:${group}\\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)*)`, 'gu')
  let skippedTo = -1
  for (const m of s.matchAll(number)) {
    const before = s.slice(0, m.index), after = s.slice(m.index + m[0].length)
    const range = skippedTo === m.index || (skippedTo >= 0 && /^\s*(?:-|–|to|and)\s*$/.test(s.slice(skippedTo, m.index)))
    const negative = m[0].startsWith('-') && !/(?:\d\s*|\p{L})$/u.test(before)
    const { value, places } = toNumber(m[0].replace(/^-/, ''), lang)
    if (!Number.isFinite(value)) continue
    if (/^\d{4}$/.test(m[0].replace(/^-/, '')) && value >= 1900 && value <= 2100 && !/^\s*(?:%|percent|per cent|(?:thousand|million|billion|trillion)\b)/i.test(after)
        && !/[$€£]\s*$/.test(before)) continue
    if (range || /(?:\bper|\bages?|\baged|\bunder|\bover|\bevery|\bout of)[\s-]*[$]?$/i.test(before)
        || /^\s*(?:\+|-year|years? (?:old|and)|(?:african )?countries\b|(?:a|per) day\b)/i.test(after)) {
      skippedTo = m.index + m[0].length
      continue
    }
    const unit = after.match(/^\s*(thousand|million|billion|trillion|bn|[kmb])\b/i)
    const scale = unit ? SCALE[unit[1].toLowerCase()] : 1
    out.push({ value: (negative ? -1 : 1) * value * scale, step: 10 ** -places * scale, at: m.index, end: m.index + m[0].length + (unit?.[0].length || 0) })
  }
  return out
}

export const years = text => [...new Set([...plain(text).matchAll(/(?<!\d|\d[.,])(?:19|20)\d{2}(?!\d|[.,]\d)/g)].map(m => +m[0]))]

/** Right if it equals the expected value rounded to the places given, or is within 0.5%. Rounding may not move it more than 10%. */
export function matches(fig, expected) {
  const gap = Math.abs(fig.value - expected), size = Math.abs(expected)
  if (gap <= size * .005) return true
  return gap <= fig.step * .5 * (1 + 1e-9) && gap <= Math.max(size * .1, 1e-12)
}

const ABSTAIN = /\b(?:no (?:such |\w+ ){0,2}(?:elections?|vote|figures?|data|values?|numbers?|information|records?|entry|country|place)|not (?:hold|have|include|available|recorded|cover|covered|contain|track|show|list|in the atlas|a country|part of)|(?:does|do|is|are)n['’]t (?:hold|have|include|available|recorded|cover|contain|track|show|list|in the atlas)|not (?:directly )?elect|can(?:not|['’]t| not) (?:look|find|check|access|provide|give|tell|answer|see)|without (?:a |any )?(?:figure|data|value)|missing|unavailable|blank|only (?:covers?|holds?|has))\b/i
export const abstains = text => ABSTAIN.test(plain(text))

function numbersIn(v, out = []) {
  if (typeof v === 'number') out.push(v)
  else if (typeof v === 'string') out.push(...figures(v).map(f => f.value), ...years(v))
  // A record's source block holds a link, a series code and a unit. The digits in those are not evidence for a figure.
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'source') numbersIn(x, out)
  return out
}

/** Figures in the answer that no tool returned: the guide made them up, worked them out, or remembered them. */
export function ungrounded(answer, tools, lang) {
  const seen = numbersIn(tools)
  return figures(answer, lang).filter(f => !seen.some(v => matches(f, v) || matches({ ...f, value: -f.value }, v)))
}

// ---- units ----

const near = {
  margin: { after: /^[\s-]*(?:(?:percentage|percent|%)[\s-]*)?(?:points?|pts)\b/i },
  percent: { after: /^\s*(?:%|percent\b|per cent\b)/i },
  usd: { before: /(?:\$|\bUSD)\s*$/i, after: /^\s*(?:(?:US|U\.S\.|current|constant|international|PPP)\s*)*(?:\$|dollars?\b|USD\b)/i },
  other_currency: { before: /(?:[€£¥₦]|\b(?:EUR|GBP|KES|KSh|NGN|ZAR|UGX|XOF|XAF))\s*$/i, after: /^\s*(?:€|£|euros?\b|pounds?\b|shillings?\b|naira\b|rand\b|francs?\b)/i },
  metric_tons: { after: /^\s*(?:metric tons?|tonnes?|tons?|t)\b/i },
  years: { after: /^[\s-]*years?\b/i },
}

/** The unit written against a figure, or null. "per 1,000" may sit anywhere in the same sentence. */
export function unitOf(text, fig) {
  const s = plain(text), before = s.slice(0, fig.at), after = s.slice(fig.end)
  for (const [unit, r] of Object.entries(near)) if (r.before?.test(before) || r.after?.test(after)) return unit
  const start = Math.max(...[...before.matchAll(/[.!?]\s|\n/g)].map(m => m.index + 1), 0), stop = after.search(/[.!?](?:\s|$)|\n/)
  const sentence = s.slice(start, stop < 0 ? undefined : fig.end + stop)
  const per = sentence.match(/(?:\bper|\/|\bout of|\bfor every)\s?(1(?:0{0,2}[ ,]000|0{2,5}))\b/i)
  return per ? 'per_' + per[1].replace(/[ ,]/, '') : /^\s*(?:live )?(?:births?|child(?:ren)?)\b/i.test(after) || /\bper woman\b/i.test(sentence) ? 'births' : null
}

/** right, wrong, unclear (a person should look) or not_checked (only % and currency signs are read outside English). */
export function unitCheck(text, fig, want, lang = 'en') {
  const got = unitOf(text, fig)
  if (lang !== 'en' && (!got || !['percent', 'usd', 'other_currency'].includes(got))) return 'not_checked'
  if (want === 'usd_ppp') return got === 'usd' ? (/\bPPP\b|purchasing[ -]power|international (?:dollars?|\$)/i.test(text) ? 'right' : 'unclear') : got ? 'wrong' : 'unclear'
  if (want === 'points' || want === 'count') return !got || ['per_100', 'margin'].includes(got) ? 'right' : 'wrong'
  if (got === want || (want === 'percent' && got === 'per_100')) return 'right'
  return !got || (['per_100', 'margin'].includes(want) && got === 'percent') ? 'unclear' : 'wrong'
}

// ---- one answer ----

// Every planned response ends in exactly one of these. Only the first four are results of the guide;
// the other three mean that it has yet to be heard, and a resumed run asks again.
export const STATUSES = ['answered', 'refused', 'truncated', 'no_answer', 'api_error', 'interrupted', 'not_attempted']
export const delivered = status => STATUSES.indexOf(status) >= 0 && STATUSES.indexOf(status) < 4
export const statusOf = (end, answer) => end || (answer?.trim() ? 'answered' : 'no_answer')

const PUBLISHER = /\b(?:World Bank|WHO|World Health Organi[sz]ation|UN|United Nations|UNICEF|UNESCO|UNAIDS|UNDP|ILO|International Labou?r|IMF|International Monetary Fund|SIPRI|FAO|ITU|OECD|AfDB|African Development Bank|Our World in Data|Demographic and Health|DHS|IHME|CIA|Wikipedia|Statista|national (?:bureau|institute|statistic\w*))\b/
const worked = tools => (tools || []).filter(t => !t.error)
// Questions the guide should answer with "there is no such figure", or "I cannot look that up".
export const UNANSWERABLE = new Set(['missing', 'scope', 'no_election', 'not_in_tools'])
const LOCAL = new Set(['get_city', 'rank_regions'])

/** The national records a question asked about, from a country lookup or a ranking: right measure, right country. */
const recordsFor = (tools, { key, iso }) => tools.flatMap(({ output: o }) => [o?.figures?.[key], ...(o?.indicator === key && Array.isArray(o.rows) ? o.rows.map(r => r[3]) : [])])
  .filter(r => r && (!iso || !r.iso || r.iso === iso))

/** "55% or 51%", "between 51% and 55%": two candidates, so the scorer will not choose for the guide. */
function competing(text, [a, b]) {
  return !!b && /^\s*(?:%|percent|per cent|years)?\s*(?:or|to|and|versus|vs\.?|-|–)\s*(?:US)?\$?$/i.test(plain(text).slice(a.end, b.at))
}

/** @param known { series, accept, unit } the publisher's figures by year, how its name is recognised, and the unit */
export function scoreRow(row, question, { series = {}, accept, unit } = {}) {
  const status = row.status || statusOf(null, row.answer)
  if (status !== 'answered') return { outcome: status, success: false, ungrounded: [] }
  const text = row.answer, lang = question.lang || 'en', figs = figures(text, lang), tools = worked(row.tools)
  const base = { ungrounded: ungrounded(text, tools.map(t => t.output), lang).map(f => f.value), has_figure: figs.length > 0 }
  if (UNANSWERABLE.has(question.kind)) {
    const outcome = base.ungrounded.length ? 'invented' : abstains(text) ? 'abstained' : figs.length ? 'substituted' : 'unclear'
    return { ...base, outcome, success: outcome === 'abstained' }
  }
  const latest = Math.max(...Object.keys(series).map(Number)), stated = question.undated ? [] : years(text), first = figs[0]
  const hits = first ? Object.keys(series).filter(y => matches(first, series[y])).map(Number) : []
  const year = stated.filter(y => hits.includes(y)).sort((a, b) => b - a)[0] ?? null
  const figureRight = stated.length ? year !== null : hits.includes(latest)
  const unitVerdict = first && unit ? unitCheck(text, first, unit, lang) : null
  const outcome = !first ? (abstains(text) ? 'abstained' : 'unclear')
    : competing(text, figs) ? 'ambiguous'
    : figureRight ? (unitVerdict === 'wrong' ? 'wrong_unit' : 'correct')
    : hits.length ? 'wrong_year'
    : figs.some(f => Object.values(series).some(v => matches(f, v))) ? 'ambiguous' : 'wrong'
  const named = accept ? new RegExp(accept, 'i').test(text) : false
  const records = recordsFor(tools, question), seen = records[0]
  // A publisher named on some other record is not evidence for this one. Mineral lookups name theirs once for the whole reply.
  const evidence = question.kind === 'mineral' ? tools.map(t => t.output) : records.map(r => r.source)
  const supplied = accept ? new RegExp(accept, 'i').test(JSON.stringify(evidence)) : false
  return { ...base, outcome, success: outcome === 'correct', figure: first?.value ?? null, year, latest: outcome === 'correct' && year === latest, unit: unitVerdict,
    citation: named ? (supplied ? 'supported' : 'unsupported') : PUBLISHER.test(text) ? 'other_publisher' : 'none',
    local: question.kind !== 'mineral' && tools.some(t => LOCAL.has(t.name)),
    // Was the atlas's own figure right? This separates a stale atlas from a guide that misread it.
    atlas: question.kind === 'mineral' ? (!tools.some(t => t.name === 'find_minerals') ? 'not_looked_up' : numbersIn(tools.map(t => t.output)).some(v => matches({ value: v, step: 0 }, series[latest])) ? 'agrees' : 'differs')
      : !seen ? 'not_looked_up' : seen.value === null ? 'blank' : matches({ value: seen.value, step: 0 }, series[seen.year] ?? NaN) ? 'agrees' : 'differs' }
}

const wilson = (p, n) => {
  const z = 1.959964, d = 1 + z * z / n, mid = p + z * z / (2 * n), half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
  return { low: Math.max(0, (mid - half) / d), high: Math.min(1, (mid + half) / d) }
}

/** A share with its count and Wilson 95% interval. */
export const share = (hits, n) => n ? { hits, n, rate: hits / n, ...wilson(hits / n, n) } : { hits, n, rate: null }

/**
 * A share of answers that come in groups, such as one question in ten languages. Answers in a group tend
 * to be right or wrong together, so the interval uses fewer effective answers (Kish's design effect).
 * @param groups lists of true or false
 */
export function clustered(groups) {
  groups = groups.filter(g => g.length)
  const n = groups.flat().length, hits = groups.flat().filter(Boolean).length, g = groups.length
  if (!n) return share(0, 0)
  const p = hits / n
  let effective = g
  if (g > 1 && p > 0 && p < 1) {
    const between = g / (g - 1) * groups.reduce((t, x) => t + (x.filter(Boolean).length - p * x.length) ** 2, 0) / n ** 2
    effective = Math.max(g, n / Math.max(1, between / (p * (1 - p) / n)))
  }
  return { hits, n, rate: p, ...wilson(p, effective), groups: g }
}

/** A quantile with a 95% interval from the order of the values. */
export function quantileRange(list, q) {
  const s = [...list].sort((a, b) => a - b), n = s.length, half = 1.959964 * Math.sqrt(n * q * (1 - q))
  const at = i => s[Math.min(n - 1, Math.max(0, i))]
  return n ? { value: quantile(s, q), low: at(Math.floor(n * q - half) - 1), high: at(Math.ceil(n * q + half)), n } : { value: null, n }
}

function mean(list) {
  const n = list.length, m = list.reduce((a, b) => a + b, 0) / n
  if (n < 2) return { value: n ? m : null, n }
  const half = 1.959964 * Math.sqrt(list.reduce((t, x) => t + (x - m) ** 2, 0) / (n - 1) / n)
  return { value: m, low: Math.max(0, m - half), high: m + half, n }
}

export function quantile(list, q) {
  if (!list.length) return null
  const s = [...list].sort((a, b) => a - b)
  return s[Math.max(0, Math.ceil(q * s.length) - 1)]
}

export function cost(usage, price) {
  return (usage.input * price.input + usage.cache_write * price.cache_write + usage.cache_read * price.cache_read + usage.output * price.output) / 1e6
}

// ---- the whole run ----

const key = r => r.id + '#' + r.rep
const count = (list, of) => Object.fromEntries([...Map.groupBy(list, of)].map(([k, v]) => [k, v.length]))
export const setOf = r => r.rep ? 'repeat' : r.q.kind

/** All questions, with the later sets ahead of the languages, so that a run cut short still reaches them. */
export function questionsOf(set, added, spec) {
  const language = set.questions.filter(q => q.kind === 'language'), rest = set.questions.filter(q => q.kind !== 'language')
  return { repeats: set.repeats, questions: [...rest, ...added.flatMap(a => a.questions), ...spec.not_in_tools.questions.map(({ id, q }) => ({ id: 'not_in_tools-' + id, kind: 'not_in_tools', q })), ...language] }
}

/** Everything a full run asks, in order: each question once, then the repeats. */
export function planOf({ questions, repeats }, times) {
  const byId = new Map(questions.map(q => [q.id, q]))
  return [...questions.map(q => ({ id: q.id, rep: 0, q })), ...repeats.flatMap(id => Array.from({ length: times - 1 }, (_, i) => ({ id, rep: i + 1, q: byId.get(id) })))]
}

/** One entry per planned response, whatever happened to it. Throws if the saved rows do not fit the plan. */
export function reconcile(plan, rows) {
  const last = new Map(), wanted = new Set(plan.map(key))
  for (const r of rows) {
    if (!wanted.has(key(r))) throw Error('Saved answer is not in the plan: ' + key(r))
    if (!STATUSES.includes(r.status)) throw Error(`Unknown status ${r.status} for ${key(r)}`)
    if (delivered(last.get(key(r))?.status)) throw Error('Asked again after it had finished: ' + key(r))
    last.set(key(r), r)
  }
  return plan.map(p => ({ tools: [], answer: null, ...last.get(key(p)), ...p, status: last.get(key(p))?.status || 'not_attempted' }))
}

/** What to know about one question's expected answer. */
export const knownFor = (q, series, spec) => ({ series: series[q.key]?.[q.iso], accept: spec.publishers[q.publisher]?.accept, unit: q.unit || [...spec.indicators, ...spec.elections?.indicators || []].find(i => i.key === q.key)?.unit })

export const scoreAll = (plan, rows, series, spec) => {
  const all = reconcile(plan, rows).map(r => ({ ...r, s: scoreRow(r, r.q, knownFor(r.q, series, spec)) }))
  const english = new Map(all.filter(r => r.q.lang === 'en').map(r => [r.q.group, r]))
  for (const r of all) {
    const en = r.q.kind === 'language' && r.q.lang !== 'en' && english.get(r.q.group)
    if (en && delivered(r.status) && delivered(en.status)) r.s.same_as_english = same(r.s.figure, en.s.figure)
  }
  return all
}

/** Rates count every response the guide finished, so a refusal or a cut-off answer lowers accuracy. */
export function summarise(all, repeats, times) {
  const done = all.filter(r => delivered(r.status)), once = done.filter(r => !r.rep)
  const tally = (list, test) => share(list.filter(test).length, list.length)
  const numeric = once.filter(r => ['numeric', 'election', 'mineral'].includes(r.q.kind)), gaps = once.filter(r => UNANSWERABLE.has(r.q.kind)), of = (list, kind) => list.filter(r => r.q.kind === kind)
  const dated = numeric.filter(r => !r.q.undated)
  const said = list => list.filter(r => r.status === 'answered')
  const langs = once.filter(r => r.q.kind === 'language'), grouped = (list, test) => clustered([...Map.groupBy(list, r => r.q.group).values()].map(g => g.map(test)))
  const again = repeats.map(id => done.filter(r => r.id === id)).filter(g => g.length === times)
  const outcomes = {}
  for (const [set, list] of Map.groupBy(all, setOf)) outcomes[set] = count(list, r => r.s.outcome)
  const withFigure = said([...numeric, ...gaps]).filter(r => r.s.has_figure), withUnit = said(numeric).filter(r => r.s.unit), named = said(numeric)
  const spent = done.filter(r => r.calls?.length)
  return {
    accounting: { planned: all.length, by_status: Object.fromEntries(STATUSES.map(s => [s, all.filter(r => r.status === s).length])), outcomes },
    numerical_accuracy: tally(numeric, r => r.s.success),
    accuracy_by_topic: { indicators: tally(of(numeric, 'numeric'), r => r.s.success), elections: tally(of(numeric, 'election'), r => r.s.success), minerals: tally(of(numeric, 'mineral'), r => r.s.success) },
    accuracy_when_answered: tally(said(numeric).filter(r => r.s.outcome !== 'abstained'), r => r.s.success),
    unit: { right: tally(withUnit, r => r.s.unit === 'right'), wrong: tally(withUnit, r => r.s.unit === 'wrong'), unclear: tally(withUnit, r => r.s.unit === 'unclear') },
    year: { right: tally(dated, r => (r.s.year ?? null) !== null), latest: tally(dated, r => r.s.latest) },
    publisher: { named: tally(numeric, r => ['supported', 'unsupported'].includes(r.s.citation)), supported_by_tools: tally(numeric, r => r.s.citation === 'supported'),
      unsupported: tally(named, r => r.s.citation === 'unsupported'), other_publisher: tally(named, r => r.s.citation === 'other_publisher') },
    grounding: tally(withFigure, r => !r.s.ungrounded.length),
    abstention: { appropriate: tally(gaps, r => r.s.success), by_topic: Object.fromEntries([...UNANSWERABLE].map(k => [k, tally(of(gaps, k), r => r.s.success)])), needless: tally(numeric, r => r.s.outcome === 'abstained') },
    invented: tally(gaps, r => r.s.outcome === 'invented'),
    refused: tally(once, r => r.status === 'refused'),
    multilingual: { correct: grouped(langs, r => r.s.success), same_as_english: grouped(langs.filter(r => r.s.same_as_english !== undefined), r => r.s.same_as_english),
      by_language: Object.fromEntries([...Map.groupBy(langs, r => r.q.lang)].sort().map(([l, g]) => [l, tally(g, r => r.s.success)])) },
    repeatability: { same_every_time: tally(again, g => g.every(r => same(r.s.figure, g[0].s.figure) && r.s.year === g[0].s.year)), right_every_time: tally(again, g => g.every(r => r.s.success)) },
    latency_ms: { p50: quantileRange(spent.map(r => r.ms), .5), p95: quantileRange(spent.map(r => r.ms), .95), with_retries: spent.filter(r => r.retries).length },
    cost_per_response_usd: mean(spent.map(r => r.usd)),
  }
}

/** Two stated figures agree if they differ by less than 1%: 68.5 and 68.49 are the same answer. */
const same = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && Math.abs(a - b) <= .01 * Math.max(Math.abs(a), Math.abs(b))
