import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addStone, stonesToday } from '../src/otto.js'

const memory = () => {
  const data = new Map()
  return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
}

test('stones count the reviews of the day and start again the next day', () => {
  const store = memory()
  const monday = new Date(2026, 11, 14, 9)
  assert.equal(stonesToday(store, monday), 0)
  addStone(store, monday)
  assert.equal(addStone(store, new Date(2026, 11, 14, 18)), 2)
  assert.equal(stonesToday(store, new Date(2026, 11, 15, 9)), 0)
})

test('a broken saved value counts as no stones', () => {
  const store = memory()
  store.setItem('otto-stones', '{oops')
  assert.equal(stonesToday(store), 0)
})
