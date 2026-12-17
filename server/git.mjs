// One partial bare clone per repository (commits and trees, blobs load on demand) holds every PR the app showed.
// Diffs, file context, commits and versions are then local git calls, the same ones the graphite-stack review page runs.
import { existsSync } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { CACHE, run } from './github.mjs'

const MAX_BUFFER = 64 * 1024 * 1024
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
// git asks gh for the token, so private repositories work without a credential helper of the user's own
const AUTH = ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']

export const git = (dir, args, input) => run('git', ['-c', 'core.quotePath=false', ...AUTH, ...args], { cwd: dir, input, maxBuffer: MAX_BUFFER, okCodes: [0, 1] })

const cloning = new Map()

/** The repository's cache clone, cloned the first time (about 10 s for a large repo). */
export function repoDir(repo) {
  const dir = join(CACHE, 'repos', `${repo}.git`)
  if (existsSync(join(dir, 'HEAD'))) return Promise.resolve(dir)
  if (!cloning.has(repo)) cloning.set(repo, clone(repo, dir).finally(() => cloning.delete(repo)))
  return cloning.get(repo)
}

export const isCloned = repo => existsSync(join(CACHE, 'repos', `${repo}.git`, 'HEAD'))

async function clone(repo, dir) {
  const tmp = `${dir}.partial`
  await rm(tmp, { recursive: true, force: true })
  await mkdir(dirname(dir), { recursive: true })
  const cloned = await run('git', [...AUTH, 'clone', '--bare', '--single-branch', '--filter=blob:none', '--no-tags', `https://github.com/${repo}.git`, tmp], { maxBuffer: MAX_BUFFER })
  if (!cloned.ok) throw new Error(`Couldn't clone ${repo}: ${cloned.stderr.trim().split('\n').at(-1)}`)
  // reflogs of the PR refs are the PRs' version history
  await git(tmp, ['config', 'core.logAllRefUpdates', 'always'])
  await git(tmp, ['config', 'gc.reflogExpire', 'never'])
  await rename(tmp, dir)
  return dir
}

/** Points each ref at its sha, fetching the missing commits in one go. A moved ref gets a reflog entry. */
async function stale(dir, wants) {
  const valid = wants.filter(w => SHA.test(w.sha))
  const known = await Promise.all(valid.map(w => git(dir, ['rev-parse', '--verify', '--quiet', `${w.ref}^{commit}`])))
  return { valid, known, moved: valid.filter((w, i) => known[i].stdout.trim() !== w.sha) }
}

// one sync at a time per clone, as two moving the same ref at once would log one push as two versions; refs already in place never wait
const syncs = new Map()
export async function syncRefs(dir, wants) {
  if (!(await stale(dir, wants)).moved.length) return
  const next = (syncs.get(dir) ?? Promise.resolve()).then(() => syncNow(dir, wants))
  syncs.set(dir, next.catch(() => {}))
  return next
}

