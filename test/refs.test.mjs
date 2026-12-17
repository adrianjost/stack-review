import assert from 'node:assert/strict'
import { test } from 'node:test'
import { refIcon } from '../server/github.mjs'

test('state icons of referenced PRs and issues match GitHub', () => {
  const pr = (state, isDraft = false) => refIcon({ __typename: 'PullRequest', state, isDraft })
  const issue = (state, stateReason) => refIcon({ __typename: 'Issue', state, stateReason })
  assert.deepEqual([pr('OPEN'), pr('OPEN', true), pr('MERGED'), pr('CLOSED'), pr('CLOSED', true)], ['open', 'draft', 'merged', 'closed', 'closed'])
  assert.deepEqual([issue('OPEN'), issue('CLOSED', 'COMPLETED'), issue('CLOSED', 'NOT_PLANNED')], ['issue-open', 'issue-closed', 'issue-skip'])
})
