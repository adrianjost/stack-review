import assert from 'node:assert/strict'
import test from 'node:test'
import { changesFrom } from '../scripts/changelog.mjs'

test('release notes keep what users notice, oldest first', () => {
  const subjects = ['🔖 0.2.0', '✨ Add a mascot', '👷 Fix the release job', '🐛 Stop the flicker', '✅ Test it', 'Bump pnpm from 3.4.19 to 3.5.0 (#7)', '']
  assert.deepEqual(changesFrom(subjects), ['🐛 Stop the flicker', '✨ Add a mascot'])
})
