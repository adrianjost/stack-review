// The local review server: GitHub data through `gh`, diffs from a cache clone, served to the inbox and review pages.
// Every answer comes from the last known state at once (also after a restart, from disk) while a refresh runs behind it.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyRecent } from './recent.mjs'
import { askClaude, checkout, claudeState, commentsForPrompt, diffForPrompt, inLane, installClaude, parseNotes, signIn } from './ai.mjs'
import { cleanUp } from './cleanup.mjs'
import { definitionFor, openInEditor } from './definition.mjs'
import { claimMerging } from './filters.mjs'
import { byteRange, media } from './media.mjs'
import { stackName } from './names.mjs'
import { upload } from './upload.mjs'
import { changesFor, commentableLines, diffFor, fileFor, interdiffFor, isCloned, repoDir, syncRefs } from './git.mjs'
import * as gh from './github.mjs'
import { APP, CACHE } from './github.mjs'
import { laneSvg, layoutStack, prColor, stackPosition } from './stack.mjs'
import { checkForUpdate, compareVersions, installUpdate, VERSION } from './update.mjs'

export const PORT = Number(process.env.STACK_REVIEW_PORT) || 7783
const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const STATIC = {
  '/': ['inbox.html', 'text/html'],
  '/review': ['review.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/app.css': ['app.css', 'text/css'],
  '/inbox.js': ['inbox.js', 'text/javascript'],
  '/inbox.css': ['inbox.css', 'text/css'],
  '/badge.svg': ['badge.svg', 'image/svg+xml'],
  '/mermaid.js': ['mermaid.js', 'text/javascript'],
  ...Object.fromEntries(['hello', 'nap', 'celebrate', 'reviewing', 'gift', 'confused'].map(p => [`/otto/${p}.png`, [`otto/${p}.png`, 'image/png']])),
}
const REPO = /^[\w.-]+\/[\w.-]+$/
const GENERATED =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|go\.sum|poetry\.lock|composer\.lock|Gemfile\.lock)$|\.gen(\.[^/]*)?$|\.min\.(js|css)$|\.snap$|(^|\/)(generated|__generated__|insurance-tables)\//

for (const dir of [APP, join(CACHE, 'state')]) mkdirSync(dir, { recursive: true })

const tokenFile = join(APP, 'token')
// a token from an earlier run means the app was there before this version
const installedBefore = existsSync(tokenFile)
if (!existsSync(tokenFile)) writeFileSync(tokenFile, randomBytes(32).toString('hex'), { mode: 0o600 })
const token = readFileSync(tokenFile, 'utf8').trim()
const tokenBytes = Buffer.from(token)
const hasToken = value => {
  const given = Buffer.from(String(value ?? ''))
  return given.length === tokenBytes.length && timingSafeEqual(given, tokenBytes)
}

/* what's new */

const seenFile = join(APP, 'seen-version')

/** The releases since the version whose notes were last shown (all of them with `all`); a fresh install has none to show. */
async function whatsNew(all) {
  const releases = await readFile(join(DIST, 'changelog.json'), 'utf8').then(JSON.parse, () => [])
  const mine = releases.filter(r => compareVersions(r.version, VERSION) <= 0)
  let seen = await readFile(seenFile, 'utf8').then(s => s.trim(), () => '')
  if (!seen && !installedBefore) await writeFile(seenFile, (seen = VERSION))
  // updated from a version before this file existed: show this release only
  seen ||= mine[1]?.version ?? '0'
  return { version: VERSION, seen, releases: all ? mine : mine.filter(r => compareVersions(r.version, seen) > 0) }
}

/* settings */

const DEFAULT_SECTIONS = [
  { title: 'Needs your review', query: 'is:pr is:open review-requested:@me archived:false sort:updated-desc', prefetch: true },
  // app: filters run on GitHub's results, for what its search can't say (see server/filters.mjs)
  { title: 'Merging', query: 'is:pr is:open author:@me draft:false label:"merge when ready" archived:false sort:updated-desc app:merging' },
  { title: 'Returned to you', query: 'is:pr is:open author:@me draft:false archived:false sort:updated-desc app:returned' },
  // not review:approved: GitHub's search sees no approval on a branch that requires none, so the reviews decide (app:)
  { title: 'Fully approved', query: 'is:pr is:open author:@me draft:false archived:false sort:updated-desc app:fully-approved' },
  { title: 'Partially approved', query: 'is:pr is:open author:@me draft:false archived:false sort:updated-desc app:partially-approved' },
  { title: 'Waiting for reviewers', query: 'is:pr is:open author:@me draft:false archived:false sort:updated-desc app:waiting' },
  { title: 'Drafts', query: 'is:pr is:open author:@me archived:false sort:updated-desc app:drafts' },
  { title: 'Recently merged', query: 'is:pr author:@me is:merged sort:updated-desc', lazy: true, showCount: false },
]
const configFile = join(APP, 'config.json')
const readJson = file => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}
let config = { sections: DEFAULT_SECTIONS, ...readJson(configFile) }

