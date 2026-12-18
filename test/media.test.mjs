import { test } from 'node:test'
import assert from 'node:assert/strict'
import { byteRange, mediaKey } from '../server/media.mjs'

test('a media link is cached under its address without the expiring signature', () => {
  assert.equal(mediaKey('https://private-user-images.githubusercontent.com/1/2-abc.png?jwt=one'), mediaKey('https://private-user-images.githubusercontent.com/1/2-abc.png?jwt=two'))
})

test('byte ranges for video playback', () => {
  assert.equal(byteRange(undefined, 100), null)
  assert.deepEqual(byteRange('bytes=0-1', 100), [0, 1])
  assert.deepEqual(byteRange('bytes=10-', 100), [10, 99])
  assert.deepEqual(byteRange('bytes=-20', 100), [80, 99])
  assert.deepEqual(byteRange('bytes=90-500', 100), [90, 99])
  assert.equal(byteRange('bytes=100-', 100), 'invalid')
  assert.equal(byteRange('bytes=5-2', 100), 'invalid')
  assert.equal(byteRange('items=0-1', 100), 'invalid')
})
