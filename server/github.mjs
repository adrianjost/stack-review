// Everything GitHub goes through the user's own `gh`: its sign-in, its host, no token of our own.
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { whatHappened } from './activity.mjs'
import { FILTERS, splitQuery } from './filters.mjs'

export const APP = join(homedir(), 'Library/Application Support/stack-review')
export const CACHE = join(homedir(), 'Library/Caches/stack-review')

/** Runs a command. `code` is -1 when the program could not start (`missing` when it isn't installed). */
export function run(cmd, args, { cwd, env, input, maxBuffer = 32 * 1024 * 1024, okCodes = [0] } = {}) {
  return new Promise(resolve => {
    const child = execFile(cmd, args, { cwd, env, maxBuffer }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0
      resolve({ ok: okCodes.includes(code), code, missing: error?.code === 'ENOENT', stdout: String(stdout ?? ''), stderr: String(stderr || error?.message || '') })
    })
    if (input !== undefined) child.stdin.end(input)
  })
}

const firstLine = text => text.trim().split('\n')[0]

/** What's missing on this Mac to show anything at all, as a message with the fix. */
export async function checkTools() {
  const [gh, git] = await Promise.all([run('gh', ['auth', 'status', '--hostname', 'github.com']), run('git', ['--version'])])
  if (git.missing) return { message: 'git is not installed.', fix: 'xcode-select --install' }
  if (gh.missing) return { message: 'The GitHub CLI (gh) is not installed.', fix: 'brew install gh && gh auth login' }
  if (!gh.ok) return { message: 'gh is not signed in to github.com.', fix: 'gh auth login' }
  return undefined
}

/** A GraphQL call; variables go in the JSON body, so no value is ever read as a flag or a file. */
export async function gql(query, variables = {}) {
  const result = await run('gh', ['api', 'graphql', '--input', '-'], { input: JSON.stringify({ query, variables }), okCodes: [0, 1] })
  let body
  try {
    body = JSON.parse(result.stdout)
  } catch {
    throw new Error(firstLine(result.stderr || result.stdout) || 'gh failed')
  }
  // partial answers are fine (a deleted PR among several), a missing top-level field is not
  if (body.errors?.length && (!body.data || Object.values(body.data).some(v => v === null))) throw new Error(body.errors[0].message)
  if (!body.data) throw new Error('GitHub returned no data')
  return body.data
}

export async function rest(path, method = 'GET') {
  const result = await run('gh', ['api', '--method', method, path])
  if (!result.ok) throw new Error(firstLine(result.stderr || result.stdout))
  return result.stdout.trim() ? JSON.parse(result.stdout) : null
}

/** Markdown as github.com renders it, for text written outside GitHub. */
export async function markdown(text, repo) {
  const result = await run('gh', ['api', 'markdown', '--input', '-'], { input: JSON.stringify({ text, mode: 'gfm', context: repo }) })
  return result.ok ? result.stdout : ''
}

export const splitRepo = repo => {
  const [owner, name] = repo.split('/')
  return { owner, name }
}

/* inbox */

const LIST_FIELDS =
  'id number title url isDraft state createdAt updatedAt mergedAt additions deletions headRefName baseRefName isCrossRepository ' +
  'repository{nameWithOwner} author{login avatarUrl(size:40)} reviewDecision ' +
  'labels(first:10){nodes{name color description}} commits(last:1){nodes{commit{statusCheckRollup{state}}}} ' +
  'reviewThreads(first:100){nodes{isResolved}} ' +
  'reviewRequests(first:20){nodes{requestedReviewer{... on User{login avatarUrl(size:40)} ... on Bot{login avatarUrl(size:40)} ... on Mannequin{login avatarUrl(size:40)} ... on Team{name avatarUrl(size:40)}}}} ' +
  'latestReviews(first:20){nodes{state author{__typename login avatarUrl(size:40)}}} latestOpinionatedReviews(first:20){nodes{state author{__typename login avatarUrl(size:40)}}} ' +
  'timelineItems(itemTypes:[REVIEW_REQUESTED_EVENT],last:20){nodes{... on ReviewRequestedEvent{createdAt requestedReviewer{... on User{login} ... on Bot{login} ... on Team{name}}}}}'

async function searchPages(q, withViewer, pages, pageSize) {
  let all
  let after = null
  for (let page = 0; page < pages; page++) {
    const r = await gql(
      `query($q:String!,$after:String){${withViewer && !page ? 'viewer{login avatarUrl(size:40)} ' : ''}search(query:$q,type:ISSUE,first:${pageSize},after:$after){issueCount pageInfo{hasNextPage endCursor} nodes{... on PullRequest{${LIST_FIELDS}}}}}`,
      { q, after },
    )
    all = all ? { ...all, search: { ...r.search, nodes: [...all.search.nodes, ...r.search.nodes] } } : r
    if (!r.search.pageInfo.hasNextPage) break
    after = r.search.pageInfo.endCursor
  }
  return all
}

