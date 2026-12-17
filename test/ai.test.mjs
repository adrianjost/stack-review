import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { claudeState, signIn } from '../server/ai.mjs'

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
