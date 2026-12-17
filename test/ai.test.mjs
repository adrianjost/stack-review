import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { claudeState, commentsForPrompt, parseNotes, signIn } from '../server/ai.mjs'

// a stand-in `claude` that talks like Claude Code's sign-in: status from a file, login takes a pasted code
const bin = mkdtempSync(join(tmpdir(), 'stack-review-ai-'))
writeFileSync(
  join(bin, 'claude'),
  `#!/bin/sh
if [ "$2" = status ]; then [ -e "${bin}/in" ] && echo '{"loggedIn": true}' || echo '{"loggedIn": false}'; exit 0; fi
echo "Opening browser to sign in…"
echo "If the browser didn't open, visit: https://claude.com/cai/oauth/authorize?code=true&state=abc"
printf "Paste code here if prompted > "
read code
[ "$code" = GOOD ] && touch "${bin}/in" && echo "Login successful." && exit 0
echo "OAuth error: Invalid code."; exit 1
`,
)
chmodSync(join(bin, 'claude'), 0o755)
const path = process.env.PATH
const withPath = async (value, fn) => {
  process.env.PATH = value
  try {
    return await fn()
  } finally {
    process.env.PATH = path
  }
}

test('setup state: missing, signed out, then signed in with a pasted code', async () => {
  assert.equal(await withPath('/nonexistent', claudeState), 'missing')
  await withPath(`${bin}:${path}`, async () => {
    assert.equal(await claudeState(), 'signed-out')

    const urls = []
    const wrong = signIn(url => urls.push(url))
    await new Promise(resolve => setTimeout(resolve, 300))
    wrong.code('BAD')
    assert.deepEqual(await wrong.done, { error: 'OAuth error: Invalid code.' })
    assert.deepEqual(urls, ['https://claude.com/cai/oauth/authorize?code=true&state=abc'])

    const right = signIn(() => {})
    right.code('GOOD')
    assert.deepEqual(await right.done, {})
    assert.equal(await claudeState(), 'ready')
  })
})

test('a cancelled sign-in is no error', async () => {
  await withPath(`${bin}:${path}`, async () => {
    const run = signIn(() => {})
    run.stop()
    assert.deepEqual(await run.done, {})
  })
})

test('the PR comments go to Claude once, and later only new ones', () => {
  const pr = {
    timeline: [
      { id: 'c1', kind: 'issue-comment', author: 'vomira', createdAt: '2026-12-17T10:00:00Z', body: 'Stacked on #32700.' },
      { id: 'r1', kind: 'review', state: 'APPROVED', author: 'adrianjost', createdAt: '2026-12-17T11:00:00Z', body: '' },
    ],
    threads: [{ path: 'a.vue', line: 9, start: 7, side: 'new', resolved: true, comments: [{ id: 't1', author: 'adrianjost', createdAt: '2026-12-17T10:30:00Z', body: 'Why a grid?\nAnd not flex?' }] }],
  }
  const first = commentsForPrompt(pr, new Set())
  assert.deepEqual(first.ids, ['c1', 'r1', 't1'])
  assert.match(first.text, /^The comments on the PR so far/)
  assert.match(first.text, /@vomira, 2026-12-17T10:00:00Z: Stacked on #32700\./)
  assert.match(first.text, /@adrianjost approved, 2026-12-17T11:00:00Z\n/)
  assert.match(first.text, /On `a\.vue` lines 7–9 \(resolved\), @adrianjost, .*: Why a grid\?\n {4}And not flex\?/)
  assert.deepEqual(commentsForPrompt(pr, new Set(first.ids)), { text: '', ids: [] })
  pr.threads[0].comments.push({ id: 't2', author: 'vomira', createdAt: '2026-12-17T12:00:00Z', body: 'Columns line up.' })
  const later = commentsForPrompt(pr, new Set(first.ids))
  assert.deepEqual(later.ids, ['t2'])
  assert.match(later.text, /^New comments on the PR since your last answer:\n- On `a\.vue` lines 7–9 \(resolved\), @vomira/)
})

test("Claude's notes come out of the answer, and an unfinished one is cut off while it streams", () => {
  const answer = 'Two things.\n\n~~~note ./src/a.vue:9-7\nWhy a grid?\n```css\ndisplay: flex;\n```\n~~~\n\nAnd:\n~~~note src/b scss/c.scss:4\nUnused.\n~~~\nThat is all.'
  assert.deepEqual(parseNotes(answer), {
    text: 'Two things.\n\nAnd:\n\nThat is all.',
    notes: [
      { path: 'src/a.vue', start: 7, line: 9, body: 'Why a grid?\n```css\ndisplay: flex;\n```' },
      { path: 'src/b scss/c.scss', start: 4, line: 4, body: 'Unused.' },
    ],
  })
  assert.equal(parseNotes('Look:\n~~~note src/a.vue:3\nHalf a no').text, 'Look:')
  assert.equal(parseNotes('Look:\n~~~not').text, 'Look:')
  assert.equal(parseNotes('About 3 ~ 4').text, 'About 3 ~ 4')
})