// one query per section, in parallel: GitHub times out on all of them in one request, and one bad query only blanks its own section
export async function searchSections(sections, pageSize = 50) {
  const parts = sections.map(s => {
    try {
      return splitQuery(s.query)
    } catch (error) {
      return { error: error.message }
    }
  })
  // who you are comes with the first search that runs
  const first = parts.findIndex(p => !p.error)
  const results = await Promise.all(
    sections.map((s, i) =>
      parts[i].error
        ? parts[i]
        : // app filters drop results after GitHub counted them, so they need every result, not only the first page
          // shortcut: stops at 4 pages (200 PRs); raise it if someone's base query finds more
          searchPages(parts[i].search, i === first, parts[i].filters.length ? 4 : 1, pageSize).catch(error => ({ error: error.message })),
    ),
  )
  if (results.every(r => r.error)) throw new Error(results[0].error)
  const [failing, required] = await Promise.all([
    recheckFailing(results.flatMap(r => r.search?.nodes ?? [])),
    // only a merging section needs to know which checks are required, which costs a query per PR
    requiredChecks(results.flatMap((r, i) => (parts[i].filters?.includes(FILTERS.merging) ? (r.search?.nodes ?? []) : []))),
  ])
  return {
    viewer: results.find(r => r.viewer)?.viewer,
    sections: sections.map((s, i) => {
      const filters = parts[i].filters ?? []
      const items = (results[i].search?.nodes ?? [])
        .filter(n => n?.number)
        .map(listItem)
        .map(item => (failing.has(item.id) ? { ...item, ci: failing.get(item.id) } : item))
        .map(item => (required.has(item.id) ? { ...item, requiredChecks: required.get(item.id) } : item))
        .filter(item => filters.every(f => f(item)))
      return { ...s, error: results[i].error, count: filters.length ? items.length : (results[i].search?.issueCount ?? 0), items }
    }),
  }
}

// GitHub's rollup counts a cancelled run that a newer run of the same workflow replaced; only failing PRs can be wrong, so only they are asked again
async function recheckFailing(nodes) {
  const ids = [...new Set(nodes.filter(n => ['FAILURE', 'ERROR'].includes(n?.commits?.nodes[0]?.commit.statusCheckRollup?.state)).map(n => n.id))]
  if (!ids.length) return new Map()
  const result = await gql(
    'query($ids:[ID!]!){nodes(ids:$ids){... on PullRequest{id commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){nodes{__typename ' +
      '... on CheckRun{name status conclusion checkSuite{workflowRun{databaseId workflow{name}}}} ... on StatusContext{context state}}}}}}}}}}',
    { ids },
  ).catch(() => null)
  return new Map(
    (result?.nodes ?? []).filter(Boolean).map(pr => [pr.id, rollupState(latestChecks((pr.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? []).map(toCheck)))]),
  )
}

/** pass, fail or pending for each PR's required checks (newest runs only); a PR with none required passes. */
async function requiredChecks(nodes) {
  // node ids go into the query text, because isRequired takes the PR as a literal argument
  const ids = [...new Set(nodes.map(n => n?.id).filter(id => /^[\w=-]+$/.test(id ?? '')))]
  if (!ids.length) return new Map()
  const fields = id =>
    `commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){nodes{__typename ` +
    `... on CheckRun{name status conclusion isRequired(pullRequestId:"${id}") checkSuite{workflowRun{databaseId workflow{name}}}} ` +
    `... on StatusContext{context state isRequired(pullRequestId:"${id}")}}}}}}}`
  const result = await gql(`query{${ids.map((id, i) => `p${i}:node(id:"${id}"){... on PullRequest{${fields(id)}}}`).join(' ')}}`).catch(() => null)
  return new Map(
    ids.map((id, i) => {
      const contexts = result?.[`p${i}`]?.commits?.nodes[0]?.commit.statusCheckRollup?.contexts.nodes
      if (!contexts) return [id, 'pending']
      const state = rollupState(latestChecks(contexts.map(toCheck)).filter(c => c.required))
      return [id, { SUCCESS: 'pass', FAILURE: 'fail' }[state] ?? 'pending']
    }),
  )
}

/** The rollup GitHub would show if superseded runs didn't count. */
export const rollupState = checks =>
  checks.some(c => c.state === 'fail') ? 'FAILURE' : checks.some(c => c.state === 'pending') ? 'PENDING' : 'SUCCESS'

function listItem(pr) {
  const requested = pr.reviewRequests.nodes.map(r => r.requestedReviewer?.login ?? r.requestedReviewer?.name).filter(Boolean)
  const asked = new Set([...requested, ...pr.timelineItems.nodes.map(e => e.requestedReviewer?.login)])
  return {
    id: pr.id,
    repo: pr.repository.nameWithOwner,
    number: pr.number,
    title: pr.title,
    url: pr.url,
    state: pr.state,
    isDraft: pr.isDraft,
    createdAt: pr.createdAt,
    updatedAt: pr.updatedAt,
    mergedAt: pr.mergedAt ?? null,
    additions: pr.additions,
    deletions: pr.deletions,
    headRefName: pr.headRefName,
    baseRefName: pr.baseRefName,
    author: pr.author?.login ?? 'ghost',
    avatar: pr.author?.avatarUrl ?? '',
    reviewDecision: pr.reviewDecision ?? '',
    labels: pr.labels.nodes,
    ci: pr.commits.nodes[0]?.commit.statusCheckRollup?.state ?? '',
    openThreads: pr.reviewThreads.nodes.filter(t => !t.isResolved).length,
    requested,
    // when each still-pending reviewer was last asked (later events win), for sorting by how long a review has waited
    requestedAt: Object.fromEntries(
      pr.timelineItems.nodes.map(e => [e.requestedReviewer?.login ?? e.requestedReviewer?.name, e.createdAt]).filter(([who]) => requested.includes(who)),
    ),
    // each reviewer's latest approval or change request, else their latest review: an approval stays when they comment afterwards
    reviews: [...pr.latestOpinionatedReviews.nodes, ...pr.latestReviews.nodes]
      // bots' reviews (Graphite's stack comment, linters) only count when the bot was asked to review, now or before it reviewed
      .filter(r => r.author?.login && (r.author.__typename !== 'Bot' || asked.has(r.author.login)))
      .map(r => ({ login: r.author.login, state: r.state }))
      .filter((r, i, all) => all.findIndex(o => o.login === r.login) === i),
    // everyone asked for a review, done or not (teams by name), for app:fully-approved
    asked: [...asked].filter(Boolean),
    avatars: Object.fromEntries(
      [...pr.reviewRequests.nodes.map(r => r.requestedReviewer), ...pr.latestOpinionatedReviews.nodes.map(r => r.author), ...pr.latestReviews.nodes.map(r => r.author)]
        .filter(who => who?.avatarUrl)
        .map(who => [who.login ?? who.name, who.avatarUrl]),
    ),
  }
}

