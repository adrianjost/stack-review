import assert from 'node:assert/strict'
import { test } from 'node:test'
import { whatHappened } from '../server/activity.mjs'

const user = (login, extra = {}) => ({ __typename: 'User', login, avatarUrl: `https://avatars.githubusercontent.com/${login}`, ...extra })
const bot = login => ({ __typename: 'Bot', login })
const review = (who, state, at, body = '', inline = '') => ({ __typename: 'PullRequestReview', state, submittedAt: at, author: user(who), body, comments: { nodes: inline ? [{ body: inline }] : [] } })
const comment = (author, at, body) => ({ __typename: 'IssueComment', createdAt: at, author, body })

test('says who did what since the last read, strongest deed per person, own doings left out', () => {
  const what = whatHappened([
    comment(user('ana'), '2026-12-01T10:00:00Z', 'old, already read'),
    comment(user('me'), '2026-12-02T10:00:00Z', 'my own reply'),
    comment(user('ana'), '2026-12-02T11:00:00Z', 'looks good'),
    review('ana', 'APPROVED', '2026-12-02T12:00:00Z'),
    review('bo', 'COMMENTED', '2026-12-02T13:00:00Z', '', 'nit:   rename   this'),
  ], 'me', '2026-12-01T12:00:00Z')
  assert.equal(what.summary, 'ana approved · bo reviewed')
  assert.equal(what.quote, 'nit: rename this')
  assert.deepEqual(what.actors.map(a => a.login), ['ana', 'bo'])
})

test('bot chatter is left out, and a merge by a bot reads as just "Merged"', () => {
  const what = whatHappened([
    comment(bot('graphite-app'), '2026-12-02T10:00:00Z', 'Merge activity'),
    { __typename: 'MergedEvent', createdAt: '2026-12-02T11:00:00Z', actor: bot('afilio-ci') },
  ], 'me', null)
  assert.deepEqual(what, { actors: [], summary: 'Merged', quote: '' })
  assert.equal(whatHappened([comment(bot('graphite-app'), '2026-12-02T10:00:00Z', 'x')], 'me', null), undefined)
})

test('many people doing the same thing are counted', () => {
  const events = ['a', 'b', 'c', 'd'].map((who, i) => comment(user(who), `2026-12-02T1${i}:00:00Z`, `hi ${who}`))
  assert.equal(whatHappened(events, 'me', null).summary, 'a and 3 others commented')
  assert.equal(whatHappened(events, 'me', null).quote, 'hi d')
})
