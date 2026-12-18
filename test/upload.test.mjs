import assert from 'node:assert/strict'
import { test } from 'node:test'
import { kindOf, markdownFor } from '../server/upload.mjs'

test('attachments take what GitHub takes, within its size limits', () => {
  assert.deepEqual(kindOf('Screen Shot.PNG', 1000), { type: 'image/png', limit: 10 * 1024 * 1024, video: false })
  assert.equal(kindOf('demo.mov', 50 * 1024 * 1024).video, true)
  assert.match(kindOf('big.jpg', 11 * 1024 * 1024).error, /larger than 10 MB/)
  assert.match(kindOf('notes.pdf', 10).error, /only images/)
  assert.match(kindOf('noext', 10).error, /only images/)
})

test('an image becomes markdown, a video a bare link GitHub turns into a player', () => {
  assert.equal(markdownFor('a [b].png', 'https://x/1', false), '![a b.png](https://x/1)')
  assert.equal(markdownFor('clip.mp4', 'https://x/2', true), 'https://x/2')
})