/** Open PRs of a repo with just what stack detection needs. */
export async function openPrs(repo) {
  const all = []
  let after
  // shortcut: stops at 1000 open PRs; page further if a repo has more
  for (let page = 0; page < 10; page++) {
    const data = await gql(
      'query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){pullRequests(states:OPEN,first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{number title isDraft additions deletions headRefName headRefOid baseRefName isCrossRepository author{login}}}}}',
      { ...splitRepo(repo), after },
    )
    const prs = data.repository.pullRequests
    all.push(...prs.nodes)
    if (!prs.pageInfo.hasNextPage) break
    after = prs.pageInfo.endCursor
  }
  return all
}

/** Unread notifications on PRs you take part in: your PRs, threads you wrote in, mentions. Review requests already have their own section. */
export async function activity(viewer) {
  const list = await rest('notifications?participating=true&per_page=50')
  const notes = list
    // a review request nobody has opened yet is already in the review section
    .filter(n => n.subject?.type === 'PullRequest' && n.reason !== 'ci_activity' && !(n.reason === 'review_requested' && !n.last_read_at))
    .map(n => ({
      id: n.id,
      repo: n.repository.full_name,
      number: Number(n.subject.url?.match(/\/pulls\/(\d+)$/)?.[1]),
      title: n.subject.title,
      reason: n.reason,
      updatedAt: n.updated_at,
      lastReadAt: n.last_read_at,
    }))
    .filter(n => n.number)
  // GitHub keeps a thread's first reason, so a comment on your own (auto-assigned) PR still says "assign":
  // what others did since you last read it decides instead; without that answer, the reasons do
  const known = await explain(notes, viewer).then(() => true, () => false)
  return known ? notes.filter(n => n.what) : notes.filter(n => !['review_requested', 'assign'].includes(n.reason))
}

const EVENT_FIELDS =
  '__typename ... on IssueComment{createdAt author{__typename login avatarUrl(size:40)} body:bodyText} ' +
  '... on PullRequestReview{state submittedAt createdAt author{__typename login avatarUrl(size:40)} body:bodyText comments(last:1){nodes{body:bodyText}}} ' +
  '... on MergedEvent{createdAt actor{__typename login avatarUrl(size:40)}} ... on ClosedEvent{createdAt actor{__typename login avatarUrl(size:40)}} ' +
  '... on ReopenedEvent{createdAt actor{__typename login avatarUrl(size:40)}} ... on ReadyForReviewEvent{createdAt actor{__typename login avatarUrl(size:40)}}'
const explained = new Map()

// who did what, for every note at once; a note keeps its answer until it changes again
async function explain(notes, viewer) {
  const key = n => `${n.id}:${n.updatedAt}`
  const ask = notes.filter(n => !explained.has(key(n)))
  if (ask.length) {
    const vars = ask.map((_, i) => `$o${i}:String!,$r${i}:String!,$n${i}:Int!`).join(',')
    const fields = ask.map((_, i) =>
      `p${i}:repository(owner:$o${i},name:$r${i}){pullRequest(number:$n${i}){author{login} timelineItems(last:20,itemTypes:[ISSUE_COMMENT,PULL_REQUEST_REVIEW,MERGED_EVENT,CLOSED_EVENT,REOPENED_EVENT,READY_FOR_REVIEW_EVENT]){nodes{${EVENT_FIELDS}}}}}`)
    const variables = Object.fromEntries(ask.flatMap((n, i) => [[`o${i}`, splitRepo(n.repo).owner], [`r${i}`, splitRepo(n.repo).name], [`n${i}`, n.number]]))
    const data = await gql(`query(${vars}){${fields.join(' ')}}`, variables)
    ask.forEach((n, i) => {
      const pr = data[`p${i}`]?.pullRequest
      const what = whatHappened(pr?.timelineItems.nodes ?? [], viewer, n.lastReadAt)
      explained.set(key(n), what && { ...what, mine: !!viewer && pr.author?.login === viewer })
    })
    // shortcut: old answers are only dropped when the map grows past 500, fine for one person's notifications
    if (explained.size > 500) explained.clear()
  }
  for (const n of notes) if (explained.get(key(n))) n.what = explained.get(key(n))
}

export const markNotificationRead = id => rest(`notifications/threads/${encodeURIComponent(id)}`, 'PATCH')

/* one stack, for the review page */

