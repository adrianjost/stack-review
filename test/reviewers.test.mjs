import assert from 'node:assert/strict'
import test from 'node:test'
import { reviewersOf, setReviewers } from '../server/github.mjs'

test('a requested team carries org/team, the name GitHub takes to remove the request', () => {
  const pr = {
    reviewRequests: { nodes: [{ requestedReviewer: { login: 'ann', avatarUrl: 'a' } }, { requestedReviewer: { name: 'Frontend', combinedSlug: 'acme/frontend', avatarUrl: 't' } }] },
    latestOpinionatedReviews: { nodes: [] },
    latestReviews: { nodes: [{ author: { login: 'bob', avatarUrl: 'b' }, state: 'APPROVED' }] },
  }
  assert.deepEqual(
    reviewersOf(pr).map(r => [r.name, r.id, r.state]),
    [
      ['ann', 'ann', 'REQUESTED'],
      ['Frontend', 'acme/frontend', 'REQUESTED'],
      ['bob', undefined, 'APPROVED'],
    ],
  )
})

test('a reviewer id that is not a login or org/team is refused, not silently skipped', () => {
  assert.equal(setReviewers('o/r', 1, [], ['--admin']).ok, false)
  assert.equal(setReviewers('o/r', 1, [], ['a,b']).ok, false)
  assert.equal(setReviewers('o/r', 1, [], []).ok, true)
})
