import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanName, plainTitle } from '../server/names.mjs'

test('cleanName keeps the first line of the answer, without quotes, emoji or end punctuation', () => {
  assert.equal(cleanName('Use local icons  \nShow local icons\n'), 'Use local icons')
  assert.equal(cleanName('"Local icons."'), 'Local icons')
  assert.equal(cleanName('🍱 Local icons'), 'Local icons')
  assert.equal(cleanName('\n'), '')
  assert.equal(cleanName('x'.repeat(60)), '')
})

test('plainTitle drops emoji, so the model sees only words', () => {
  assert.equal(plainTitle('🍱 Use local icons in CardLink'), 'Use local icons in CardLink')
  assert.equal(plainTitle('♻️Show local icons 👍🏽 now'), 'Show local icons now')
  assert.equal(plainTitle('Add v2 #12'), 'Add v2 #12')
})
