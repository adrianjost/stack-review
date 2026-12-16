import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareVersions } from '../server/update.mjs'

test('versions compare numerically, not as text', () => {
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1)
  assert.equal(compareVersions('1.2', '1.2.0'), 0)
  assert.equal(compareVersions('1.2.3', '1.3.0'), -1)
})