function cleanSections(list) {
  if (!Array.isArray(list)) return undefined
  const sections = list
    .map(s => ({
      title: String(s?.title ?? '').trim().slice(0, 80),
      query: String(s?.query ?? '').trim().slice(0, 500),
      prefetch: !!s?.prefetch,
      // searched only while a window has it expanded
      lazy: !!s?.lazy,
      // how many PRs it has, in its header and the sidebar
      showCount: s?.showCount !== false,
    }))
    .filter(s => s.title && s.query)
    .slice(0, 12)
  return sections.length ? sections : undefined
}

/* versioned resources: answer at once, refresh behind, wake long polls on change */

const resources = new Map()
const stateFile = key => join(CACHE, 'state', `${key.replace(/[^\w.-]+/g, '_')}.json`)

function resource(key, build, maxAge) {
  let r = resources.get(key)
  if (!r) {
    const saved = readJson(stateFile(key))
    r = { key, build, maxAge, version: saved ? 1 : 0, data: saved ?? null, at: 0, refreshing: null, waiters: [] }
    resources.set(key, r)
  }
  return r
}

function publish(r, data, persist = true) {
  r.data = data
  r.version++
  for (const wake of r.waiters.splice(0)) wake()
  if (persist) writeFile(stateFile(r.key), JSON.stringify(data)).catch(() => {})
}

function refresh(r) {
  r.refreshing ??= (async () => {
    let data
    let ok = true
    try {
      // partial: a first part to show while the rest still loads
      data = await r.build(note => publish(r, { ...r.data, preparing: note }, false), r.data, part => publish(r, part, false))
    } catch (error) {
      const problem = await gh.checkTools()
      data = { ...r.data, preparing: undefined, error: problem?.message ?? String(error.message ?? error), fix: problem?.fix }
      ok = false
    }
    // cleared before publishing, so the update that ends the refresh says so
    r.at = Date.now()
    r.refreshing = null
    publish(r, data, ok)
  })()
  return r.refreshing
}

function waitFor(list, ms) {
  return new Promise(resolve => {
    const wake = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      list.splice(list.indexOf(wake) >>> 0, 1)
      resolve()
    }, ms)
    list.push(wake)
  })
}

async function serve(r, since, force) {
  if (force || (!r.refreshing && Date.now() - r.at > r.maxAge)) refresh(r)
  if (r.version === since) await waitFor(r.waiters, 25_000)
  return { ...r.data, version: r.version, refreshing: !!r.refreshing }
}

/* open PRs per repo, for stack detection */

const openLists = new Map()
async function openPrs(repo, maxAge) {
  const hit = openLists.get(repo)
  if (hit && Date.now() - hit.at < maxAge) return hit.list
  const list = await gh.openPrs(repo)
  openLists.set(repo, { at: Date.now(), list })
  return list
}

// a stack's PRs, fetched for one of them, serve its other PRs for 30 s: the next PR opens at once, and preloading several PRs of one stack fetches it once
const recentStacks = new Map()
function stackDetails(repo, numbers, onProgress) {
  const key = `${repo}:${[...numbers].sort((a, b) => a - b)}`
  for (const [k, hit] of recentStacks) if (Date.now() - hit.at > 30_000) recentStacks.delete(k)
  if (recentStacks.has(key)) return recentStacks.get(key).result
  // the promise is kept, so builds that start while it loads share it too
  const result = gh.stackPrs(repo, numbers, onProgress)
  recentStacks.set(key, { at: Date.now(), result })
  result.catch(() => recentStacks.delete(key))
  return result
}

/* inbox */

const inbox = resource('inbox', buildInbox, 60_000)

// what you just did in the app, applied to the inbox at once and to every fetch until GitHub's search shows it too
const recent = new Map()
function didOn(repo, number, what) {
  const key = `${repo}#${number}`
  recent.set(key, { ...recent.get(key), ...what })
  if (inbox.data) publish(inbox, applyRecent(inbox.data, recent))
}

// lazy sections a window has expanded, by query, with when a window last said so: each window renews them as it polls,
// so one stays searched while any window has it open, and drops out a while after the last one closed or went away
const openLazy = new Map()
const LEASE = 2 * 60_000
const isOpen = query => Date.now() - (openLazy.get(query) ?? 0) < LEASE
const loadingSections = new Set()

async function buildInbox() {
  const wanted = config.sections.filter(s => !s.lazy || isOpen(s.query))
  const found = wanted.length ? await gh.searchSections(wanted) : { viewer: undefined, sections: [] }
  const viewer = found.viewer
  const before = new Map((inbox.data?.sections ?? []).map(s => [s.query, s]))
  const sections = config.sections.map(s => found.sections.find(f => f.query === s.query) ?? { ...s, items: [], count: 0, unloaded: true })
  // a section that failed (often a network blip after the Mac wakes) keeps its last known PRs under the warning
  for (const s of sections) if (s.error && before.has(s.query)) Object.assign(s, { items: before.get(s.query).items, count: before.get(s.query).count })
  const repos = [...new Set(sections.flatMap(s => s.items.map(i => i.repo)))]
  const lists = new Map(await Promise.all(repos.map(async repo => [repo, await openPrs(repo, 60_000).catch(() => [])])))
  for (const item of sections.flatMap(s => s.items)) item.stack = stackPosition(lists.get(item.repo) ?? [], item.number)
  const activity = await gh.activity(viewer?.login ?? inbox.data?.viewer?.login).catch(error => ({ error: error.message }))
  // a lazy section opened while this ran was loaded on its own (this search left it out): keep that
  for (const [i, s] of sections.entries()) {
    const now = s.unloaded && isOpen(s.query) && inbox.data?.sections?.find(n => n.query === s.query)
    if (now && !now.unloaded) sections[i] = now
  }
  prefetch(sections.filter(s => s.prefetch).flatMap(s => s.items))
  const data = { viewer: viewer ?? inbox.data?.viewer, activityAt: config.activityAt ?? 1, sections: claimMerging(sections), activity: Array.isArray(activity) ? activity : (inbox.data?.activity ?? []), activityError: activity.error, at: Date.now() }
  return applyRecent(data, recent)
}