// gt submit posts (or writes into the description) a stack list linking each PR with this marker
const GRAPHITE_STACK = /graphite\.(?:dev|com)\/github\/pr\/\S*utm_source=stack-comment/i

const REACTION_FIELDS = 'reactionGroups{content viewerHasReacted reactors{totalCount}}'
const COMMENT_FIELDS = `id createdAt url body bodyHTML viewerCanUpdate viewerCanDelete viewerDidAuthor author{login avatarUrl(size:40)} ${REACTION_FIELDS}`

// isRequired needs the PR's number, so the fields are built per PR
const stackFields = n =>
  'id number title url state isDraft headRefName headRefOid baseRefName baseRefOid baseRef{target{oid}} isCrossRepository headRepositoryOwner{login} viewerDidAuthor ' +
  'viewerCanUpdate viewerCanClose viewerCanReopen viewerCanUpdateBranch viewerCanMergeAsAdmin viewerCanEnableAutoMerge viewerCanDisableAutoMerge ' +
  'mergeable mergeStateStatus isMergeQueueEnabled isInMergeQueue mergeQueueEntry{position} autoMergeRequest{mergeMethod enabledBy{login}} stack{size} ' +
  // shortcut: viewed marks sync for the first 100 files only, page through files when PRs get bigger
  'files(first:100){nodes{path viewerViewedState}} ' +
  `comments(last:50){nodes{${COMMENT_FIELDS}}} reviews(last:50){nodes{id state submittedAt createdAt url body bodyHTML viewerCanUpdate viewerDidAuthor author{login avatarUrl(size:40)} ${REACTION_FIELDS}}} ` +
  'commits(last:1){nodes{commit{statusCheckRollup{state contexts(first:100){nodes{__typename ' +
  `... on CheckRun{name status conclusion detailsUrl isRequired(pullRequestNumber:${Number(n)}) checkSuite{workflowRun{databaseId workflow{name}}}} ` +
  `... on StatusContext{context state targetUrl description isRequired(pullRequestNumber:${Number(n)})}}}}}}} ` +
  'author{login avatarUrl(size:40)} body bodyHTML reviewDecision additions deletions labels(first:20){nodes{name color description}} ' +
  'reviewRequests(first:20){nodes{requestedReviewer{... on User{login avatarUrl(size:40)} ... on Bot{login avatarUrl(size:40)} ... on Mannequin{login avatarUrl(size:40)} ... on Team{name combinedSlug avatarUrl(size:40)}}}} ' +
  'latestReviews(first:20){nodes{state author{__typename login avatarUrl(size:40)}}} latestOpinionatedReviews(first:20){nodes{state author{__typename login avatarUrl(size:40)}}} ' +
  'reviewThreads(first:100){nodes{id isResolved isOutdated viewerCanResolve viewerCanUnresolve path line startLine originalLine subjectType diffSide ' +
  `comments(last:50){nodes{${COMMENT_FIELDS}}}}}`

export async function stackPrs(repo, numbers, onProgress) {
  // GitHub answers one big query PR by PR (21 PRs: 7 s), so a stack loads in up to 6 parallel parts (21 PRs: under 3 s)
  const size = Math.max(4, Math.ceil(numbers.length / 6))
  const parts = Array.from({ length: Math.ceil(numbers.length / size) || 1 }, (_, i) => numbers.slice(i * size, (i + 1) * size))
  let done = 0
  const results = await Promise.all(
    parts.map(async part => {
      const fields = part.map(n => `p${n}:pullRequest(number:${Number(n)}){${stackFields(n)}}`).join(' ')
      const data = await gql(
        `query($owner:String!,$name:String!){viewer{login} repository(owner:$owner,name:$name){mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed viewerDefaultMergeMethod ${fields}}}`,
        splitRepo(repo),
      )
      done += part.length
      onProgress?.(done, numbers.length)
      return data
    }),
  )
  const data = results[0]
  const r = Object.assign({}, ...results.map(d => d.repository))
  const methods = [r.mergeCommitAllowed && 'MERGE', r.squashMergeAllowed && 'SQUASH', r.rebaseMergeAllowed && 'REBASE'].filter(Boolean)
  return {
    viewer: data.viewer.login,
    prs: numbers.map(n => r[`p${n}`]).filter(Boolean),
    merge: { methods, preferred: methods.includes(r.viewerDefaultMergeMethod) ? r.viewerDefaultMergeMethod : methods[0] },
  }
}

// only your own comments get edit and delete: admins could also change colleagues' comments by mistake
export const toComment = c => ({ id: c.id, canEdit: !!(c.viewerCanUpdate && c.viewerDidAuthor), canDelete: !!(c.viewerCanDelete && c.viewerDidAuthor), author: c.author?.login ?? 'ghost', avatar: c.author?.avatarUrl ?? '', body: c.body, bodyHtml: c.bodyHTML, createdAt: c.createdAt, url: c.url, reactions: (c.reactionGroups ?? []).filter(r => r.reactors.totalCount).map(r => ({ content: r.content, count: r.reactors.totalCount, mine: r.viewerHasReacted })) })

export function toThread(t) {
  return {
    id: t.id,
    resolved: t.isResolved,
    outdated: t.isOutdated,
    canToggle: t.isResolved ? t.viewerCanUnresolve : t.viewerCanResolve,
    path: t.path,
    line: t.line ?? undefined,
    start: t.startLine && t.line && t.startLine !== t.line ? t.startLine : undefined,
    originalLine: t.originalLine ?? undefined,
    file: t.subjectType === 'FILE',
    side: t.diffSide === 'LEFT' ? 'old' : 'new',
    comments: t.comments.nodes.map(toComment),
  }
}

