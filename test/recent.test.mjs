import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyRecent, KEEP_FOR } from '../server/recent.mjs'

const item = (number, requestedAt = '2026-12-17T09:00:00Z') => ({
  repo: 'o/r',
  number,
  requested: ['me', 'ann'],
  requestedAt: { me: requestedAt, ann: requestedAt },
  reviews: [{ login: 'me', state: 'COMMENTED' }],
})
const inbox = items => ({
  viewer: { login: 'me' },
  sections: [
    { query: 'is:pr is:open review-requested:@me', count: items.length, items },
    { query: 'is:pr involves:@me', count: items.length, items },
  ],
})
const now = Date.parse('2026-12-17T10:00:00Z')

test('a PR you just reviewed leaves "Needs your review" and stops waiting on you', () => {
  const recent = new Map([['o/r#1', { reviewed: now - 1000, review: 'APPROVE' }]])
  const [needs, involves] = applyRecent(inbox([item(1), item(2)]), recent, now).sections
  assert.deepEqual(needs.items.map(i => i.number), [2])
  assert.equal(needs.count, 1)
  assert.deepEqual(involves.items[0], { repo: 'o/r', number: 1, requested: ['ann'], requestedAt: { ann: '2026-12-17T09:00:00Z' }, reviews: [{ login: 'me', state: 'APPROVED' }] })
  assert.equal(involves.items[1].requested.length, 2)
})

test('a review asked for again after yours, a merge, and the time limit', () => {
  const again = new Map([['o/r#1', { reviewed: now - 60_000, review: 'COMMENT' }]])
  assert.equal(applyRecent(inbox([item(1, '2026-12-17T09:59:30Z')]), again, now).sections[0].items.length, 1)

  const merged = new Map([['o/r#1', { closed: now - 1000 }]])
  const sections = applyRecent(inbox([item(1)]), merged, now).sections
  assert.deepEqual(sections.map(s => s.items.length), [0, 1])

  const old = new Map([['o/r#1', { reviewed: now - KEEP_FOR - 1 }]])
  assert.equal(applyRecent(inbox([item(1)]), old, now).sections[0].items.length, 1)
  assert.equal(old.size, 0)
})

test('a comment after your approval keeps you approved', () => {
  const approved = { ...item(1), reviews: [{ login: 'me', state: 'APPROVED' }] }
  const recent = new Map([['o/r#1', { reviewed: now - 1000, review: 'COMMENT' }]])
  assert.deepEqual(applyRecent(inbox([approved]), recent, now).sections[1].items[0].reviews, [{ login: 'me', state: 'APPROVED' }])
  recent.set('o/r#1', { reviewed: now - 1000, review: 'REQUEST_CHANGES' })
  assert.deepEqual(applyRecent(inbox([approved]), recent, now).sections[1].items[0].reviews, [{ login: 'me', state: 'CHANGES_REQUESTED' }])
})
