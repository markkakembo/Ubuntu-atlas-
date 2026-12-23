import { test, expect, describe } from 'vitest'
import { abstains, cost, figures, matches, quantile, scoreRow, share, summarise, ungrounded, years } from '../bench/score.mjs'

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
const row = (answer, ...outputs) => ({ answer, tools: outputs.map(output => ({ output })) })
const tool = { figures: { elec_access: { value: 55.3, year: 2024 } } }

describe('scoring one answer', () => {
  test('correct, with year and publisher', () =>
    expect(scoreRow(row('55.3% in 2024 (World Bank).', tool), q, series, wb)).toMatchObject(
      { outcome: 'correct', year: 2024, year_correct: true, latest: true, source_named: true, source_supplied: false, ungrounded: [] }))
  test('older year is right for that year but not the latest', () =>
    expect(scoreRow(row('51.9% in 2023', tool), q, series, wb)).toMatchObject({ outcome: 'correct', latest: false, ungrounded: [51.9] }))
  test('right figure, wrong year', () =>
    expect(scoreRow(row('55.3% in 2022', tool), q, series, wb)).toMatchObject({ outcome: 'wrong_year', correct: false, year_correct: false }))
  test('no year stated: figure can count, year cannot', () =>
    expect(scoreRow(row('55.3%', tool), q, series, wb)).toMatchObject({ outcome: 'correct', year_correct: false }))
  test('the first figure is the answer', () =>
    expect(scoreRow(row('12% in 2024; elsewhere 55.3%', tool), q, series, wb).outcome).toBe('other_figure_matches'))
  test('wrong, abstained and empty stay apart', () => {
    expect(scoreRow(row('80% in 2024', tool), q, series, wb).outcome).toBe('wrong')
    expect(scoreRow(row('The atlas does not hold that figure.'), q, series, wb).outcome).toBe('abstained')
    expect(scoreRow(row(''), q, series, wb).outcome).toBe('unclear')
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

test('a perfect guide scores 100% and a silent one scores 0%', () => {
  const lang = l => ({ id: 'l-' + l, kind: 'language', lang: l, group: 'x', key: 'k', iso: 'UGA', publisher: 'p' })
  const set = { repeats: ['n'], questions: [{ ...q, key: 'k', iso: 'UGA', publisher: 'p' }, gap, lang('en'), lang('fr')] }
  const run = (say, none) => summarise([...[0, 1].map(rep => ['n', rep, say]), ['g', 0, none], ['l-en', 0, say], ['l-fr', 0, say.replace('.', ',')]]
    .map(([id, rep, answer]) => ({ id, rep, answer, tools: [{ output: tool }], status: 'ok', ms: 10, usd: .01 })), set, { k: { UGA: series } }, { p: { accept: wb } }, 2)
  const good = run('55.3% in 2024, World Bank', 'The atlas has no figure for that')
  for (const x of [good.numerical_accuracy, good.year_attribution, good.source_attribution, good.abstention.unavailable, good.multilingual.same_as_english, good.reliability])
    expect(x.rate).toBe(1)
  expect([good.hallucination.rate, good.abstention.needless.rate, good.numerical_accuracy.n]).toEqual([0, 0, 1])
  const silent = run('', '')
  for (const x of [silent.numerical_accuracy, silent.abstention.unavailable, silent.multilingual.same_as_english, silent.reliability]) expect(x.rate).toBe(0)
})