const CHECK_STATES = {
  SUCCESS: 'pass', NEUTRAL: 'skip', SKIPPED: 'skip', STALE: 'skip',
  FAILURE: 'fail', TIMED_OUT: 'fail', CANCELLED: 'fail', ACTION_REQUIRED: 'fail', STARTUP_FAILURE: 'fail', ERROR: 'fail',
}

const toCheck = c =>
  c.__typename === 'StatusContext'
    ? { name: c.context, state: CHECK_STATES[c.state] ?? 'pending', url: c.targetUrl, description: c.description ?? '', required: !!c.isRequired }
    : {
        name: c.name,
        state: c.status === 'COMPLETED' ? (CHECK_STATES[c.conclusion] ?? 'skip') : 'pending',
        url: c.detailsUrl,
        required: !!c.isRequired,
        runId: c.checkSuite?.workflowRun?.databaseId,
        workflow: c.checkSuite?.workflowRun?.workflow?.name,
      }

/** A workflow run again on the same commit (re-run, or cancelled by a newer push's concurrency group) supersedes the older run's check of that name. */
export function latestChecks(checks) {
  const newest = new Map()
  for (const c of checks) {
    if (!c.runId || !c.workflow) continue
    const key = `${c.workflow}\n${c.name}`
    if ((newest.get(key) ?? 0) < c.runId) newest.set(key, c.runId)
  }
  return checks.filter(c => !c.runId || !c.workflow || newest.get(`${c.workflow}\n${c.name}`) === c.runId)
}

/** Everything the review page needs beyond the diff: conversation, checks, merge state, viewed files. */
export function prExtras(pr) {
  const reviews = pr.reviews.nodes
    // a plain COMMENTED review only wraps line comments, which show as threads
    .filter(r => r.state !== 'PENDING' && (r.body || r.state !== 'COMMENTED'))
    .map(r => ({ kind: 'review', state: r.state, ...toComment({ ...r, createdAt: r.submittedAt ?? r.createdAt, viewerCanDelete: false }) }))
  return {
    can: {
      update: pr.viewerCanUpdate,
      close: pr.viewerCanClose,
      reopen: pr.viewerCanReopen,
      updateBranch: pr.viewerCanUpdateBranch,
      mergeAsAdmin: pr.viewerCanMergeAsAdmin,
      enableAutoMerge: pr.viewerCanEnableAutoMerge,
      disableAutoMerge: pr.viewerCanDisableAutoMerge,
    },
    mergeable: pr.mergeable,
    mergeState: pr.mergeStateStatus,
    mergeQueue: pr.isMergeQueueEnabled,
    inMergeQueue: pr.isInMergeQueue,
    queuePosition: pr.mergeQueueEntry?.position,
    autoMerge: pr.autoMergeRequest ? { method: pr.autoMergeRequest.mergeMethod, by: pr.autoMergeRequest.enabledBy?.login } : null,
    nativeStack: !!pr.stack,
    graphiteStack: [pr.body, ...pr.comments.nodes.map(c => c.body)].some(b => GRAPHITE_STACK.test(b ?? '')),
    viewed: pr.files.nodes.filter(f => f.viewerViewedState === 'VIEWED').map(f => f.path),
    checks: latestChecks((pr.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? []).map(toCheck)),
    timeline: [...pr.comments.nodes.map(c => ({ kind: 'issue-comment', ...toComment(c) })), ...reviews].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  }
}

export function reviewersOf(pr) {
  return [
    // a re-requested review shows as requested again
    ...pr.reviewRequests.nodes.flatMap(r => {
      const name = r.requestedReviewer?.login ?? r.requestedReviewer?.name
      // id: what GitHub takes to remove the request, org/team for a team
      return name ? [{ name, id: r.requestedReviewer.combinedSlug ?? name, state: 'REQUESTED', avatar: r.requestedReviewer.avatarUrl }] : []
    }),
    // an approval stays visible when the reviewer comments afterwards
    ...[...pr.latestOpinionatedReviews.nodes, ...pr.latestReviews.nodes].flatMap(r => (r.author ? [{ name: r.author.login, state: r.state, avatar: r.author.avatarUrl }] : [])),
  ].filter((r, i, all) => all.findIndex(o => o.name === r.name) === i)
}

/* actions from the review page */

// _ appears in Enterprise Managed User logins (handle_shortcode)
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,38})$/
const NODE_ID = /^[A-Za-z0-9_=-]{1,200}$/
const TEAM = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_.-]{1,100}$/

async function ghPr(repo, args) {
  const result = await run('gh', ['pr', ...args, '-R', repo])
  return result.ok ? { ok: true } : { ok: false, message: firstLine(result.stderr || result.stdout) }
}

export const setReady = (repo, number, ready) => ghPr(repo, ['ready', String(number), ...(ready ? [] : ['--undo'])])

export function setReviewers(repo, number, add, remove) {
  // refused rather than skipped, so the page puts the reviewer back and says why
  const bad = [...add.filter(l => !LOGIN.test(l)), ...remove.filter(l => !LOGIN.test(l) && !TEAM.test(l))]
  if (bad.length) return { ok: false, message: `${bad.map(String).join(', ')} is not a GitHub login or org/team.` }
  add = add.slice(0, 15)
  if (!add.length && !remove.length) return { ok: true }
  return ghPr(repo, ['edit', String(number), ...(add.length ? ['--add-reviewer', add.join(',')] : []), ...(remove.length ? ['--remove-reviewer', remove.join(',')] : [])])
}

