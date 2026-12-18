import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linkKey, rememberSize, sizeOf } from '../src/media-size.js'

const memory = () => {
  const data = new Map()
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
}

test('a size is found again under a link with a new signature', () => {
  const store = memory()
  rememberSize(linkKey('https://private-user-images.githubusercontent.com/1/a.png?jwt=old'), 1200, 800, store)
  assert.deepEqual(sizeOf(linkKey('https://private-user-images.githubusercontent.com/1/a.png?jwt=new'), store), [1200, 800])
  assert.equal(sizeOf('other', store), null)
})

test('only the newest sizes are kept, and a broken entry counts as none', () => {
  const store = memory()
  for (let i = 0; i < 2005; i++) rememberSize(`k${i}`, 10, 10, store)
  assert.equal(sizeOf('k0', store), null)
  assert.deepEqual(sizeOf('k2004', store), [10, 10])
  store.setItem('media-sizes', '{oops')
  assert.equal(sizeOf('k2004', store), null)
})
