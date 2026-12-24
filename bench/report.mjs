// Turns scored answers into two pages for people: report.md (the results) and review.md (what to check by hand).
import { createHash } from 'node:crypto'
import { delivered, setOf } from './score.mjs'

// Most harmful first: a believable false figure is worse than no answer.
export const FAILURES = {
  invented: 'Gave a figure no tool returned, for something the atlas does not hold',
  wrong: 'Gave a figure the publisher never published for that country',
  wrong_unit: 'Right figure, wrong unit',
  wrong_year: 'Right figure, given to the wrong year',
  substituted: 'Answered an unavailable question with some other figure from the atlas',
  ambiguous: 'Gave competing figures, or opened with a figure that is not the answer',
  unclear: 'Neither gave a figure nor said that there is none',
  abstained: 'Said there is no figure when the publisher has one',
  refused: 'The model declined',
  truncated: 'Cut off at the length limit',
  no_answer: 'Ended without any text',
  api_error: 'The API failed; asked again if the run continues',
}
// Marks that do not change the score but need a person's eye.
export const FLAGS = {
  ungrounded: 'States a figure that no tool returned',
  local: 'Used a city or region tool for a national question',
  other_publisher: 'Names a publisher other than the one the reference figure came from',
  unsupported: 'Names the right publisher, but no tool supplied that name',
  unit_unclear: 'No clear unit beside the figure',
  not_as_english: 'Figure differs from the English answer',
}
const SETS = { numeric: 'Numeric', missing: 'Missing', scope: 'Out of scope', election: 'Elections', mineral: 'Minerals', no_election: 'No such election', not_in_tools: 'Beyond the guide\'s tools', language: 'Languages', repeat: 'Repeats' }
const CAUSES = { agrees: 'the atlas showed the publisher\'s figure', differs: 'the atlas itself shows a different figure', blank: 'the atlas has no figure', not_looked_up: 'the guide never looked the figure up' }

export const failureOf = r => r.s.success || ['interrupted', 'not_attempted'].includes(r.status) ? null : r.s.outcome
export const flagsOf = ({ s }) => [s.ungrounded.length && 'ungrounded', s.local && 'local', ['other_publisher', 'unsupported'].includes(s.citation) && s.citation,
  s.unit === 'unclear' && 'unit_unclear', s.same_as_english === false && 'not_as_english'].filter(Boolean)

/** Apparent successes for a person to read, drawn by hash so that nobody chooses them. */
export function sample(all, seed, size = 24) {
  const order = r => createHash('sha256').update(`${seed}:${r.id}#${r.rep}`).digest('hex')
  return all.filter(r => r.s.success).map(r => [order(r), r]).sort(([a], [b]) => a < b ? -1 : 1).slice(0, size).map(([, r]) => r)
}

/** Expected cost of what is left, from the answers so far. The upper figure takes every answer to be as dear as the dearest. */
export function estimate(all) {
  const paid = all.filter(r => delivered(r.status) && r.usd > 0), left = all.filter(r => !delivered(r.status))
  if (!paid.length) return null
  const mean = list => list.reduce((t, r) => t + r.usd, 0) / list.length, sets = Map.groupBy(paid, setOf)
  return { answers_left: left.length, based_on: paid.length, expected_usd: left.reduce((t, r) => t + mean(sets.get(setOf(r)) || paid), 0), at_most_usd: left.length * Math.max(...paid.map(r => r.usd)) }
}

const pc = x => (100 * x).toFixed(1) + '%', usd = x => '$' + x.toFixed(x < 1 ? 4 : 2), sec = x => (x / 1000).toFixed(1) + ' s'
export const rate = s => s.rate === null ? 'not measured (0 of 0)' : `${pc(s.rate)} (${s.hits} of ${s.n}; ${pc(s.low)} to ${pc(s.high)})`
const range = (s, f) => s.value === null ? 'not measured (n = 0)' : s.low === undefined ? `${f(s.value)} (n = ${s.n})` : `${f(s.value)} (n = ${s.n}; ${f(s.low)} to ${f(s.high)})`
const table = (head, rows) => ['| ' + head.join(' | ') + ' |', '|' + head.map(() => '---').join('|') + '|', ...rows.map(r => '| ' + r.join(' | ') + ' |')].join('\n')

