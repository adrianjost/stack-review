import assert from 'node:assert/strict'
import test from 'node:test'
import { since } from '../src/freshness.js'

test('since says how old a fetch is', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  assert.equal(since(now - 30_000, now), 'just now')
  assert.equal(since(now - 4 * 60_000, now), '4 min ago')
  assert.equal(since(now - 2 * 3600_000 - 60_000, now), '2 h ago')
  assert.match(since(now - 3 * 86400_000, now), /^on /)
})