export function setLabels(repo, number, add, remove) {
  // gh splits flag values on commas
  const valid = names => (Array.isArray(names) ? names : []).filter(n => typeof n === 'string' && n && n.length <= 100 && !n.includes(','))
  add = valid(add).slice(0, 50)
  remove = valid(remove)
  if (!add.length && !remove.length) return { ok: true }
  return ghPr(repo, ['edit', String(number), ...(add.length ? ['--add-label', add.join(',')] : []), ...(remove.length ? ['--remove-label', remove.join(',')] : [])])
}

export async function loadLabels(repo) {
  const result = await run('gh', ['label', 'list', '-R', repo, '--json', 'name,color,description', '--limit', '500'])
  if (!result.ok) return { ok: false, message: firstLine(result.stderr || result.stdout) }
  return { ok: true, data: JSON.parse(result.stdout).map(l => ({ name: l.name, color: l.color, description: l.description || undefined })) }
}

// everyone who can be asked for a review in a repo; the page searches this list itself
export async function loadPeople(repo) {
  const people = []
  let after = null
  // shortcut: stops at 1000 people, page further if a repo ever has more
  for (let page = 0; page < 10; page++) {
    const data = await gql(
      'query($owner:String!,$name:String!,$after:String){repository(owner:$owner,name:$name){assignableUsers(first:100,after:$after){nodes{login name avatarUrl(size:40)} pageInfo{hasNextPage endCursor}}}}',
      { ...splitRepo(repo), after },
    )
    const users = data.repository.assignableUsers
    people.push(...users.nodes)
    if (!users.pageInfo.hasNextPage) break
    after = users.pageInfo.endCursor
  }
  return { ok: true, data: people }
}

// who GitHub suggests for one PR, and who was asked or reviewed already
export async function loadReviewers(repo, number) {
  const data = await gql(
    'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){' +
      'pullRequest(number:$number){author{login} suggestedReviewers{isAuthor reviewer{login name avatarUrl(size:40)}} ' +
      'reviewRequests(first:50){nodes{requestedReviewer{... on User{login name avatarUrl(size:40)}}}} ' +
      'latestOpinionatedReviews(first:50){nodes{state author{login ... on User{name avatarUrl(size:40)}}}} ' +
      'latestReviews(first:50){nodes{state author{login ... on User{name avatarUrl(size:40)}}}}}}}',
    { ...splitRepo(repo), number },
  )
  const pr = data.repository.pullRequest
  const author = pr.author?.login
  const strip = people => people.filter(p => p?.login && p.login !== author)
  return {
    ok: true,
    data: {
      author,
      suggestions: strip(pr.suggestedReviewers.filter(s => !s.isAuthor).map(s => s.reviewer)),
      requested: strip(pr.reviewRequests.nodes.map(n => n.requestedReviewer)),
      reviewed: [...pr.latestOpinionatedReviews.nodes, ...pr.latestReviews.nodes]
        .filter((n, i, all) => n.author && all.findIndex(o => o.author?.login === n.author.login) === i)
        .map(n => ({ ...n.author, state: n.state })),
    },
  }
}

export async function replyToThread(threadId, body) {
  if (!NODE_ID.test(threadId)) return { ok: false, message: 'Unknown review thread.' }
  if (!body.trim()) return { ok: false, message: 'The reply is empty.' }
  const data = await gql(
    `mutation($id:ID!,$body:String!){addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:$id,body:$body}){comment{${COMMENT_FIELDS}}}}`,
    { id: threadId, body },
  )
  const c = data.addPullRequestReviewThreadReply?.comment
  return c ? { ok: true, data: { comment: toComment(c) } } : { ok: false, message: 'GitHub did not return the reply.' }
}

export async function setThreadResolved(threadId, resolve) {
  if (!NODE_ID.test(threadId)) return { ok: false, message: 'Unknown review thread.' }
  const mutation = resolve ? 'resolveReviewThread' : 'unresolveReviewThread'
  await gql(`mutation($id:ID!){${mutation}(input:{threadId:$id}){thread{isResolved}}}`, { id: threadId })
  return { ok: true }
}

const COMMENT_KINDS = {
  'review-comment': { edit: 'updatePullRequestReviewComment(input:{pullRequestReviewCommentId:$id,body:$body}){pullRequestReviewComment{bodyHTML}}', remove: 'deletePullRequestReviewComment' },
  'issue-comment': { edit: 'updateIssueComment(input:{id:$id,body:$body}){issueComment{bodyHTML}}', remove: 'deleteIssueComment' },
  review: { edit: 'updatePullRequestReview(input:{pullRequestReviewId:$id,body:$body}){pullRequestReview{bodyHTML}}' },
}

export async function deleteComment(kind, commentId) {
  const remove = COMMENT_KINDS[kind]?.remove
  if (!remove || !NODE_ID.test(commentId)) return { ok: false, message: 'Unknown comment.' }
  await gql(`mutation($id:ID!){${remove}(input:{id:$id}){clientMutationId}}`, { id: commentId })
  return { ok: true }
}