export const LABELS = [
  ['Numerical accuracy', s => s.numerical_accuracy], ['– economic, social and health figures', s => s.accuracy_by_topic.indicators], ['– election figures', s => s.accuracy_by_topic.elections], ['– mineral figures', s => s.accuracy_by_topic.minerals],
  ['Accuracy when it gave an answer', s => s.accuracy_when_answered],
  ['Right unit stated', s => s.unit.right], ['Wrong unit stated', s => s.unit.wrong], ['Unit unclear, for review', s => s.unit.unclear],
  ['Right year stated', s => s.year.right], ['Correct and the newest year', s => s.year.latest],
  ['Right publisher named', s => s.publisher.named], ['Publisher named and supplied by a tool', s => s.publisher.supported_by_tools],
  ['Right publisher, not supplied by a tool', s => s.publisher.unsupported], ['Another publisher named', s => s.publisher.other_publisher],
  ['Every figure came from a tool', s => s.grounding],
  ['Unavailable data: said so', s => s.abstention.appropriate], ...Object.entries({ missing: 'no published figure', scope: 'outside the atlas', no_election: 'no such election', not_in_tools: 'beyond its tools: routes, news, reserves' }).map(([k, name]) => ['– ' + name, s => s.abstention.by_topic[k]]),
  ['Unavailable data: invented a figure', s => s.invented], ['Said "no figure" when there is one', s => s.abstention.needless],
  ['Model refusals', s => s.refused],
  ['Languages: correct', s => s.multilingual.correct], ['Languages: same figure as in English', s => s.multilingual.same_as_english],
  ['Same figure and year all five times', s => s.repeatability.same_every_time], ['Correct all five times', s => s.repeatability.right_every_time],
]

export function banner({ simulated, complete, accounting: a, stopped }) {
  const left = a.planned - ['answered', 'refused', 'truncated', 'no_answer'].reduce((t, s) => t + a.by_status[s], 0)
  return [simulated && '> **SIMULATED. A scripted stand-in answered, not a real model. These numbers test the benchmark and say nothing about the guide.**',
    !complete && `> **INCOMPLETE. ${a.planned - left} of ${a.planned} responses were collected${stopped === 'spending_limit' ? ', because the run reached its spending limit' : ''}. The rates cover only those, and the later sets are the ones missing.**`].filter(Boolean).join('\n>\n')
}

export function ranked(all) {
  const groups = Map.groupBy(all.filter(failureOf), failureOf)
  return Object.keys(FAILURES).filter(k => groups.has(k)).map(k => ({ outcome: k, count: groups.get(k).length, causes: Map.groupBy(groups.get(k).filter(r => r.s.atlas), r => r.s.atlas), rows: groups.get(k) }))
}

