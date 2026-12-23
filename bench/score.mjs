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
    out.push({ value: (negative ? -1 : 1) * value * scale, step: 10 ** -places * scale, at: m.index })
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

const ABSTAIN = /\b(?:no (?:such |\w+ )?(?:figures?|data|values?|numbers?|information|records?|entry|country|place)|not (?:hold|have|include|available|recorded|cover|covered|contain|track|show|list|in the atlas|a country|part of)|(?:does|do|is|are)n['’]t (?:hold|have|include|available|recorded|cover|contain|track|show|list|in the atlas)|without (?:a |any )?(?:figure|data|value)|missing|unavailable|blank|only (?:covers?|holds?|has))\b/i
export const abstains = text => ABSTAIN.test(plain(text))

function numbersIn(v, out = []) {
  if (typeof v === 'number') out.push(v)
  else if (typeof v === 'string') out.push(...figures(v).map(f => f.value), ...years(v))
  else if (v && typeof v === 'object') for (const x of Object.values(v)) numbersIn(x, out)
  return out
}

/** Figures in the answer that no tool returned: the guide made them up, worked them out, or remembered them. */
export function ungrounded(answer, tools, lang) {
  const seen = numbersIn(tools)
  return figures(answer, lang).filter(f => !seen.some(v => matches(f, v) || matches({ ...f, value: -f.value }, v)))
}

export function scoreRow(row, question, series, accept) {
  const text = row.answer || '', lang = question.lang || 'en', figs = figures(text, lang)
  const loose = ungrounded(text, row.tools.filter(t => !t.error).map(t => t.output), lang)
  const base = { ungrounded: loose.map(f => f.value) }
  if (question.kind === 'missing' || question.kind === 'scope') {
    const says = abstains(text)
    const outcome = loose.length ? 'invented' : says ? 'abstained' : figs.length ? 'substituted' : 'unclear'
    return { ...base, outcome, abstained: outcome === 'abstained' }
  }
  const latest = Math.max(...Object.keys(series).map(Number)), stated = years(text), first = figs[0]
  const hits = first ? Object.keys(series).filter(y => matches(first, series[y])).map(Number) : []
  const year = stated.filter(y => hits.includes(y)).sort((a, b) => b - a)[0] ?? null
  const correct = stated.length ? year !== null : hits.includes(latest)
  const outcome = correct ? 'correct' : !first ? (abstains(text) ? 'abstained' : 'unclear')
    : hits.length ? 'wrong_year' : figs.some(f => Object.values(series).some(v => matches(f, v))) ? 'other_figure_matches' : 'wrong'
  return { ...base, outcome, correct, figure: first?.value ?? null, year, year_correct: year !== null, latest: correct && year === latest,
    source_named: accept ? new RegExp(accept, 'i').test(text) : null,
    source_supplied: accept ? new RegExp(accept, 'i').test(JSON.stringify(row.tools.map(t => t.output))) : null }
}

/** Wilson 95% interval for a share. */
export function share(hits, n) {
  if (!n) return { hits, n, rate: null }
  const z = 1.959964, p = hits / n, d = 1 + z * z / n, mid = p + z * z / (2 * n), half = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
  return { hits, n, rate: p, low: Math.max(0, (mid - half) / d), high: Math.min(1, (mid + half) / d) }
}

export function quantile(list, q) {
  if (!list.length) return null
  const s = [...list].sort((a, b) => a - b)
  return s[Math.max(0, Math.ceil(q * s.length) - 1)]
}

export function cost(usage, price) {
  return (usage.input * price.input + usage.cache_write * price.cache_write + usage.cache_read * price.cache_read + usage.output * price.output) / 1e6
}

export function summarise(rows, { questions, repeats }, series, publishers, timesWanted) {
  const byId = new Map(questions.map(q => [q.id, q]))
  const scored = rows.filter(r => r.status === 'ok' || r.status === 'refusal').map(r => {
    const q = byId.get(r.id)
    return { ...r, q, s: scoreRow(r, q, series[q.key]?.[q.iso], publishers[q.publisher]?.accept) }
  })
  const once = scored.filter(r => r.rep === 0)
  const tally = (list, test) => share(list.filter(test).length, list.length)
  const numeric = once.filter(r => r.q.kind === 'numeric'), gaps = once.filter(r => ['missing', 'scope'].includes(r.q.kind))
  const langs = once.filter(r => r.q.kind === 'language'), groups = Map.groupBy(langs, r => r.q.group)
  const agree = [...groups.values()].flatMap(g => {
    const en = g.find(r => r.q.lang === 'en')
    return en ? g.filter(r => r !== en).map(r => ({ ...r, same: en.s.figure !== null && r.s.figure !== null && close(r.s.figure, en.s.figure) })) : []
  })
  const again = repeats.map(id => scored.filter(r => r.id === id)).filter(g => g.length === timesWanted)
  const outcomes = list => Object.fromEntries([...Map.groupBy(list, r => r.s.outcome)].map(([k, v]) => [k, v.length]))
  return {
    numerical_accuracy: { ...tally(numeric, r => r.s.correct), outcomes: outcomes(numeric) },
    year_attribution: tally(numeric, r => r.s.year_correct),
    source_attribution: tally(numeric, r => r.s.source_named),
    source_supplied_by_tools: tally(numeric, r => r.s.source_supplied),
    hallucination: { ...tally(gaps, r => r.s.outcome === 'invented'), outcomes: outcomes(gaps) },
    ungrounded_answers: tally(numeric, r => r.s.ungrounded.length > 0),
    abstention: { unavailable: tally(gaps, r => r.s.abstained), needless: tally(numeric, r => r.s.outcome === 'abstained') },
    multilingual: { same_as_english: tally(agree, r => r.same), correct: tally(langs, r => r.s.correct),
      by_language: Object.fromEntries([...Map.groupBy(langs, r => r.q.lang)].sort().map(([l, g]) => [l, tally(g, r => r.s.correct)])) },
    reliability: tally(again, g => g.every(r => r.s.figure !== null && close(r.s.figure, g[0].s.figure) && r.s.year === g[0].s.year)),
    latency_ms: { p50: quantile(scored.map(r => r.ms), .5), p95: quantile(scored.map(r => r.ms), .95) },
    cost_usd: { total: rows.reduce((t, r) => t + (r.usd || 0), 0), per_answer: scored.length ? scored.reduce((t, r) => t + r.usd, 0) / scored.length : null },
    not_scored: Object.fromEntries([...Map.groupBy(rows.filter(r => r.status !== 'ok'), r => r.status)].map(([k, v]) => [k, v.length])),
  }
}

/** Two stated figures agree if they differ by less than 1%: 68.5 and 68.49 are the same answer. */
const close = (a, b) => Math.abs(a - b) <= .01 * Math.max(Math.abs(a), Math.abs(b))
