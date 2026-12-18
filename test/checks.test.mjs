import assert from 'node:assert/strict'
import test from 'node:test'
import { latestChecks, rollupState } from '../server/github.mjs'

test('a newer run of the same workflow check supersedes the cancelled one', () => {
  const checks = [
    { name: 'Test', state: 'fail', runId: 1, workflow: 'Test pull request' },
    { name: 'Test', state: 'pass', runId: 2, workflow: 'Test pull request' },
    { name: 'Review policy', state: 'pass' },
    { name: 'lint', state: 'pass', runId: 1, workflow: 'Other' },
  ]
  assert.deepEqual(latestChecks(checks).map(c => `${c.name}:${c.state}`), ['Test:pass', 'Review policy:pass', 'lint:pass'])
})

test('the rollup fails only on a check that still fails', () => {
  assert.equal(rollupState([{ state: 'pass' }, { state: 'skip' }]), 'SUCCESS')
  assert.equal(rollupState([{ state: 'pass' }, { state: 'pending' }]), 'PENDING')
  assert.equal(rollupState([{ state: 'pending' }, { state: 'fail' }]), 'FAILURE')
})