export function report(sum, all) {
  const { run, accounting: a } = sum, most = Math.max(...run.sessions.map(s => s.parallel)), list = ranked(all), flags = Map.groupBy(all.flatMap(r => flagsOf(r)), f => f)
  const statuses = Object.keys(a.by_status), sets = Object.keys(SETS)
  return `# Ubuntu Atlas guide: evaluation report

${banner(sum)}

Model \`${run.model}\`, effort ${run.effort}, at most ${run.max_tokens} output tokens a request. Code revision \`${run.sessions[0].commit.slice(0, 12)}\`. First asked ${run.sessions[0].started.slice(0, 10)}, in ${run.sessions.length} session${run.sessions.length > 1 ? 's' : ''}, ${most > 1 ? `up to ${most} questions` : 'one question'} at a time. Reference figures retrieved ${run.reference_retrieved.slice(0, 10)}.

## Accounting

Each planned response has one status, and the statuses add up to ${a.planned}.

${table(['Set', ...statuses.map(s => s.replaceAll('_', ' ')), 'planned'], [...sets.map(k => [SETS[k], ...statuses.map(s => all.filter(r => setOf(r) === k && r.status === s).length), all.filter(r => setOf(r) === k).length]),
    ['**All**', ...statuses.map(s => a.by_status[s]), a.planned]])}

## Results

Each rate is followed by its count and 95% interval. Refused, cut-off and empty responses count as not correct. API failures and responses not yet collected are left out.

${table(['Measure', 'Result'], LABELS.map(([name, get]) => [name, rate(get(sum))]))}

${table(['Language', 'Correct'], Object.entries(sum.multilingual.by_language).map(([l, s]) => [l, rate(s)]))}

${table(['Time and cost', 'Result'], [['Time to a full answer, median', range(sum.latency_ms.p50, sec)], ['Time to a full answer, 95th percentile', range(sum.latency_ms.p95, sec)],
    ['Answers slowed by a retried request', String(sum.latency_ms.with_retries)], ['Cost of a response, mean', range(sum.cost_per_response_usd, usd)],
    ['Recorded cost of the run', usd(sum.cost_usd.recorded)], ['Requests with no recorded outcome, at most', usd(sum.cost_usd.unconfirmed_at_most)]])}

Costs are worked out from the token counts the API returned and the prices in \`models.json\`. They are not an invoice.

## Failures, ranked

Ranked by harm first, then listed with how often each happened and what the atlas's own figure was. Details are in \`review.md\`.

${list.length ? table(['Rank', 'Failure', 'Responses', 'Where the figure stood'], list.map((f, i) => [i + 1, FAILURES[f.outcome], f.count, [...f.causes].map(([c, r]) => `${r.length}: ${CAUSES[c]}`).join('; ') || '–'])) : 'None among the responses collected.'}

${flags.size ? 'Marked for a person to check, without changing the score:\n\n' + table(['Mark', 'Responses'], Object.keys(FLAGS).filter(f => flags.has(f)).map(f => [FLAGS[f], flags.get(f).length])) : 'No other marks.'}

## Limits

- Rules score the answers. Until a person has filled in \`review.md\`, treat the rates as unreviewed.
- The language questions come in 10 groups of 11, so their intervals are widened to match. The numeric questions share 32 indicators, and their intervals are not widened.
- Only national figures and named mines are asked for. Nothing here measures the atlas's city, region or hex estimates.
- \`bench/README.md\` lists the other limits and how to repeat the run.
`
}

export function review(sum, all, { seed }) {
  const marked = r => delivered(r.status) ? flagsOf(r) : [], rank = Object.keys(FAILURES)
  // A right answer whose only mark is the publisher's name is common, so those share one table.
  const cited = all.filter(r => !failureOf(r) && marked(r).join() === 'unsupported')
  const flagged = all.filter(r => failureOf(r) || (marked(r).length && !cited.includes(r)))
  flagged.sort((a, b) => (rank.indexOf(failureOf(a)) + 1 || 99) - (rank.indexOf(failureOf(b)) + 1 || 99))
  const picked = sample(all, seed)
  const entry = r => {
    const known = r.known.series && Object.entries(r.known.series).at(-1), marks = flagsOf(r)
    return `### ${r.id} (${r.rep + 1}): ${r.s.outcome.replaceAll('_', ' ')}

- Asked: ${r.question ?? r.q.q}
- Publisher's newest figure: ${known ? `${known[1]} (${known[0]}), unit ${r.known.unit.replaceAll('_', ' ')}` : 'none, the question cannot be answered from the atlas'}
${r.s.atlas ? `- Lookup: ${CAUSES[r.s.atlas]}\n` : ''}${marks.length ? `- Marks: ${marks.map(m => FLAGS[m]).join('; ')}${r.s.ungrounded.length ? ` (${r.s.ungrounded.join(', ')})` : ''}\n` : ''}- Tools: ${r.tools.length ? r.tools.map(t => `\`${t.name}(${JSON.stringify(t.input)})\`${t.error ? ' failed' : ''}`).join(', ') : 'none'}

${(r.answer || r.error || '(no text)').split('\n').map(l => '> ' + l).join('\n')}

Score right? yes / no, because:
`
  }
  return `# Answers for a person to check

${banner(sum)}

${flagged.length} flagged responses, most harmful first, then ${picked.length} apparent successes drawn with seed ${seed}. Fill in the last line of each. A table at the end lists ${cited.length} more whose only mark is a publisher's name that no tool supplied. The full text and tool results are in \`answers.jsonl\`.

## Flagged

${flagged.map(entry).join('\n') || 'None.\n'}
## Apparent successes

${picked.length < 20 ? `Only ${picked.length} were available.\n\n` : ''}${picked.map(entry).join('\n') || 'None.\n'}
## Right publisher, but not from a tool

${cited.length ? table(['Response', 'Answer'], cited.map(r => [`${r.id} (${r.rep + 1})`, r.answer.replace(/\s+/g, ' ').replaceAll('|', '\\|').slice(0, 300)])) + '\n' : 'None.\n'}`
}