export async function editComment(kind, commentId, body) {
  const edit = COMMENT_KINDS[kind]?.edit
  if (!edit || !NODE_ID.test(commentId)) return { ok: false, message: 'Unknown comment.' }
  if (!body.trim()) return { ok: false, message: 'The comment is empty.' }
  const data = await gql(`mutation($id:ID!,$body:String!){${edit}}`, { id: commentId, body })
  return { ok: true, data: { bodyHtml: Object.values(Object.values(data)[0])[0]?.bodyHTML ?? '' } }
}

export async function addComment(prId, body) {
  if (!NODE_ID.test(prId)) return { ok: false, message: 'Unknown PR.' }
  if (!body.trim()) return { ok: false, message: 'The comment is empty.' }
  const data = await gql(`mutation($id:ID!,$body:String!){addComment(input:{subjectId:$id,body:$body}){commentEdge{node{... on IssueComment{${COMMENT_FIELDS}}}}}}`, { id: prId, body })
  const c = data.addComment?.commentEdge?.node
  return c ? { ok: true, data: { comment: { kind: 'issue-comment', ...toComment(c) } } } : { ok: false, message: 'GitHub did not return the comment.' }
}

export async function editPr(prId, title, body) {
  if (!NODE_ID.test(prId)) return { ok: false, message: 'Unknown PR.' }
  if (!title.trim()) return { ok: false, message: 'The title is empty.' }
  await gql('mutation($id:ID!,$title:String!,$body:String!){updatePullRequest(input:{pullRequestId:$id,title:$title,body:$body}){clientMutationId}}', { id: prId, title, body })
  return { ok: true }
}

const METHODS = ['MERGE', 'SQUASH', 'REBASE']
const OID = /^[0-9a-f]{40}$/

/** Merges now, queues, or turns auto-merge on or off; `head` makes GitHub refuse if someone pushed meanwhile. */
export async function mergePr(prId, { how, method, head, includeStack }) {
  if (!NODE_ID.test(prId) || !OID.test(head ?? '')) return { ok: false, message: 'Unknown PR: reload the page.' }
  if (['merge', 'auto'].includes(how) && !METHODS.includes(method)) return { ok: false, message: 'Pick a merge method.' }
  const vars = { id: prId, head, method, stack: !!includeStack }
  const mutations = {
    merge: ['$id:ID!,$head:GitObjectID!,$method:PullRequestMergeMethod!', 'mergePullRequest(input:{pullRequestId:$id,expectedHeadOid:$head,mergeMethod:$method})'],
    auto: ['$id:ID!,$head:GitObjectID!,$method:PullRequestMergeMethod!,$stack:Boolean', 'enablePullRequestAutoMerge(input:{pullRequestId:$id,expectedHeadOid:$head,mergeMethod:$method,includeStack:$stack})'],
    'auto-off': ['$id:ID!', 'disablePullRequestAutoMerge(input:{pullRequestId:$id})'],
    queue: ['$id:ID!,$head:GitObjectID!', 'enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$head})'],
    dequeue: ['$id:ID!', 'dequeuePullRequest(input:{id:$id})'],
    'update-branch': ['$id:ID!,$head:GitObjectID!', 'updatePullRequestBranch(input:{pullRequestId:$id,expectedHeadOid:$head})'],
    close: ['$id:ID!', 'closePullRequest(input:{pullRequestId:$id})'],
    reopen: ['$id:ID!', 'reopenPullRequest(input:{pullRequestId:$id})'],
  }
  const m = mutations[how]
  if (!m) return { ok: false, message: 'Unknown merge action.' }
  const used = Object.fromEntries(Object.entries(vars).filter(([k]) => m[0].includes(`$${k}:`)))
  await gql(`mutation(${m[0]}){${m[1]}{clientMutationId}}`, used)
  return { ok: true }
}

const REACTIONS = ['THUMBS_UP', 'THUMBS_DOWN', 'LAUGH', 'HOORAY', 'CONFUSED', 'HEART', 'ROCKET', 'EYES']

export async function react(subjectId, content, add) {
  if (!NODE_ID.test(subjectId) || !REACTIONS.includes(content)) return { ok: false, message: 'Unknown reaction.' }
  await gql(`mutation($id:ID!,$content:ReactionContent!){${add ? 'addReaction' : 'removeReaction'}(input:{subjectId:$id,content:$content}){clientMutationId}}`, { id: subjectId, content })
  return { ok: true }
}

/** Which state icon GitHub shows next to a referenced PR or issue. */
export const refIcon = n =>
  n.__typename === 'PullRequest'
    ? n.state === 'OPEN' && n.isDraft ? 'draft' : n.state.toLowerCase()
    : n.state === 'OPEN' ? 'issue-open' : n.stateReason === 'NOT_PLANNED' ? 'issue-skip' : 'issue-closed'

/** Titles and states of PRs and issues that comments link to, keyed `owner/repo#number`; null when GitHub has none to show. */
export async function loadRefs(refs) {
  const byRepo = new Map()
  for (const ref of (Array.isArray(refs) ? refs : []).slice(0, 100)) {
    const m = String(ref).match(/^([\w.-]+\/[\w.-]+)#(\d{1,7})$/)
    if (m) byRepo.set(m[1], new Set([...(byRepo.get(m[1]) ?? []), Number(m[2])]))
  }
  const found = {}
  await Promise.all(
    [...byRepo].map(async ([repo, numbers]) => {
      const [owner, name] = repo.split('/')
      const fields = [...numbers].map(n => `n${n}:issueOrPullRequest(number:${n}){__typename ... on PullRequest{title state isDraft} ... on Issue{title state stateReason}}`)
      // shortcut: a failed lookup (also a network blip) counts as no title until the page asks again, fine while titles are decoration
      const data = await gql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${fields.join(' ')}}}`, { owner, name }).catch(() => null)
      for (const n of numbers) {
        const node = data?.repository?.[`n${n}`]
        found[`${repo}#${n}`] = node ? { title: node.title, icon: refIcon(node) } : null
      }
    }),
  )
  return { ok: true, data: found }
}