async function syncNow(dir, wants) {
  const { valid, known, moved } = await stale(dir, wants)
  if (!moved.length) return
  const present = await Promise.all(moved.map(w => git(dir, ['cat-file', '-e', `${w.sha}^{commit}`])))
  const missing = [...new Set(moved.filter((_, i) => present[i].code !== 0).map(w => w.sha))]
  if (missing.length) {
    const fetched = await git(dir, ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', 'origin', ...missing])
    if (fetched.code !== 0) throw new Error(`git fetch failed: ${fetched.stderr.trim().split('\n').at(-1)}`)
  }
  for (const w of moved) {
    const old = known[valid.indexOf(w)].stdout.trim()
    const kind = !old ? 'seen' : (await git(dir, ['merge-base', '--is-ancestor', old, w.sha])).code === 0 ? 'commit' : 'force-push'
    await git(dir, ['update-ref', '-m', kind, w.ref, w.sha])
  }
}

const refOf = (ctx, name) => ctx.rows.find(r => r.branch === name)?.ref

export async function diffFor(ctx, query) {
  const row = ctx.rows.find(r => r.branch === query.get('branch'))
  if (!row || row.isTrunk) return { error: 'Pick a PR of the stack.' }
  const parent = query.get('compare') === 'trunk' ? ctx.trunk : row.parent
  const parentRef = refOf(ctx, parent)
  if (!parentRef) return { error: `${row.branch} has no parent branch.` }
  const ws = query.get('ws') === '1' ? [] : ['-w']
  const base = (await git(ctx.dir, ['merge-base', parentRef, row.ref])).stdout.trim()
  if (!base) return { error: `${row.branch} and ${parent} share no history.` }
  const head = (await git(ctx.dir, ['rev-parse', row.ref])).stdout.trim()
  const diff = (await git(ctx.dir, ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M', ...ws, base, head])).stdout
  const log = await git(ctx.dir, ['log', '--no-color', '--format=%h%x1f%H%x1f%P%x1f%s%x1f%an%x1f%ct%x1f%b%x1e', `${base}..${head}`])
  const commits = log.stdout
    .split('\x1e')
    .map(entry => entry.replace(/^\n/, ''))
    .filter(Boolean)
    .map(entry => {
      const [sha, full, parents, subject, author, when, body = ''] = entry.split('\x1f')
      return { sha, full, parent: parents.split(' ')[0], subject, author, when: Number(when) * 1000, body: body.trim() }
    })
  const versions = await versionsOf(ctx.dir, row.ref, refOf(ctx, row.parent))
  return { branch: row.branch, parent, base, head, diff, versions, pending: '', commits, isCurrent: false, dirty: false, mode: 'committed', includeWorktree: false }
}

async function reflogOf(dir, ref) {
  const log = await git(dir, ['log', '-g', '--date=unix', '--format=%H%x1f%gd%x1f%gs', ref, '--'])
  return log.stdout
    .split('\n')
    .filter(Boolean)
    .map(line => {
      const [sha, selector, kind = ''] = line.split('\x1f')
      return { sha, time: Number(selector.match(/@\{(\d+)\}$/)?.[1] ?? 0), kind: kind.trim() }
    })
    .reverse()
}

// shortcut: versions are the pushes this app saw (its own reflog), not GitHub's full push history; read the PR timeline's force pushes if earlier ones matter
async function versionsOf(dir, ref, parentRef) {
  const parentLog = parentRef ? await reflogOf(dir, parentRef) : []
  const entries = (await reflogOf(dir, ref)).slice(-60).filter((v, i, all) => all[i - 1]?.sha !== v.sha)
  const versions = await Promise.all(
    entries.map(async v => {
      const parentThen = parentLog.findLast(p => p.time <= v.time)?.sha ?? parentRef
      const base = (await git(dir, ['merge-base', parentThen, v.sha])).stdout.trim() || (await git(dir, ['merge-base', parentRef, v.sha])).stdout.trim()
      return { ...v, base }
    }),
  )
  return versions.filter(v => v.base && v.base !== v.sha).map((v, i) => ({ ...v, number: i + 1 }))
}

export async function interdiffFor(ctx, query) {
  const [oldBase, old, newBase, next] = ['oldBase', 'old', 'newBase', 'new'].map(key => query.get(key) ?? '')
  if (![oldBase, old, newBase, next].every(sha => SHA.test(sha))) return { error: 'bad range' }
  const ws = query.get('ws') === '1' ? [] : ['-w']
  let from = old
  let conflict = false
  if (oldBase !== newBase) {
    const merged = await git(ctx.dir, ['merge-tree', '--write-tree', `--merge-base=${oldBase}`, newBase, old])
    const lines = merged.stdout.trim().split('\n')
    if (!merged.ok || !SHA.test(lines[0])) return { error: 'unavailable' }
    from = lines[0]
    conflict = lines.length > 1
  }
  const result = await git(ctx.dir, ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M', ...ws, from, next])
  return result.ok ? { diff: result.stdout, conflict, rebased: oldBase !== newBase } : { error: 'unavailable' }
}

const badPath = path => path.startsWith('/') || path.split('/').includes('..')

export async function changesFor(ctx, query) {
  const from = query.get('from') ?? ''
  const to = query.get('to') ?? ''
  const path = query.get('path') ?? ''
  if (!SHA.test(from) || !SHA.test(to)) return { error: 'bad range' }
  if (badPath(path)) return { error: 'bad path' }
  const ws = query.get('ws') === '1' ? [] : ['-w']
  const result = await git(ctx.dir, ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M', ...ws, from, to, ...(path ? ['--', path] : [])])
  return result.ok ? { diff: result.stdout } : { error: 'unavailable' }
}

export async function fileFor(ctx, query) {
  const row = ctx.rows.find(r => r.branch === query.get('branch'))
  const path = query.get('path') ?? ''
  if (!row || !path || badPath(path)) return { error: 'unknown file' }
  const ref = query.get('ref')
  if (ref && !/^[0-9a-f]{7,64}$/.test(ref)) return { error: 'unknown ref' }
  const shown = await git(ctx.dir, ['show', `${ref || row.ref}:${path}`])
  return shown.code === 0 ? { text: shown.stdout } : { error: 'unreadable' }
}

/** Lines GitHub takes review comments on: the PR's own diff with 3 lines of context, per path and side. */
export async function commentableLines(ctx, row, head = row.ref) {
  const parentRef = refOf(ctx, row.parent)
  const base = (await git(ctx.dir, ['merge-base', parentRef, head])).stdout.trim()
  const diff = (await git(ctx.dir, ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M', base, head])).stdout
  const ranges = new Map()
  let path
  let old
  let header = false
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) header = true
    if (header && line.startsWith('--- ')) old = line === '--- /dev/null' ? undefined : line.slice(6)
    if (header && line.startsWith('+++ ')) path = line === '+++ /dev/null' ? old : line.slice(6)
    if (line.startsWith('@@')) header = false
    const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line)
    if (!h || !path) continue
    const list = ranges.get(path) ?? []
    list.push({ old: [+h[1], +h[1] + (h[2] === undefined ? 1 : +h[2]) - 1], new: [+h[3], +h[3] + (h[4] === undefined ? 1 : +h[4]) - 1] })
    ranges.set(path, list)
  }
  return (path, side, start, end) => (ranges.get(path) ?? []).some(r => r[side][0] <= start && end <= r[side][1])
}