/** Searches one lazy section just opened and puts it into the inbox, without waiting for a full refresh. */
async function loadSection(query) {
  const section = config.sections.find(s => s.query === query)
  const put = found => {
    if (!isOpen(query) || !inbox.data?.sections) return
    publish(inbox, applyRecent({ ...inbox.data, sections: claimMerging(inbox.data.sections.map(s => (s.query === query ? { ...found, unloaded: false } : s))) }, recent))
  }
  // GitHub takes seconds for 50 PRs with their reviews: the first 10 show first, with only the stacks already known
  const search = async (first, fetchLists) => {
    const [found] = (await gh.searchSections([section], first)).sections
    const repos = [...new Set(found.items.map(i => i.repo))]
    const lists = new Map(await Promise.all(repos.map(async repo => [repo, fetchLists ? await openPrs(repo, 60_000).catch(() => []) : (openLists.get(repo)?.list ?? [])])))
    for (const item of found.items) item.stack = stackPosition(lists.get(item.repo) ?? [], item.number)
    return found
  }
  let done = false
  try {
    const all = search(50, true).finally(() => (done = true))
    const some = await search(10, false).catch(() => undefined)
    if (some && !done) put(some)
    put(await all)
  } catch (error) {
    // shown as the section's warning; the next full refresh tries again
    put({ ...section, items: [], count: 0, error: error.message })
  } finally {
    loadingSections.delete(query)
  }
}

// opening a PR from the inbox should find its stack, refs and blobs already local, for every layer of its stack
async function warm(repo, number) {
  const r = stack(repo, number)
  if (r.refreshing || Date.now() - r.at < 5 * 60_000) return
  await refresh(r)
  const ctx = contextOf(r)
  for (const row of ctx?.rows.filter(x => x.pr) ?? []) await diffFor(ctx, new URLSearchParams({ branch: row.branch }))
}

let prefetching = false
async function prefetch(items) {
  if (prefetching) return
  prefetching = true
  try {
    for (const item of items.filter(i => i.state === 'OPEN').slice(0, 20)) await warm(item.repo, item.number)
  } catch (error) {
    console.error(`prefetch: ${error.message}`)
  } finally {
    prefetching = false
  }
}

/* one stack */

const stack = (repo, number) => resource(`stack:${repo}#${number}`, (note, shown, partial) => buildStack(repo, number, note, shown, partial), 30_000)

