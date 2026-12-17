import assert from 'node:assert/strict'
import test from 'node:test'
import { layoutStack, stackPosition } from '../server/stack.mjs'

const pr = (number, head, base, isCrossRepository = false) => ({ number, headRefName: head, baseRefName: base, isCrossRepository })

// main ← a(1) ← b(2) ← c(3), b also has a side branch d(4); a fork PR named "a" must not join; 5 stands alone
const prs = [pr(1, 'a', 'main'), pr(2, 'b', 'a'), pr(3, 'c', 'b'), pr(4, 'd', 'b'), pr(6, 'a', 'main', true), pr(5, 'e', 'main'), pr(7, 'f', 'a', true)]

test('position counts layers from trunk and the whole stack', () => {
  assert.deepEqual(stackPosition(prs, 1), { layer: 1, size: 5, root: 1, order: 0 })
  assert.deepEqual(stackPosition(prs, 3), { layer: 3, size: 5, root: 1, order: 4 })
  assert.deepEqual(stackPosition(prs, 4), { layer: 3, size: 5, root: 1, order: 3 })
  assert.equal(stackPosition(prs, 5), undefined)
  assert.equal(stackPosition(prs, 6), undefined, 'a fork PR is never a parent, nor stacked on a same-named branch')
})

test('a fork PR targeting a stack branch sits on it', () => {
  assert.deepEqual(stackPosition(prs, 7), { layer: 2, size: 5, root: 1, order: 1 })
})

test('layout lists the stack top to bottom with trunk last, side branches one column right', () => {
  const { rows, columns, trunk } = layoutStack(prs, 2)
  assert.equal(trunk, 'main')
  assert.deepEqual(
    rows.map(r => r.pr?.number ?? r.trunk),
    [3, 4, 2, 7, 1, 'main'],
  )
  assert.equal(columns, 2)
  assert.equal(rows.find(r => r.pr?.number === 4).lane.col, 1)
  assert.deepEqual(rows.find(r => r.pr?.number === 2).lane.corners, [1])
  assert.equal(rows.find(r => r.pr?.number === 2).parent, 'a')
})

test('a cycle of bases does not hang', () => {
  const loop = [pr(1, 'x', 'y'), pr(2, 'y', 'x')]
  assert.ok(layoutStack(loop, 1).rows.length >= 2)
  assert.ok(stackPosition(loop, 1))
})

test('a tree is ordered bottom-up one branch at a time', () => {
  // a ← b ← c ← d, and a side branch b ← x ← y
  const tree = [pr(1, 'a', 'main'), pr(2, 'b', 'a'), pr(3, 'c', 'b'), pr(4, 'd', 'c'), pr(8, 'x', 'b'), pr(9, 'y', 'x')]
  const order = tree.map(p => [p.number, stackPosition(tree, p.number).order]).sort((a, b) => a[1] - b[1])
  assert.deepEqual(order.map(([n]) => n), [1, 2, 8, 9, 3, 4])
})
