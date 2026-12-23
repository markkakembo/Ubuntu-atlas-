import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { read } from './hash-data.mjs'

// Collects what the test runs reported. It never writes a result that a run did not produce.
export function collect(unit, agents, browser) {
  assert(unit.success, 'Unit tests did not pass')
  const units = unit.testResults.flatMap(file => file.assertionResults)
  assert(units.length && units.every(t => t.status === 'passed'), 'A unit test was skipped or failed')
  const agent = [...agents.matchAll(/^test_(\w+) .*?\.\.\. ok$/gm)].map(m => m[1].replaceAll('_', ' '))
  assert.equal(agent.length, Number(agents.match(/^Ran (\d+) tests?/m)?.[1]), 'Agent results are incomplete')
  assert(agent.length && /^OK$/m.test(agents), 'Agent tests did not pass')
  assert(browser.length, 'No browser results')
  return [
    { name: 'Data and page logic', passed: units.map(t => t.fullName.trim()) },
    { name: 'Data update rules', passed: agent.map(name => name[0].toUpperCase() + name.slice(1)) },
    { name: 'In a real browser', passed: browser },
  ]
}

if (process.argv[1]?.endsWith('checks.mjs')) {
  const { GITHUB_SHA, GITHUB_RUN_ID, GITHUB_REPOSITORY } = process.env
  const groups = collect(read('test-results/unit.json'), readFileSync('test-results/agents.txt', 'utf8'), read('test-results/browser.json'))
  writeFileSync('dist/checks.json', JSON.stringify({
    commit: GITHUB_SHA ?? null,
    run: GITHUB_RUN_ID ? `https://github.com/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}` : null,
    finished: new Date().toISOString(), groups,
  }, null, 2) + '\n')
  console.log(groups.map(g => g.passed.length + ' ' + g.name).join(', '))
}
