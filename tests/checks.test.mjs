import { test, expect } from 'vitest'
import { collect } from '../scripts/checks.mjs'

const unit = (status = 'passed') => ({ success: status !== 'failed', testResults: [{ assertionResults: [{ fullName: 'a unit test', status }] }] })
const agents = 'test_bad_value (x.T.test_bad_value) ... ok\nRan 1 test in 0.1s\n\nOK\n'

test('results page lists what each run reported', () => {
  expect(collect(unit(), agents, ['Opens']).map(g => g.passed)).toEqual([['a unit test'], ['Bad value'], ['Opens']])
})
test('results page refuses failed, skipped or missing results', () => {
  expect(() => collect(unit('failed'), agents, ['Opens'])).toThrow()
  expect(() => collect(unit('skipped'), agents, ['Opens'])).toThrow()
  expect(() => collect(unit(), agents.replace('... ok', '... FAIL'), ['Opens'])).toThrow()
  expect(() => collect(unit(), agents, [])).toThrow()
})
