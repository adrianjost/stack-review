import assert from 'node:assert/strict'
import { test } from 'node:test'
import { claimMerging, FILTERS, splitQuery } from '../server/filters.mjs'

const pr = (over = {}) => ({ author: 'me', requested: [], asked: [], reviews: [], openThreads: 0, reviewDecision: 'APPROVED', ...over })

test('fully approved needs every asked reviewer to approve; partially approved is the rest of the approved', () => {
  const full = pr({ asked: ['ann', 'bob'], reviews: [{ login: 'ann', state: 'APPROVED' }, { login: 'bob', state: 'APPROVED' }, { login: 'cat', state: 'COMMENTED' }, { login: 'me', state: 'COMMENTED' }] })
  const pending = pr({ requested: ['bob'], asked: ['ann', 'bob'], reviews: [{ login: 'ann', state: 'APPROVED' }] })
  const askedOnlyCommented = pr({ asked: ['ann', 'bob'], reviews: [{ login: 'ann', state: 'APPROVED' }, { login: 'bob', state: 'COMMENTED' }] })
  const none = pr({ reviewDecision: 'REVIEW_REQUIRED', reviews: [{ login: 'ann', state: 'COMMENTED' }] })
  assert.deepEqual([full, pending, askedOnlyCommented, none].map(FILTERS['fully-approved']), [true, false, false, false])
  assert.deepEqual([full, pending, askedOnlyCommented, none].map(FILTERS['partially-approved']), [false, true, true, false])
})

test('returned: changes requested, or approved with open threads', () => {
  assert.equal(FILTERS.returned(pr({ reviewDecision: 'CHANGES_REQUESTED' })), true)
  assert.equal(FILTERS.returned(pr({ reviews: [{ login: 'ann', state: 'APPROVED' }], openThreads: 2 })), true)
  assert.equal(FILTERS.returned(pr({ reviews: [{ login: 'ann', state: 'APPROVED' }] })), false)
  assert.equal(FILTERS.returned(pr({ reviewDecision: 'REVIEW_REQUIRED', openThreads: 3 })), false)
})

test('a fully approved PR with open comments is returned to you, not fully approved', () => {
  const withThreads = pr({ reviews: [{ login: 'ann', state: 'APPROVED' }], openThreads: 1 })
  assert.equal(FILTERS['fully-approved'](withThreads), false)
  assert.equal(FILTERS['partially-approved'](withThreads), false)
  assert.equal(FILTERS.returned(withThreads), true)
})

test('approvals count from the reviews when GitHub gives no review decision', () => {
  const approvedNoDecision = pr({ reviewDecision: '', reviews: [{ login: 'ann', state: 'APPROVED' }] })
  assert.equal(FILTERS['fully-approved'](approvedNoDecision), true)
  assert.equal(FILTERS.waiting(approvedNoDecision), false)
  assert.equal(FILTERS.waiting(pr({ reviewDecision: '', reviews: [{ login: 'ann', state: 'COMMENTED' }] })), true)
  assert.equal(FILTERS.waiting(pr({ reviewDecision: '', reviews: [{ login: 'ann', state: 'CHANGES_REQUESTED' }] })), false)
  assert.equal(FILTERS.returned(pr({ reviewDecision: '', reviews: [{ login: 'ann', state: 'CHANGES_REQUESTED' }] })), true)
})

test('a ready PR nobody was asked to review waits in Drafts, not for reviewers', () => {
  const unasked = pr({ reviewDecision: '', isDraft: false })
  const asked = pr({ reviewDecision: '', requested: ['ann'] })
  const draft = pr({ reviewDecision: '', isDraft: true, requested: ['ann'] })
  const ownComment = pr({ reviewDecision: '', reviews: [{ login: 'me', state: 'COMMENTED' }] })
  assert.deepEqual([unasked, asked, draft, ownComment].map(FILTERS.drafts), [true, false, true, true])
  assert.deepEqual([unasked, asked, ownComment].map(FILTERS.waiting), [false, true, false])
})

test('splitQuery takes app filters out of the GitHub query and refuses unknown ones', () => {
  const { search, filters } = splitQuery('is:pr app:fully-approved author:@me')
  assert.equal(search, 'is:pr author:@me')
  assert.equal(filters.length, 1)
  assert.throws(() => splitQuery('is:pr app:nope'), /app:nope/)
})

test('merging: required checks pass and no thread open; its PRs leave the other sections', () => {
  assert.equal(FILTERS.merging(pr({ requiredChecks: 'pass' })), true)
  assert.equal(FILTERS.merging(pr({ requiredChecks: 'pass', openThreads: 1 })), false)
  assert.equal(FILTERS.merging(pr({ requiredChecks: 'pending' })), false)
  assert.equal(FILTERS.merging(pr({})), false)
  const a = { repo: 'o/r', number: 1 }
  const b = { repo: 'o/r', number: 2 }
  const [merging, approved, other] = claimMerging([
    { query: 'is:pr app:merging', items: [a], count: 1 },
    { query: 'is:pr app:fully-approved', items: [a, b], count: 2 },
    { query: 'is:pr', items: [b], count: 7 },
  ])
  assert.deepEqual([merging.items, approved.items, approved.count, other.count], [[a], [b], 1, 7])
})
