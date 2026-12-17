import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stackBlocks } from '../src/blocks.js'

// stack A (root 10): layers 1–3, stack B (root 20): layers 1–2, and two single PRs; `at` is when the review was requested
const pr = (number, at, stack, size = 1) => ({ repo: 'o/r', number, at, size, stack })
const items = [
  pr(12, '2026-12-03', { root: 10, layer: 3 }, 50),
  pr(1, '2026-12-02'),
  pr(21, '2026-12-05', { root: 20, layer: 2 }, 5),
  pr(10, '2026-12-04', { root: 10, layer: 1 }, 1),
  pr(2, null),
  pr(20, '2026-12-01', { root: 20, layer: 1 }, 5),
  pr(11, '2026-12-06', { root: 10, layer: 2 }, 1),
]
const numbers = blocks => blocks.map(b => b.map(i => i.number))

test('stacks stay together lowest layer first, in search order without a sort', () => {
  assert.deepEqual(numbers(stackBlocks(items)), [[10, 11, 12], [1], [20, 21], [2]])
})

test('a stack sorts by its oldest or newest request, or by its total size', () => {
  const at = i => i.at
  assert.deepEqual(numbers(stackBlocks(items, at, 1)), [[20, 21], [1], [10, 11, 12], [2]])
  assert.deepEqual(numbers(stackBlocks(items, at, -1)), [[10, 11, 12], [20, 21], [1], [2]])
  assert.deepEqual(numbers(stackBlocks(items, i => i.size, 1, true)), [[1], [2], [20, 21], [10, 11, 12]])
})
