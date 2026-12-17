import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanName } from '../server/names.mjs'

test('cleanName keeps the first line of the answer, without quotes, emoji or end punctuation', () => {
  assert.equal(cleanName('Use local icons  \nShow local icons\n'), 'Use local icons')
  assert.equal(cleanName('"Local icons."'), 'Local icons')
  assert.equal(cleanName('🍱 Local icons'), 'Local icons')
  assert.equal(cleanName('\n'), '')
  assert.equal(cleanName('x'.repeat(60)), '')
})