function contextOf(r) {
  const [, repo] = r.key.match(/^stack:(.+)#\d+$/) ?? []
  return r.data?.rows?.length ? { dir: join(CACHE, 'repos', `${repo}.git`), rows: r.data.rows, trunk: r.data.trunk } : undefined
}

const branchOf = pr => (pr.isCrossRepository ? `${pr.headRepositoryOwner?.login ?? 'fork'}:${pr.headRefName}` : pr.headRefName)

/** The sidebar's rows; a PR without details yet stands in with what the open-PR list knows, marked partial. */
function stackRows(repo, number, layout, details, list = []) {
  const trunkRef = `refs/heads/${layout.trunk}`
  return layout.rows.flatMap(({ pr: found, parent, lane, trunk }) => {
    if (!found) return [{ branch: trunk, ref: trunkRef, isTrunk: true, lane: laneSvg(lane, layout.columns) }]
    const pr = details.get(found.number)
    const lite = !pr && list.find(p => p.number === found.number)
    if (lite)
      return {
        branch: branchOf(lite),
        parent,
        ref: `refs/pull/${lite.number}/head`,
        isTrunk: false,
        isCurrent: false,
        lane: laneSvg(lane, layout.columns, prColor({ state: 'OPEN', isDraft: lite.isDraft })),
        diff: { added: lite.additions, removed: lite.deletions },
        pr: {
          partial: true,
          number: lite.number,
          title: lite.title,
          url: `https://github.com/${repo}/pull/${lite.number}`,
          graphiteUrl: `https://app.graphite.com/github/pr/${repo}/${lite.number}`,
          state: 'OPEN',
          isDraft: lite.isDraft,
          head: lite.headRefOid,
          author: lite.author?.login,
          reviewDecision: '',
          labels: [],
          reviewers: [],
          body: '',
          bodyHtml: '',
          threads: [],
          timeline: [],
          checks: [],
          viewed: [],
          can: {},
        },
      }
    if (!pr) return []
    return {
      branch: branchOf(pr),
      parent,
      ref: `refs/pull/${pr.number}/head`,
      isTrunk: false,
      isCurrent: pr.number === number,
      lane: laneSvg(lane, layout.columns, prColor(pr), pr.number === number),
      diff: { added: pr.additions, removed: pr.deletions },
      pr: {
        id: pr.id,
        number: pr.number,
        title: pr.title,
        url: pr.url,
        graphiteUrl: `https://app.graphite.com/github/pr/${repo}/${pr.number}`,
        state: pr.state,
        isDraft: pr.isDraft,
        head: pr.headRefOid,
        reviewDecision: pr.reviewDecision ?? '',
        author: pr.author?.login,
        authorAvatar: pr.author?.avatarUrl,
        viewerDidAuthor: pr.viewerDidAuthor,
        labels: pr.labels.nodes,
        reviewers: gh.reviewersOf(pr),
        body: pr.body,
        bodyHtml: pr.bodyHTML ?? '',
        threads: pr.reviewThreads.nodes.map(gh.toThread),
        ...gh.prExtras(pr),
      },
    }
  })
}

async function buildStack(repo, number, note, shown, partial) {
  // step by step only while the page has nothing to show: refreshes of a shown PR stay quiet
  let progress = shown?.rows?.length ? () => {} : note
  progress(`Loading #${number} from GitHub…`)
  // first visit: the PR you opened shows once its own details and commits are here; the open-PR list and the rest of its stack follow behind it
  const first = shown?.rows?.length ? null : stackDetails(repo, [number]).catch(() => null)
  const listing = openPrs(repo, 20_000)
  // awaited below; this only keeps a failure while the first part loads from crashing the server
  listing.catch(() => {})
  const viewed = (await first)?.prs[0]
  if (viewed) {
    // the last known list places it in its stack, however old; without one it shows alone on its base branch
    const known = (openLists.get(repo)?.list ?? []).filter(p => p.number !== number)
    const early = layoutStack([...known, viewed], number)
    const rows = stackRows(repo, number, early, new Map([[number, viewed]]), known)
    const at = rows.find(r => r.isCurrent)
    const below = rows.find(r => r.branch === at.parent)
    if (!isCloned(repo)) note(`Setting up a local copy of ${repo}. This happens once per repository and takes a moment.`)
    // the base branch's live tip, as GitHub diffs
    await syncRefs(await repoDir(repo), [{ ref: at.ref, sha: viewed.headRefOid }, ...(below ? [{ ref: below.ref, sha: viewed.baseRef?.target?.oid ?? viewed.baseRefOid }] : [])])
    const { viewer, merge } = await first
    partial({ repo, number, viewer, trunk: early.trunk, merge, generated: GENERATED.source, rows, at: Date.now() })
    progress = () => {}
  }
  const shownEarly = viewed && (await first)
  let list = await listing
  if (!list.some(p => p.number === number)) {
    // merged or closed: shown with whatever open PRs still sit on it
    const { prs } = (await first) ?? (await stackDetails(repo, [number]))
    if (!prs[0]) throw new Error(`PR #${number} was not found in ${repo}.`)
    list = [...list, prs[0]]
  }
  const layout = layoutStack(list, number)
  const numbers = layout.rows.filter(r => r.pr).map(r => r.pr.number)
  // the whole stack is drawn once the list is here; its other PRs fill in when their details follow
  if (shownEarly && numbers.length > 1)
    partial({ repo, number, viewer: shownEarly.viewer, trunk: layout.trunk, merge: shownEarly.merge, generated: GENERATED.source, rows: stackRows(repo, number, layout, new Map([[number, viewed]]), list), at: Date.now() })
  const loading = done => (numbers.length > 1 ? `Loading the ${numbers.length} PRs of this stack from GitHub: ${done} done…` : 'Loading this PR from GitHub…')
  progress(loading(0))
  const { viewer, prs, merge } = await stackDetails(repo, numbers, done => progress(loading(done)))
  const details = new Map(prs.map(pr => [pr.number, pr]))
  const root = details.get(layout.rows.at(-2).pr.number)
  const trunkRef = `refs/heads/${layout.trunk}`
  if (!isCloned(repo)) note(`Setting up a local copy of ${repo}. This happens once per repository and takes a moment.`)
  const dir = await repoDir(repo)
  progress('Fetching the commits of this stack…')
  await syncRefs(dir, [
    ...prs.map(pr => ({ ref: `refs/pull/${pr.number}/head`, sha: pr.headRefOid })),
    // the trunk's live tip, as GitHub diffs: baseRefOid is per PR and often days old, and one stale value moved the shared trunk back under other stacks
    ...(root ? [{ ref: trunkRef, sha: root.baseRef?.target?.oid ?? root.baseRefOid }] : []),
  ])
  return { repo, number, viewer, trunk: layout.trunk, merge, generated: GENERATED.source, rows: stackRows(repo, number, layout, details), at: Date.now() }
}

/* actions from the review page */

// a repo's labels and people: answered at once from memory or disk, refreshed in the background after 10 minutes
async function repoList(kind, repo, load) {
  const r = resource(`${kind}:${repo}`, async () => {
    const result = await load()
    if (!result.ok) throw new Error(result.message)
    return { items: result.data }
  }, 10 * 60_000)
  if (!r.refreshing && Date.now() - r.at > r.maxAge) refresh(r)
  if (!r.data?.items) await r.refreshing
  return r.data?.items ? { ok: true, data: r.data.items } : { ok: false, message: r.data?.error ?? 'GitHub did not answer.' }
}

async function act(r, body) {
  const ctx = contextOf(r)
  const [, repo] = r.key.match(/^stack:(.+)#\d+$/)
  const number = Number(body.number)
  const prOf = n => ctx?.rows.find(x => x.pr?.number === n)?.pr
  const changes = async result => {
    if (!result.ok) return result
    // fetched again, not from the stack's shared copy; a refresh already running started before the action, so another follows it
    recentStacks.clear()
    if (r.refreshing) r.refreshing.then(() => refresh(r))
    else refresh(r)
    // the inbox reloads as soon as it is looked at, so a reviewed PR leaves "Needs your review"
    inbox.at = 0
    return result
  }
  switch (body.type) {
    case 'review': {
      const row = ctx?.rows.find(x => x.branch === body.branch && x.pr)
      if (!row) return { ok: false, message: 'Unknown PR: reload the page.' }
      // line numbers belong to the diff the reviewer saw, not to a push that arrived while they wrote
      const commit = /^[0-9a-f]{40}$/.test(body.head ?? '') ? body.head : row.pr.head
      const result = await gh.submitReview({
        pr: row.pr,
        comments: Array.isArray(body.comments) ? body.comments : [],
        summary: body.summary,
        event: body.event,
        commit,
        canComment: await commentableLines(ctx, row, commit),
      })
      // any review, a single comment too, answers a review request on GitHub
      if (result.ok) didOn(repo, row.pr.number, { reviewed: Date.now(), review: String(body.event ?? 'COMMENT') })
      return changes(result)
    }
    case 'thread-reply':
      return changes(await gh.replyToThread(String(body.threadId), String(body.body ?? '')))
    case 'thread-resolve':
      return changes(await gh.setThreadResolved(String(body.threadId), !!body.resolve))
    case 'comment-delete':
      return changes(await gh.deleteComment(String(body.kind ?? 'review-comment'), String(body.commentId)))
    case 'comment-edit':
      return changes(await gh.editComment(String(body.kind), String(body.commentId), String(body.body ?? '')))
    case 'reaction':
      return changes(await gh.react(String(body.subjectId), String(body.content), !!body.add))
    case 'comment-add':
      return changes(await gh.addComment(prOf(number)?.id ?? '', String(body.body ?? '')))
    case 'pr-edit':
      return changes(await gh.editPr(prOf(number)?.id ?? '', String(body.title ?? ''), String(body.body ?? '')))
    case 'pr-merge': {
      const result = await gh.mergePr(prOf(number)?.id ?? '', { how: String(body.how), method: String(body.method ?? ''), head: prOf(number)?.head, includeStack: !!body.includeStack })
      if (result.ok && ['merge', 'close'].includes(body.how)) didOn(repo, number, { closed: Date.now() })
      return changes(result)
    }
    case 'file-viewed':
      // not refreshed: the page already shows the mark, and a full stack reload per click is wasteful
      return gh.setViewed(prOf(number)?.id ?? '', body.path, !!body.viewed)
    case 'checks-rerun':
      return changes(await gh.rerunFailed(repo, (prOf(number)?.checks ?? []).filter(c => c.state === 'fail').map(c => c.runId)))
    case 'pr-ready':
      return changes(await gh.setReady(repo, number, !!body.ready))
    case 'reviewers-load':
      return gh.loadReviewers(repo, number)
    case 'people-load':
      return repoList('people', repo, () => gh.loadPeople(repo))
    case 'reviewers-set':
      return changes(await gh.setReviewers(repo, number, body.add ?? [], body.remove ?? []))
    case 'refs-load':
      return gh.loadRefs(body.refs)
    case 'labels-load':
      return repoList('labels', repo, () => gh.loadLabels(repo))
    case 'ask': {
      const c = chatOf(repo, Number(r.key.match(/#(\d+)$/)[1]))
      if (running.has(c.key)) return { ok: false, message: 'Claude is still answering.' }
      const row = ctx?.rows.find(x => x.pr?.number === number)
      const question = String(body.question ?? '').trim().slice(0, 20_000)
      if (!row || !question) return { ok: false, message: row ? 'Ask a question first.' : 'Unknown PR: reload the page.' }
      const a = body.about
      const about = a && typeof a.path === 'string' && Number.isInteger(a.line) ? { path: a.path, side: a.side === 'old' ? 'old' : 'new', start: Number.isInteger(a.start) ? a.start : a.line, line: a.line, code: String(a.code ?? '').slice(0, 20_000), branch: row.branch } : undefined
      ask(c, ctx, repo, row, question, about)
      return { ok: true }
    }
    case 'ask-stop':
      running.get(`chat:${repo}#${r.key.match(/#(\d+)$/)[1]}`)?.stop()
      return { ok: true }
    case 'ask-note': {
      const c = chatOf(repo, Number(r.key.match(/#(\d+)$/)[1]))
      // a running answer publishes the conversation as it was when asked
      if (running.has(c.key)) return { ok: false, message: 'Claude is still answering.' }
      const messages = (c.data?.messages ?? []).map(m => (m.notes?.some(n => n.id === body.id) ? { ...m, notes: m.notes.map(n => (n.id === body.id ? { ...n, dismissed: !body.restore } : n)) } : m))
      publish(c, { ...c.data, messages })
      return { ok: true }
    }
    case 'ask-new': {
      const c = chatOf(repo, Number(r.key.match(/#(\d+)$/)[1]))
      if (running.has(c.key)) return { ok: false, message: 'Claude is still answering.' }
      publish(c, { messages: [] })
      return { ok: true }
    }
    case 'labels-set':
      return changes(await gh.setLabels(repo, number, body.add, body.remove))
    default:
      return { ok: false, message: `Unknown action ${body.type}` }
  }
}

/* setting Claude Code up from the Ask Claude panel: installing it and its sign-in */

const claude = resource('claude', async () => ({ state: await claudeState() }), Infinity)
let signingIn = null
let installing = false
const settingUp = () => !!signingIn || installing

function setUpClaude(body) {
  if (body.do === 'check' && !settingUp()) refresh(claude)
  if (body.do === 'install' && !settingUp()) {
    installing = true
    publish(claude, { state: 'installing' }, false)
    installClaude().then(async result => {
      const state = await claudeState()
      installing = false
      publish(claude, { state, error: result.error ?? (state === 'missing' ? "Claude Code is installed, but this app doesn't find it yet: quit and reopen Stack Review." : '') }, false)
    })
  }
  if (body.do === 'sign-in' && !settingUp()) {
    publish(claude, { state: 'signing-in' }, false)
    signingIn = signIn(url => publish(claude, { state: 'signing-in', url }, false))
    signingIn.done.then(async result => {
      const state = await claudeState()
      signingIn = null
      publish(claude, { state, error: state === 'ready' ? '' : (result.error ?? '') }, false)
    })
  }
  if (body.do === 'code') signingIn?.code(String(body.code ?? '').replace(/\s+/g, '').slice(0, 2000))
  if (body.do === 'cancel') signingIn?.stop()
  return { ok: true }
}

/* asking Claude Code about a PR: one conversation per review page, about whichever PR of the stack is selected */

const chatOf = (repo, number) => resource(`chat:${repo}#${number}`, async () => chatOf(repo, number).data, Infinity)
const running = new Map()

async function ask(c, ctx, repo, row, question, about) {
  const before = c.data?.messages ?? []
  const answer = { id: `${Date.now()}`, role: 'claude', text: '', running: true, activity: 'Getting the PR ready…' }
  const messages = [...before, { id: `${Date.now()}q`, role: 'you', text: question, about, pr: row.pr.number }, answer]
  publish(c, { ...c.data, messages }, false)
  let timer
  const show = (persist = false) => {
    clearTimeout(timer)
    timer = null
    publish(c, { ...c.data, messages: messages.map(m => (m === answer ? { ...answer } : m)) }, persist)
  }
  // a streamed answer is shown 7 times a second at most
  const update = patch => {
    Object.assign(answer, patch)
    timer ??= setTimeout(show, 150)
  }
  let session = c.data?.session
  // registered at once, so a second question waits and Stop works before Claude has started
  const job = { stopped: false, stop: () => ((job.stopped = true), job.run?.stop()) }
  const queued = [...running.keys()].some(k => k.startsWith(`chat:${repo}#`))
  running.set(c.key, job)
  try {
    const { diff, base, head, error } = await diffFor(ctx, new URLSearchParams({ branch: row.branch, ws: '1' }))
    if (error) throw new Error(error)
    const pr = row.pr
    // the PR and its diff go along with the first question, and again when another PR is selected or it was pushed to
    const intro =
      c.data?.head === head
        ? ''
        : `${session ? 'The reviewer now looks at' : 'You help someone review'} GitHub pull request #${pr.number} in ${repo}: "${pr.title}" by ${pr.author}.
` +
          `The current directory holds its files at its head commit ${head}. You can read and search them, but you can't run commands or change anything.
` +
          `Its description:
${pr.body?.trim() || '(none)'}

Its changes against ${row.parent} (from ${base}):
\`\`\`diff
${diffForPrompt(diff, path => GENERATED.test(path))}
\`\`\`
` +
          `Answer the reviewer's questions briefly and concretely, with file paths and line numbers.

`
    // the conversation and line comments go along too, and later only the ones Claude hasn't seen
    const seen = new Set(c.data?.seen ?? [])
    const comments = commentsForPrompt(pr, seen)
    const lines = about ? `About \`${about.path}\` ${about.start && about.start !== about.line ? `lines ${about.start}–${about.line}` : `line ${about.line}`}${about.side === 'old' ? ' (old version)' : ''}:
\`\`\`
${about.code ?? ''}
\`\`\`
` : ''
    if (queued) update({ activity: 'Waiting for an answer on another PR of this repository…' })
    const result = await inLane(repo, async () => {
      if (job.stopped) return { error: 'Stopped.' }
      update({ activity: "Checking out the PR's files…" })
      const cwd = await checkout(ctx.dir, head)
      if (job.stopped) return { error: 'Stopped.' }
      update({ activity: 'Thinking…' })
      // a note block shows once it's complete, as a note; while it streams it's left out
      const onUpdate = patch => update(patch.text === undefined ? patch : { ...patch, text: parseNotes(patch.text).text })
      job.run = askClaude({ cwd, prompt: intro + comments.text + lines + question, session, onUpdate })
      return job.run.done
    })
    session = answer.session ?? session
    const { text, notes } = parseNotes(result.error ? '' : (result.text ?? ''))
    const html = text ? await gh.markdown(text, repo) : ''
    // notes are on the new version of this PR's files, shown on its lines in the app
    const placed = await Promise.all(
      notes.slice(0, 30).map(async (n, i) => ({ id: `${answer.id}-${i}`, branch: row.branch, side: 'new', ...n, html: await gh.markdown(n.body, repo).catch(() => '') })),
    )
    Object.assign(answer, { text: result.error ? (result.text ?? '') : text, html, notes: placed, error: result.error ?? '', running: false, activity: '' })
    // the panel turns to setting Claude Code up
    if (result.setup && !settingUp()) publish(claude, { state: result.setup }, false)
    if (!result.error) c.data = { ...c.data, session, head, seen: [...seen, ...comments.ids] }
  } catch (error) {
    Object.assign(answer, { error: String(error.message ?? error), running: false, activity: '' })
  } finally {
    running.delete(c.key)
    delete answer.session
    show(true)
  }
}

/* cleanup: a minute after launch, so opening the app stays fast, then daily */

async function cleanUpUnused() {
  try {
    const removed = await cleanUp()
    // pages not shown for a week drop out of memory with their files
    for (const [key, r] of resources) if (!r.refreshing && !r.waiters.length && !running.has(key) && !existsSync(stateFile(key))) resources.delete(key)
    console.log(`cleanup: ${removed.states} saved pages, ${removed.refs} PR refs, ${removed.media} media files, clones ${removed.repos.join(', ') || 'none'} removed`)
  } catch (error) {
    console.error(`cleanup: ${error.message}`)
  }
}
setTimeout(cleanUpUnused, 60_000).unref()
setInterval(cleanUpUnused, 24 * 3600_000).unref()

/* http */

const HEADERS = {
  'cache-control': 'no-store',
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: https://github.com https://*.githubusercontent.com; media-src 'self' https://github.com https://*.githubusercontent.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { ...HEADERS, 'content-type': type.startsWith('image/png') ? type : `${type}; charset=utf-8` })
  res.end(type === 'application/json' ? JSON.stringify(body) : body)
}

// a description's image or video from the disk cache; byte ranges, since WebKit plays a video only through them
async function sendMedia(req, res, link) {
  const file = await media(link).catch(error => ({ error: error.message }))
  if (file.error) return send(res, 502, { error: file.error })
  // the link carries an expiring signature, so the browser keeps nothing by it: the disk cache does that
  const headers = { ...HEADERS, 'content-type': file.type, 'accept-ranges': 'bytes' }
  const range = byteRange(req.headers.range, file.size)
  if (range === 'invalid') {
    res.writeHead(416, { ...headers, 'content-range': `bytes */${file.size}` })
    return res.end()
  }
  const [start, end] = range ?? [0, file.size - 1]
  res.writeHead(range ? 206 : 200, { ...headers, 'content-length': end - start + 1, ...(range && { 'content-range': `bytes ${start}-${end}/${file.size}` }) })
  if (req.method === 'HEAD' || !file.size) return res.end()
  createReadStream(file.file, { start, end }).on('error', () => res.destroy()).pipe(res)
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', chunk => {
      body += chunk
      if (body.length > limit) {
        req.destroy()
        reject(new Error('body too large'))
      }
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(body || '{}'))
      } catch (error) {
        reject(error)
      }
    })
  })
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    const q = url.searchParams
    const own = `127.0.0.1:${PORT}`
    if (req.headers.host !== own) return send(res, 403, { error: 'host' })
    const origin = req.headers.origin
    if (origin && origin !== `http://${own}`) return send(res, 403, { error: 'origin' })
    if (url.pathname === '/health') return send(res, 200, { app: 'stack-review', pid: process.pid, version: VERSION })
    if (STATIC[url.pathname] && req.method === 'GET') {
      const [file, type] = STATIC[url.pathname]
      return send(res, 200, await readFile(join(DIST, file), type === 'image/png' ? undefined : 'utf8'), type)
    }
    if (!hasToken(q.get('t') ?? req.headers['x-token'])) return send(res, 401, { error: 'token' })
    const since = Number(q.get('v') ?? -1)

    if (url.pathname === '/api/inbox') return send(res, 200, await serve(inbox, since, q.get('force') === '1'))
    if (url.pathname === '/api/config' && req.method === 'POST') {
      const body = await readBody(req, 64 * 1024)
      const sections = cleanSections(body.sections)
      if (!sections) return send(res, 400, { error: 'Each section needs a title and a GitHub search query.' })
      const at = Number(body.activityAt)
      config = { ...config, sections, activityAt: Number.isInteger(at) ? Math.max(0, Math.min(at, sections.length)) : 1 }
      await writeFile(configFile, JSON.stringify(config, null, 2))
      // a refresh already running searches the old sections, so another one follows it
      if (inbox.refreshing) inbox.refreshing.then(() => refresh(inbox))
      else refresh(inbox)
      return send(res, 200, { ok: true })
    }
    if (url.pathname === '/api/config') return send(res, 200, { ...config, defaults: DEFAULT_SECTIONS })
    if (url.pathname === '/api/warm' && req.method === 'POST') {
      // a row the inbox has dwelt on: its stack is built before the click
      const { repo, number } = await readBody(req, 1024)
      if (!REPO.test(repo ?? '') || !Number.isInteger(number) || number < 1) return send(res, 400, { error: 'repo and number are required' })
      warm(repo, number).catch(error => console.error(`warm: ${error.message}`))
      return send(res, 200, { ok: true })
    }
    if (url.pathname === '/api/section-open' && req.method === 'POST') {
      // the lazy sections a window has open, renewed as it polls
      const { queries } = await readBody(req, 16 * 1024)
      if (!Array.isArray(queries)) return send(res, 400, { error: 'Expected the open sections’ queries.' })
      for (const query of queries) {
        if (!config.sections.some(s => s.lazy && s.query === query)) continue
        const was = isOpen(query)
        openLazy.set(query, Date.now())
        const shown = inbox.data?.sections?.find(s => s.query === query)
        if ((!was || !shown || shown.unloaded) && !loadingSections.has(query)) {
          loadingSections.add(query)
          loadSection(query)
        }
      }
      return send(res, 200, { ok: true })
    }
    if (url.pathname === '/api/claude' && req.method === 'POST') return send(res, 200, setUpClaude(await readBody(req, 8 * 1024)))
    if (url.pathname === '/api/claude') return send(res, 200, await serve(claude, since, q.get('force') === '1' && !settingUp()))
    if (url.pathname === '/api/whats-new' && req.method === 'POST') {
      await writeFile(seenFile, VERSION)
      return send(res, 200, { ok: true })
    }
    if (url.pathname === '/api/whats-new') return send(res, 200, await whatsNew(q.has('all')))
    if (url.pathname === '/api/update' && req.method === 'POST') return send(res, 200, await installUpdate())
    if (url.pathname === '/api/update') {
      const status = await checkForUpdate(url.searchParams.has('force')).catch(error => ({ current: VERSION, error: String(error.message ?? error) }))
      return send(res, 200, status)
    }
    if (url.pathname === '/api/stack-name' && req.method === 'POST') {
      const { titles } = await readBody(req, 64 * 1024)
      if (!Array.isArray(titles) || titles.length < 2 || titles.length > 40 || !titles.every(t => typeof t === 'string' && t.length <= 300)) return send(res, 400, { error: 'bad titles' })
      return send(res, 200, { name: await stackName(titles) })
    }
    if (url.pathname === '/media') return sendMedia(req, res, q.get('u') ?? '')
    if (url.pathname === '/api/notification-read' && req.method === 'POST') {
      const { id } = await readBody(req, 1024)
      if (!/^\d+$/.test(String(id))) return send(res, 400, { error: 'bad id' })
      await gh.markNotificationRead(String(id))
      if (inbox.data) publish(inbox, { ...inbox.data, activity: inbox.data.activity.filter(n => n.id !== String(id)) })
      return send(res, 200, { ok: true })
    }

    // everything below belongs to one PR's stack
    const repo = q.get('repo') ?? ''
    const number = Number(q.get('pr'))
    if (!REPO.test(repo) || !Number.isInteger(number) || number < 1) return send(res, 400, { error: 'repo and pr are required' })
    if (url.pathname === '/upload' && req.method === 'POST') return send(res, 200, await upload(req, repo, q.get('name')))
    const r = stack(repo, number)
    if (url.pathname === '/state') return send(res, 200, await serve(r, since, q.get('force') === '1'))
    if (url.pathname === '/open-editor' && req.method === 'POST') {
      const { path, line, name } = await readBody(req, 4096)
      if (typeof path !== 'string' || !path || path.startsWith('/') || path.split('/').includes('..') || !Number.isInteger(line)) return send(res, 400, { error: 'bad file' })
      return send(res, 200, await openInEditor(repo, path, line, name))
    }
    if (url.pathname === '/chat') return send(res, 200, await serve(chatOf(repo, number), since, false))
    if (url.pathname === '/action' && req.method === 'POST') {
      const result = await act(r, await readBody(req, 1024 * 1024)).catch(error => ({ ok: false, message: String(error.message ?? error) }))
      return send(res, 200, result)
    }
    const ctx = contextOf(r)
    if (!ctx) return send(res, 200, { error: 'Still loading this stack.' })
    if (url.pathname === '/diff') {
      // a PR picked while its stack still loads fetches its own commits, and only those
      const row = ctx.rows.find(x => x.branch === q.get('branch'))
      const parent = ctx.rows.find(x => x.branch === row?.parent)
      await syncRefs(ctx.dir, [row, parent].filter(x => x?.pr?.head).map(x => ({ ref: x.ref, sha: x.pr.head })))
      return send(res, 200, await diffFor(ctx, q))
    }
    if (url.pathname === '/interdiff') return send(res, 200, await interdiffFor(ctx, q))
    if (url.pathname === '/changes') return send(res, 200, await changesFor(ctx, q))
    if (url.pathname === '/file') return send(res, 200, await fileFor(ctx, q))
    if (url.pathname === '/definition') return send(res, 200, await definitionFor(ctx, repo, q))
    send(res, 404, { error: 'not found' })
  } catch (error) {
    send(res, 500, { error: String(error.message ?? error) })
  }
})

server.on('error', error => {
  console.error(String(error))
  process.exit(1)
})
server.listen(PORT, '127.0.0.1', () => console.log(`stack-review listening on http://127.0.0.1:${PORT}`))
