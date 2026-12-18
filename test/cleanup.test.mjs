import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { cleanUp, UNUSED } from '../server/cleanup.mjs'

test('what no page used for 7 days is removed, the rest stays', async () => {
  const cache = mkdtempSync(join(tmpdir(), 'stack-review-cleanup-'))
  const old = new Date(Date.now() - UNUSED - 3600_000)
  const sh = (dir, ...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' }).toString().trim()
  const clone = (repo, refs) => {
    const dir = join(cache, 'repos', `${repo}.git`)
    mkdirSync(dir, { recursive: true })
    sh(dir, 'init', '--bare', '--quiet')
    sh(dir, 'config', 'core.logAllRefUpdates', 'always')
    const commit = sh(dir, 'commit-tree', sh(dir, 'mktree'), '-m', 'x')
    for (const ref of refs) sh(dir, 'update-ref', ref, commit)
    return dir
  }
  mkdirSync(join(cache, 'state'))
  const state = (name, data, when) => {
    writeFileSync(join(cache, 'state', name), JSON.stringify(data))
    if (when) utimesSync(join(cache, 'state', name), when, when)
  }
  const shown = clone('o/shown', ['refs/heads/main', 'refs/pull/1/head', 'refs/pull/2/head', 'refs/pull/3/head'])
  state('stack_o_shown_1.json', { repo: 'o/shown', rows: [{ ref: 'refs/heads/main' }, { ref: 'refs/pull/1/head' }] })
  state('stack_o_shown_2.json', { repo: 'o/shown', rows: [{ ref: 'refs/pull/2/head' }] }, old)
  // #2 was last shown long ago, #3 is in no state but just moved (a stack still loading)
  utimesSync(join(shown, 'logs/refs/pull/2/head'), old, old)
  const gone = clone('o/gone', ['refs/pull/9/head'])
  utimesSync(join(gone, 'HEAD'), old, old)
  const fresh = clone('o/fresh', ['refs/pull/5/head'])
  mkdirSync(join(cache, 'media'))
  for (const [name, when] of [['stale', old], ['shown', null]]) {
    writeFileSync(join(cache, 'media', name), 'x')
    writeFileSync(join(cache, 'media', `${name}.type`), 'image/png')
    if (when) utimesSync(join(cache, 'media', name), when, when)
  }

  const removed = await cleanUp(cache)

  assert.deepEqual(removed, { states: 1, refs: 1, repos: ['o/gone'], media: 1 })
  assert.deepEqual(readdirSync(join(cache, 'media')).sort(), ['shown', 'shown.type'])
  assert.deepEqual(readdirSync(join(cache, 'state')), ['stack_o_shown_1.json'])
  assert.deepEqual(sh(shown, 'for-each-ref', '--format=%(refname)').split('\n'), ['refs/heads/main', 'refs/pull/1/head', 'refs/pull/3/head'])
  assert.deepEqual(readdirSync(join(cache, 'repos', 'o')).sort(), ['fresh.git', 'shown.git'])
  assert.equal(sh(fresh, 'for-each-ref', '--format=%(refname)'), 'refs/pull/5/head')
})