export async function setViewed(prId, path, viewed) {
  if (!NODE_ID.test(prId) || typeof path !== 'string' || !path || path.length > 1000) return { ok: false, message: 'Unknown file.' }
  const mutation = viewed ? 'markFileAsViewed' : 'unmarkFileAsViewed'
  await gql(`mutation($id:ID!,$path:String!){${mutation}(input:{pullRequestId:$id,path:$path}){clientMutationId}}`, { id: prId, path })
  return { ok: true }
}

/** Re-runs the failed jobs of GitHub Actions runs; other CI systems only link out. */
export async function rerunFailed(repo, runIds) {
  const ids = [...new Set(runIds)].filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 20)
  if (!ids.length) return { ok: false, message: 'No GitHub Actions runs to re-run.' }
  const results = await Promise.all(ids.map(id => run('gh', ['run', 'rerun', String(id), '--failed', '-R', repo])))
  const failed = results.find(r => !r.ok)
  return failed ? { ok: false, message: firstLine(failed.stderr) || 'gh could not re-run the checks.' } : { ok: true }
}

const EVENTS = ['COMMENT', 'APPROVE', 'REQUEST_CHANGES']
const quoted = text => text.split('\n').map(line => `> ${line}`).join('\n')

/**
 * Submits pending comments as one GitHub review. Line comments GitHub can't place (outside the PR's own diff,
 * e.g. on expanded context) and comments on the description go into the review body instead of being lost.
 */
export async function submitReview({ pr, comments, summary, event, commit, canComment }) {
  event = EVENTS.includes(event) ? event : 'COMMENT'
  const lineThreads = []
  const fileThreads = []
  const replies = []
  const extra = []
  for (const c of comments) {
    const text = String(c.text ?? '').trim()
    if (c.kind === 'thread') {
      if (String(c.note ?? '').trim() && NODE_ID.test(c.thread?.id ?? '')) replies.push({ id: c.thread.id, body: c.note.trim() })
      continue
    }
    if (!text) continue
    if (c.kind === 'description') extra.push(`${c.quote ? `${quoted(c.quote)}\n\n` : ''}${text}`)
    else if (c.kind === 'file') fileThreads.push({ path: c.path, body: text })
    else if (!c.kind) {
      const side = c.side === 'old' ? 'old' : 'new'
      const start = c.start && c.start !== c.line ? c.start : undefined
      if (canComment(c.path, side, start ?? c.line, c.line)) {
        const diffSide = side === 'old' ? 'LEFT' : 'RIGHT'
        lineThreads.push({ path: c.path, line: c.line, side: diffSide, ...(start ? { startLine: start, startSide: diffSide } : {}), body: text })
      } else {
        const where = `\`${c.path}\` ${start ? `lines ${start}–${c.line}` : `line ${c.line}`}${side === 'old' ? ' (old version)' : ''}`
        extra.push(`${where}\n${c.code ? `\`\`\`\n${c.code}\n\`\`\`\n` : ''}${text}`)
      }
    }
  }
  const body = [String(summary ?? '').trim(), ...extra].filter(Boolean).join('\n\n---\n\n')
  if (!lineThreads.length && !fileThreads.length && !replies.length && !body && event !== 'APPROVE') return { ok: false, message: 'Nothing to submit: add a comment first.' }
  // pending review first, so file comments and thread replies land in the same review
  const created = await gql(
    'mutation($input:AddPullRequestReviewInput!){addPullRequestReview(input:$input){pullRequestReview{id}}}',
    { input: { pullRequestId: pr.id, commitOID: commit, threads: lineThreads } },
  )
  const reviewId = created.addPullRequestReview.pullRequestReview.id
  try {
    for (const t of fileThreads) {
      await gql('mutation($input:AddPullRequestReviewThreadInput!){addPullRequestReviewThread(input:$input){thread{id}}}', {
        input: { pullRequestReviewId: reviewId, path: t.path, body: t.body, subjectType: 'FILE' },
      })
    }
    for (const r of replies) {
      await gql('mutation($input:AddPullRequestReviewThreadReplyInput!){addPullRequestReviewThreadReply(input:$input){comment{id}}}', {
        input: { pullRequestReviewId: reviewId, pullRequestReviewThreadId: r.id, body: r.body },
      })
    }
    const submitted = await gql('mutation($input:SubmitPullRequestReviewInput!){submitPullRequestReview(input:$input){pullRequestReview{url}}}', {
      input: { pullRequestReviewId: reviewId, event, ...(body ? { body } : {}) },
    })
    return { ok: true, data: { url: submitted.submitPullRequestReview.pullRequestReview.url, moved: extra.length } }
  } catch (error) {
    // leave nothing half-done on GitHub; the comments stay pending on the page for a retry
    await gql('mutation($id:ID!){deletePullRequestReview(input:{pullRequestReviewId:$id}){clientMutationId}}', { id: reviewId }).catch(() => {})
    throw error
  }
}
