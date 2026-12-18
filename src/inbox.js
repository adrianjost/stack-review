import './find.js'
import { blockValue, stackBlocks } from './blocks.js'
import { sharedPrefix, withoutPrefix } from './titles.js'
import { reviewerList } from './reviewers.js'
import { showFreshness } from './freshness.js'
import { ottoImg, stonesToday } from './otto.js'

const token = new URLSearchParams(location.search).get('t') ?? ''
const $ = selector => document.querySelector(selector)
const esc = text =>
  String(text ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
const api = (path, init) =>
  fetch(`${path}${path.includes('?') ? '&' : '?'}t=${encodeURIComponent(token)}`, init).then(res => {
    if (!res.ok) throw new Error(`${res.status}`)
    return res.json()
  })
const post = (path, body) => api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true })
const stored = (key, fallback) => {
  try {
    const value = localStorage.getItem(key)
    return value === null ? fallback : JSON.parse(value)
  } catch {
    return fallback
  }
}
const store = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}

let data = { version: -1 }
let collapsed = new Set(stored('inbox-collapsed', []))
// sections that load when opened start closed: these are the ones you opened
const opened = new Set(stored('inbox-opened', []))
let renewedAt = 0
let repoFilter = stored('inbox-repo', '')
// each section sorts on its own (stored by section); sortBy is the one of the section being drawn
let sortBy = ''

// the viewer's own request when there is one ("waiting on me"), else the longest-waiting pending reviewer
const waitingSince = item => item.requestedAt?.[data.viewer?.login] ?? Object.values(item.requestedAt ?? {}).sort()[0]
// [label, value of an item, direction, what the time column shows]; '' keeps each section's search order
const SORTS = {
  '': ['Search order'],
  'waiting-desc': ['Waiting longest for review', waitingSince, 1, 'Review requested'],
  'waiting-asc': ['Review requested most recently', waitingSince, -1, 'Review requested'],
  'created-asc': ['Oldest first', i => i.createdAt, 1, 'Opened'],
  'created-desc': ['Newest first', i => i.createdAt, -1, 'Opened'],
  'updated-desc': ['Recently updated', i => i.updatedAt, -1, 'Updated'],
  'updated-asc': ['Least recently updated', i => i.updatedAt, 1, 'Updated'],
  'size-asc': ['Smallest first', i => i.additions + i.deletions, 1],
  'size-desc': ['Largest first', i => i.additions + i.deletions, -1],
  'merged-desc': ['Recently merged', i => i.mergedAt, -1, 'Merged'],
}

/** A section's sort: the one picked for it, else one that fits its search, else the inbox-wide pick of earlier versions. */
function sortOf(section) {
  const picked = stored(`sort:${section.title}`, undefined)
  if (picked !== undefined && SORTS[picked]) return picked
  if (/(^|\s)is:merged\b/.test(section.query ?? '')) return 'merged-desc'
  if (/(^|\s)review-requested:/.test(section.query ?? '')) return 'waiting-desc'
  const legacy = stored('inbox-sort', '')
  return SORTS[legacy] ? legacy : ''
}
// stacks are reviewed bottom-up, so each stack's PRs form one block, lowest first; sizes add up per stack
const blocksOf = items => {
  const [, value, dir] = SORTS[sortBy]
  return stackBlocks(items, value, dir, sortBy.startsWith('size'))
}
let focusKey = ''
// items updated before the first visit count as seen, so day one doesn't start with everything unread
const firstVisit = stored('inbox-seen-since', null) === null
const seenSince = stored('inbox-seen-since', null) ?? (store('inbox-seen-since', Date.now()), Date.now())

// a bare number opens in the repository picked above, else the one most of the inbox is in
function homeRepo() {
  if (repoFilter) return repoFilter
  const counts = new Map()
  for (const item of (data.sections ?? []).flatMap(s => s.items)) counts.set(item.repo, (counts.get(item.repo) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
}
const parsePr = text => {
  const m = text.match(/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/) ?? text.match(/graphite\.(?:com|dev)\/github\/pr\/([\w.-]+\/[\w.-]+)\/(\d+)/) ?? text.match(/^([\w.-]+\/[\w.-]+)#(\d+)$/)
  if (m) return { repo: m[1], number: Number(m[2]) }
  const n = text.match(/^#?(\d{1,7})$/)
  return n && homeRepo() ? { repo: homeRepo(), number: Number(n[1]) } : null
}
const reviewUrl = (repo, number) => `/review?repo=${encodeURIComponent(repo)}&pr=${number}&t=${encodeURIComponent(token)}`
const keyOf = item => `${item.repo}#${item.number}`
const isUnread = item => Date.parse(item.updatedAt) > Math.max(seenSince, stored(`seen:${keyOf(item)}`, 0))

function ago(at) {
  const minutes = Math.round((Date.now() - at) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.round(hours / 24)
  // short enough for the fixed time column; the full date is in the cell's tooltip
  if (days < 30) return `${days}d`
  return days < 365 ? `${Math.round(days / 30.4)}mo` : `${Math.round(days / 365)}y`
}

function labelInk(color) {
  const [r, g, b] = [0, 2, 4].map(i => Number.parseInt(color.slice(i, i + 2), 16))
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1f2328' : '#ffffff'
}

const avatar = url => (/^https:\/\/([a-z0-9-]+\.)*githubusercontent\.com\//.test(url ?? '') ? `<img class="avatar" src="${esc(url)}" alt="">` : '<span class="avatar"></span>')

const CI = {
  SUCCESS: ['ok', '✓', 'Checks passed'],
  FAILURE: ['bad', '✕', 'Checks failed'],
  ERROR: ['bad', '✕', 'Checks errored'],
  PENDING: ['wait', '●', 'Checks running'],
  EXPECTED: ['wait', '●', 'Checks expected'],
}
const DECISION = {
  APPROVED: ['ok', '✓', 'Approved'],
  CHANGES_REQUESTED: ['bad', '±', 'Changes requested'],
  REVIEW_REQUIRED: ['wait', '○', 'Review required'],
}
const BUBBLE = '<svg viewBox="0 0 16 16" width="7" height="7" fill="currentColor" aria-hidden="true"><path d="M1 2.75C1 1.78 1.78 1 2.75 1h10.5c.97 0 1.75.78 1.75 1.75v7.5A1.75 1.75 0 0 1 13.25 12H9.06l-2.57 2.57A1.46 1.46 0 0 1 4 13.54V12H2.75A1.75 1.75 0 0 1 1 10.25Z"/></svg>'
// a reviewer's mark on their avatar: class, glyph, words
const REVIEW_MARKS = {
  APPROVED: ['ok', '✓', 'approved'],
  CHANGES_REQUESTED: ['bad', '±', 'requested changes'],
  COMMENTED: ['said', BUBBLE, 'commented'],
  DISMISSED: ['said', '', 'review dismissed'],
  REQUESTED: ['wait', '', 'review requested, not reviewed yet'],
}

/** Avatars of the PR's reviewers, each marked with where their review stands. */
function reviewersCell(item) {
  const list = reviewerList(item)
  const words = r =>
    `${r.name}: ${r.earlier ? `review requested again (${REVIEW_MARKS[r.earlier]?.[2] ?? r.earlier.toLowerCase()} before)` : (REVIEW_MARKS[r.state]?.[2] ?? r.state.toLowerCase())}`
  // four fit the column; past that, three and a count
  const shown = list.length > 4 ? list.slice(0, 3) : list
  const rest = list.slice(shown.length)
  return `<span class="pr-reviewers">${shown
    .map(r => {
      const [kind, glyph] = REVIEW_MARKS[r.state] ?? ['said', '']
      const url = item.avatars?.[r.name] ?? (r.name === data.viewer?.login ? data.viewer.avatarUrl : '')
      return `<span class="rv rv-${kind}" title="${esc(words(r))}">${avatar(url)}<span class="rv-mark">${glyph}</span></span>`
    })
    .join('')}${rest.length ? `<span class="rv-more" title="${esc(rest.map(words).join('\n'))}">+${rest.length}</span>` : ''}<span class="sr-only">${esc(list.map(words).join(', '))}</span></span>`
}

const REASONS = {
  author: 'Your PR',
  comment: 'Comment',
  mention: 'Mention',
  team_mention: 'Team mention',
  review_requested: 'Review requested',
  state_change: 'State change',
  assign: 'Assigned',
  manual: 'Subscribed',
  subscribed: 'Subscribed',
}
const icon = ([kind, mark, title]) => `<span class="mark ${kind}" title="${title}">${mark}</span>`

function matches(item) {
  if (repoFilter && item.repo !== repoFilter) return false
  const query = $('#filter').value.trim().toLowerCase()
  return !query || [item.title, item.author, item.headRefName, `#${item.number}`].some(text => (text ?? '').toLowerCase().includes(query))
}

// names Apple's on-device model gave stacks whose titles share no topic, by their titles; '' when it gave none
const stackNames = new Map()
let namesDue = false

function modelName(titles) {
  const key = titles.join('\n')
  if (!stackNames.has(key)) {
    stackNames.set(key, '')
    post('/api/stack-name', { titles })
      .then(r => {
        if (!r?.name) return
        stackNames.set(key, r.name)
        if (namesDue) return
        namesDue = true
        setTimeout(() => ((namesDue = false), render()), 50)
      })
      .catch(() => {})
  }
  return stackNames.get(key)
}

function blockHtml(block) {
  if (block.length < 2) return prRow(block[0])
  const [first] = block
  // the topic every title starts with shows once in the header, so the rows show what tells them apart
  const prefix = sharedPrefix(block.map(i => i.title))
  const [, value, dir, label] = SORTS[sortBy]
  const at = label && blockValue(block, value, dir)
  const authors = [...new Map(block.map(i => [i.author, i.avatar])).entries()]
  const who = authors.length === 1 ? authors[0][0] : `${authors.length} people`
  const topic = prefix.replace(/[\s:|/–—-]+$/, '')
  const suggested = !topic && modelName(block.map(i => i.title))
  const name = topic
    ? esc(topic)
    : suggested
      ? `<span title="Named on this Mac by Apple Intelligence from the PR titles">${esc(suggested)}</span>`
      : 'Stack'
  // collapsed per stack (its lowest PR), so it stays collapsed as PRs are added on top
  const key = `stack:${first.repo}#${first.stack.root}`
  const closed = collapsed.has(key)
  const updated = closed ? block.filter(isUnread).length : 0
  return `<div class="stack-block${closed ? ' closed' : ''}">
    <div class="stack-head">
      <button type="button" class="stack-toggle" data-toggle="${esc(key)}" aria-expanded="${!closed}" title="${closed ? 'Show' : 'Hide'} this stack's PRs"><span class="chevron-icon">›</span></button>
      <a class="stack-link" href="${esc(reviewUrl(first.repo, first.number))}" data-key="${esc(key)}" title="Open the lowest of these PRs">
        <span class="avatars" title="${esc(authors.map(([name]) => name).join(', '))}">${authors.map(([, url]) => avatar(url)).join('')}</span>
        <span class="pr-main"><span class="pr-title"><span class="stack-icon">≡</span>${name}</span>
          <span class="pr-meta muted">${esc(who)} · ${esc(first.repo)} · ${block.length} of its ${first.stack.size} PRs${updated ? ` · <span class="updated">${updated} updated</span>` : ''}</span></span>
        ${at ? `<span class="pr-time muted" title="${esc(`${label} ${new Date(at).toLocaleString()}`)}">${ago(Date.parse(at))}</span>` : '<span></span>'}
      </a>
    </div>
    ${closed ? '' : block.map(item => prRow(item, prefix, authors.length > 1)).join('')}
  </div>`
}

/** One PR; inside a stack (`prefix` given) it is one compact line, as the stack's header names the author and repo. */
function prRow(item, prefix, showAuthor) {
  const inStack = prefix !== undefined
  const viewer = data.viewer?.login
  const reReview = item.requested.includes(viewer) && item.reviews.some(r => r.login === viewer)
  const labels = item.labels
    .slice(0, 2)
    .map(l => `<span class="label" data-color="${/^[0-9a-f]{6}$/i.test(l.color) ? l.color : '8b949e'}" title="${esc(l.description ?? l.name)}">${esc(l.name)}</span>`)
    .join('')
  const more = item.labels.length > 2 ? `<span class="label label-more" title="${esc(item.labels.slice(2).map(l => l.name).join(', '))}">+${item.labels.length - 2}</span>` : ''
  const state =
    item.state === 'MERGED' ? '<span class="badge merged">Merged</span>' : item.state === 'CLOSED' ? '<span class="badge closed">Closed</span>' : item.isDraft ? '<span class="badge">Draft</span>' : ''
  const meta = inStack
    ? `${showAuthor ? `${esc(item.author)} · ` : ''}#${item.number}`
    : `${esc(item.author)} · ${esc(item.repo)} #${item.number}`
  return `<a class="pr-row${inStack ? ' in-stack' : ''}${isUnread(item) ? ' unread' : ''}" href="${esc(reviewUrl(item.repo, item.number))}" data-key="${esc(keyOf(item))}" data-updated="${esc(item.updatedAt)}">
    <span class="unread-dot" title="Updated since you last opened it"></span>
    ${inStack ? '' : avatar(item.avatar)}
    <span class="pr-main"><span class="pr-title" title="${esc(item.title)}">${esc(withoutPrefix(item.title, prefix ?? ''))}</span>
      <span class="pr-meta muted">${meta}${reReview ? ' · <span class="re-review">re-review</span>' : ''}</span></span>
    <span class="pr-tags">${state}${labels}${more}</span>
    ${reviewersCell(item)}
    <span class="pr-stack" title="${item.stack ? `Layer ${item.stack.layer} of a stack of ${item.stack.size} PRs` : ''}">${item.stack ? `<span class="stack-icon">≡</span>${item.stack.layer}/${item.stack.size}` : ''}</span>
    <span class="pr-threads" title="Unresolved review threads">${item.openThreads ? `💬 ${item.openThreads}` : ''}</span>
    <span class="pr-icon">${item.state === 'OPEN' && DECISION[item.reviewDecision] ? icon(DECISION[item.reviewDecision]) : ''}</span>
    <span class="pr-icon">${CI[item.ci] ? icon(CI[item.ci]) : ''}</span>
    <span class="stat"><span class="add">+${item.additions}</span> <span class="del">−${item.deletions}</span></span>
    ${timeCell(item)}
  </a>`
}

function timeCell(item) {
  const [, value, , label = 'Updated'] = SORTS[sortBy]
  const at = label === 'Updated' ? item.updatedAt : value(item)
  return `<span class="pr-time muted" title="${esc(at ? `${label} ${new Date(at).toLocaleString()}` : label === 'Review requested' ? 'No review requested' : '')}">${at ? ago(Date.parse(at)) : '–'}</span>`
}

// who did what since you last read it, and their latest words (server/activity.mjs)
const whatHtml = what =>
  what
    ? `<span class="what">${what.actors.length ? `<span class="avatars">${what.actors.slice(0, 3).map(a => avatar(a.avatarUrl)).join('')}</span>` : ''}<span class="what-text">${esc(what.summary)}</span>${what.quote ? `<span class="what-quote">“${esc(what.quote)}”</span>` : ''}</span> · `
    : ''

function activityRow(note) {
  return `<a class="pr-row activity" href="${esc(reviewUrl(note.repo, note.number))}" data-key="n${esc(note.id)}" data-note="${esc(note.id)}">
    <span class="unread-dot"></span>
    <span class="badge reason">${esc(note.what?.mine ? REASONS.author : (REASONS[note.reason] ?? note.reason))}</span>
    <span class="pr-main"><span class="pr-title">${esc(note.title)}</span><span class="pr-meta muted">${whatHtml(note.what)}${esc(note.repo)} #${note.number}</span></span>
    <span class="pr-time muted" title="${esc(new Date(note.updatedAt).toLocaleString())}">${ago(Date.parse(note.updatedAt))}</span>
    <button class="btn icon invisible" data-read="${esc(note.id)}" title="Mark as read">✓</button>
  </a>`
}

function sectionsShown() {
  const sections = (data.sections ?? []).map((s, i) => {
    const items = s.items.filter(matches)
    sortBy = sortOf(s)
    return {
      key: `s:${s.title}`,
      title: s.title,
      query: s.query,
      lazy: s.lazy,
      unloaded: s.unloaded,
      counted: s.showCount !== false && !s.unloaded,
      sort: sortBy,
      error: s.error,
      total: s.count,
      shown: items.length,
      rows: blocksOf(items).map(blockHtml),
      index: i,
    }
  })
  const notes = (data.activity ?? []).filter(n => (!repoFilter || n.repo === repoFilter) && matches({ ...n, author: '', headRefName: '', labels: [] }))
  const activity = { key: 'activity', title: 'Activity on your work', counted: true, error: data.activityError, total: notes.length, shown: notes.length, rows: notes.map(activityRow) }
  // where Edit sections put it; by default right after the first section, as new comments matter about as much as review requests
  const at = Math.min(data.activityAt ?? 1, sections.length)
  return [...sections.slice(0, at), activity, ...sections.slice(at)]
}

// what had keyboard focus in the list, found again after a redraw
const FOCUS_KEYS = ['data-key', 'data-toggle', 'data-sort-section', 'data-read', 'data-goto']
function focusedKey() {
  const el = document.activeElement
  if (!el?.closest('#sections, #nav-list')) return null
  const attr = FOCUS_KEYS.find(a => el.hasAttribute(a))
  const section = el.closest('section')?.id
  return attr && `${section ? `#${CSS.escape(section)} ` : '#nav-list '}[${attr}="${CSS.escape(el.getAttribute(attr))}"]`
}

function render() {
  const refocus = focusedKey()
  renderLists()
  if (refocus) document.querySelector(refocus)?.focus({ preventScroll: true })
  for (const el of visibleRows()) el.classList.toggle('focused', rowKey(el) === focusKey)
  restorePlace()
}

// back from a PR (esc), the inbox is where you left it: the same row highlighted, at the same height on screen
const PLACE = 'inbox-place'
let place = JSON.parse(sessionStorage.getItem(PLACE) ?? 'null')
addEventListener('pagehide', () => {
  const row = visibleRows().find(r => rowKey(r) === focusKey)
  sessionStorage.setItem(PLACE, JSON.stringify({ key: focusKey, top: row?.getBoundingClientRect().top ?? 0, y: scrollY }))
})
function restorePlace() {
  if (!place || !visibleRows().length) return
  const row = visibleRows().find(r => rowKey(r) === place.key)
  // a PR that left its section (reviewed, merged) leaves the page where it was
  if (row) {
    setFocus(row)
    scrollBy(0, row.getBoundingClientRect().top - place.top)
  } else scrollTo(0, place.y)
  place = null
}

// the icon turns at once; the server's answer says when the new search is in
function refreshNow() {
  $('[data-act="refresh"]').classList.add('spinning')
  api('/api/inbox?force=1&v=-1').then(update, () => {})
}
// "4 min ago" keeps counting while nothing new arrives
setInterval(() => data.at && showFreshness($('#status'), $('[data-act="refresh"]'), { ...data, note: data.preparing }), 30_000)

function renderLists() {
  $('#viewer').textContent = data.viewer?.login ? `@${data.viewer.login}` : ''
  showFreshness($('#status'), $('[data-act="refresh"]'), { ...data, note: data.preparing })
  const problem = $('#problem')
  problem.hidden = !data.error
  problem.innerHTML = data.error ? `<strong>${esc(data.error)}</strong>${data.fix ? ` Run <code>${esc(data.fix)}</code> in a terminal, then refresh.` : ' Showing the last known state.'}` : ''

  const repos = [...new Set([...(data.sections ?? []).flatMap(s => s.items.map(i => i.repo)), ...(repoFilter ? [repoFilter] : [])])].sort()
  $('#repo-filter').innerHTML = `<option value="">All repositories</option>${repos.map(r => `<option value="${esc(r)}"${r === repoFilter ? ' selected' : ''}>${esc(r)}</option>`).join('')}`

  const sections = sectionsShown()
  const wanted = parsePr($('#filter').value.trim())
  $('#open-pr').hidden = !wanted
  if (wanted) {
    $('#open-pr').href = reviewUrl(wanted.repo, wanted.number)
    $('#open-pr').innerHTML = `<span>Open <strong>${esc(wanted.repo)}#${wanted.number}</strong> with its stack</span><kbd class="keys">↵</kbd>`
  }
  $('#nav-list').innerHTML = sections
    .map(s => `<button class="nav-item" data-goto="${esc(s.key)}"><span>${esc(s.title)}</span><span class="muted">${s.counted ? s.shown : ''}</span></button>`)
    .join('')
  paintOtto()
  $('#sections').innerHTML = sections
    .map(s => {
      const closed = s.lazy ? !opened.has(s.key) || (!s.unloaded && !s.shown) : collapsed.has(s.key) || !s.shown
      const capped = s.total > s.shown && !$('#filter').value && !repoFilter && s.key !== 'activity' ? `<div class="more muted">Showing the latest ${s.shown} of ${s.total}.</div>` : ''
      return `<section class="box${closed ? ' closed' : ''}${!s.shown && !s.unloaded ? ' empty' : ''}" id="${esc(s.key)}">
        <header data-toggle="${esc(s.key)}"><span class="chevron-icon">›</span><strong>${esc(s.title)}</strong><span class="muted">${s.counted ? s.shown : ''}</span>${s.error ? `<span class="error" title="${esc(s.error)}">⚠ ${esc(s.error)}</span>` : ''}${
          s.sort === undefined
            ? ''
            : `<select class="section-sort" data-sort-section="${esc(s.title)}" aria-label="Sort ${esc(s.title)}">${Object.entries(SORTS)
                .map(([key, [label]]) => `<option value="${key}"${key === s.sort ? ' selected' : ''}>${esc(label)}</option>`)
                .join('')}</select>`
        }</header>
        ${closed ? '' : s.unloaded ? '<div class="more muted">Loading from GitHub…</div>' : `<div class="rows">${s.rows.join('')}</div>${capped}`}
      </section>`
    })
    .join('')
  for (const el of document.querySelectorAll('.label[data-color]')) {
    el.style.setProperty('--label', `#${el.dataset.color}`)
    el.style.setProperty('--label-ink', labelInk(el.dataset.color))
  }
  document.title = `Inbox${data.sections?.[0]?.count ? ` (${data.sections[0].count})` : ''}`
}

/** Tells the server which lazy sections this window has open, so it searches them; renewed as the window polls. */
function renewOpen(now = false) {
  if (!now && Date.now() - renewedAt < 20_000) return
  const queries = (data.sections ?? []).filter(s => s.lazy && opened.has(`s:${s.title}`)).map(s => s.query)
  if (!queries.length) return
  renewedAt = Date.now()
  post('/api/section-open', { queries }).catch(() => {})
}

/** Opens or closes a section, the lazy kind on the server too. */
function setOpen(key, open) {
  const section = data.sections?.find(s => `s:${s.title}` === key)
  if (section?.lazy) {
    if (open) opened.add(key)
    else opened.delete(key)
    store('inbox-opened', [...opened])
    if (open) renewOpen(true)
  } else {
    if (open) collapsed.delete(key)
    else collapsed.add(key)
    store('inbox-collapsed', [...collapsed])
  }
}

const update = next => {
  if (next.version === data.version && next.refreshing === data.refreshing) return
  data = next
  render()
}

async function poll() {
  for (;;) {
    // the first load happens even in a background window, so it shows content when it appears
    while (document.hidden && data.at) await new Promise(resolve => document.addEventListener('visibilitychange', resolve, { once: true }))
    try {
      update(await api(`/api/inbox?v=${data.version}`))
      renewOpen()
    } catch {
      $('#status').textContent = 'The local server is not running: start it with stack-review'
      await new Promise(resolve => setTimeout(resolve, 3000))
    }
  }
}

/* sections editor */

let draft = []

function renderEditor() {
  $('#editor-rows').innerHTML = draft
    .map(
      (s, i) => s.activity ? `<div class="editor-row activity-row" data-row="${i}">
      <span class="editor-fixed"><strong>Activity on your work</strong> <span class="muted">· unread updates on PRs you take part in, from GitHub's notifications</span></span>
      <button type="button" class="btn icon invisible" data-move-row="${i}" data-step="-1" title="Move up" aria-label="Move section up"${i === 0 ? ' disabled' : ''}>↑</button>
      <button type="button" class="btn icon invisible" data-move-row="${i}" data-step="1" title="Move down" aria-label="Move section down"${i === draft.length - 1 ? ' disabled' : ''}>↓</button>
    </div>` : `<div class="editor-row" data-row="${i}">
      <input data-field="title" value="${esc(s.title)}" placeholder="Title" aria-label="Title">
      <input data-field="query" value="${esc(s.query)}" placeholder="is:pr is:open review-requested:@me" aria-label="GitHub search query">
      <label title="Fetch these PRs' code in the background"><input type="checkbox" data-field="prefetch"${s.prefetch ? ' checked' : ''}> Preload</label>
      <label title="Search GitHub for this section only while it is expanded; it starts collapsed"><input type="checkbox" data-field="lazy"${s.lazy ? ' checked' : ''}> Load when open</label>
      <label title="Show how many PRs it has, in its header and the sidebar"><input type="checkbox" data-field="showCount"${s.showCount !== false ? ' checked' : ''}> Count</label>
      <button type="button" class="btn icon invisible" data-move-row="${i}" data-step="-1" title="Move up" aria-label="Move section up"${i === 0 ? ' disabled' : ''}>↑</button>
      <button type="button" class="btn icon invisible" data-move-row="${i}" data-step="1" title="Move down" aria-label="Move section down"${i === draft.length - 1 ? ' disabled' : ''}>↓</button>
      <button type="button" class="btn icon invisible" data-remove-row="${i}" title="Remove this section">✕</button>
    </div>`,
    )
    .join('')
}

// the editor lists activity among the sections so it can be moved; it is saved apart, as its place
const ACTIVITY_AT = 1
const withActivity = (sections, at = ACTIVITY_AT) => {
  const rows = sections.map(s => ({ ...s }))
  rows.splice(Math.min(at, rows.length), 0, { activity: true })
  return rows
}

async function openEditor() {
  const config = await api('/api/config')
  draft = withActivity(config.sections, config.activityAt)
  draft.defaults = config.defaults
  $('#editor-error').textContent = ''
  renderEditor()
  $('#editor').showModal()
}

/* events */

// what j/k step through: PRs, and collapsed stacks and sections (not empty ones), so they can be opened again with x
const visibleRows = () => [...document.querySelectorAll('#sections .pr-row, #sections .stack-block.closed .stack-link, #sections section.closed:not(.empty) > header')]
// with its section, since a PR can show in several sections
const rowKey = el => `${el.closest('section')?.id}|${el.dataset.key ?? el.dataset.toggle}`

function setFocus(next) {
  if (!next) return
  for (const r of visibleRows()) r.classList.toggle('focused', r === next)
  focusKey = rowKey(next)
  // links take real focus, so Tab, Enter and screen readers agree with the highlight
  if (next.matches('a')) next.focus({ preventScroll: true })
  // a folded section's header takes no focus: let go of the last link, so Enter and redraws follow the highlight
  else if (document.activeElement?.closest('#sections')) document.activeElement.blur()
  next.scrollIntoView({ block: 'nearest' })
  warmSoon(next)
}

function moveFocus(step) {
  const rows = visibleRows()
  if (!rows.length) return
  const at = rows.findIndex(r => rowKey(r) === focusKey)
  setFocus(rows[Math.min(rows.length - 1, Math.max(0, at < 0 ? 0 : at + step))])
}

// x: folds or unfolds the stack or section of the highlighted row; the highlight stays on what you folded
function toggleFocused() {
  const el = visibleRows().find(r => rowKey(r) === focusKey)
  if (!el) return
  const toggle = el.matches('header') ? el : (el.closest('.stack-block')?.querySelector('.stack-toggle') ?? el.closest('section')?.querySelector(':scope > header'))
  const key = toggle?.dataset.toggle
  const section = el.closest('section')?.id
  if (!key || !section) return
  toggle.click()
  // folded, the highlight goes to the stack or section itself; unfolded, to its first PR
  const box = document.getElementById(section)?.querySelector(`[data-toggle="${CSS.escape(key)}"]`)?.closest('.stack-block, section')
  setFocus(visibleRows().find(r => box?.contains(r)))
}

// a PR you rest on (j/k or the mouse) has its stack built on the server before you open it
const warmed = new Set()
let dwell
function warmSoon(row) {
  clearTimeout(dwell)
  const url = row?.href ? new URL(row.href) : null
  const repo = url?.pathname === '/review' && url.searchParams.get('repo')
  const number = Number(url?.searchParams.get('pr'))
  if (!repo || !number || warmed.has(`${repo}#${number}`)) return
  dwell = setTimeout(() => {
    warmed.add(`${repo}#${number}`)
    post('/api/warm', { repo, number }).catch(() => {})
  }, 300)
}
document.addEventListener('pointerover', event => {
  const row = event.target.closest?.('#sections .pr-row, #sections .stack-link')
  if (row) warmSoon(row)
  else clearTimeout(dwell)
})
// Tab and clicks move the highlight too, so j/k go on from there
document.addEventListener('focusin', event => {
  const row = event.target.closest?.('#sections .pr-row, #sections .stack-link')
  if (row && visibleRows().includes(row) && rowKey(row) !== focusKey) {
    focusKey = rowKey(row)
    for (const r of visibleRows()) r.classList.toggle('focused', r === row)
    warmSoon(row)
  }
})

function markRead(id) {
  post('/api/notification-read', { id }).catch(() => {})
  data = { ...data, activity: (data.activity ?? []).filter(n => n.id !== id) }
}

// a clicked link takes no focus in WebKit, so the click says which row you left from
document.addEventListener('click', event => {
  const row = event.target.closest?.('#sections .pr-row, #sections .stack-link')
  if (row && visibleRows().includes(row)) focusKey = rowKey(row)
})
document.addEventListener('click', event => {
  const t = event.target
  const read = t.closest('[data-read]')
  if (read) {
    event.preventDefault()
    markRead(read.dataset.read)
    return render()
  }
  const row = t.closest('.pr-row')
  if (row) {
    if (row.dataset.note) markRead(row.dataset.note)
    else store(`seen:${row.dataset.key}`, Date.parse(row.dataset.updated))
    return
  }
  const toggle = !t.closest('select') && t.closest('[data-toggle]')
  if (toggle) {
    event.preventDefault()
    const key = toggle.dataset.toggle
    // stacks and plain sections: open unless collapsed; lazy sections: closed unless opened
    if (key.startsWith('s:') && data.sections?.some(s => s.lazy && `s:${s.title}` === key)) setOpen(key, !opened.has(key))
    else setOpen(key, collapsed.has(key))
    return render()
  }
  const goto = t.closest('[data-goto]')
  if (goto) {
    setOpen(goto.dataset.goto, true)
    render()
    document.getElementById(goto.dataset.goto)?.scrollIntoView({ block: 'start' })
    return
  }
  const act = t.closest('[data-act]')?.dataset.act
  if (act === 'refresh') refreshNow()
  if (act === 'edit-sections') openEditor()
  if (act === 'close-editor') $('#editor').close()
  if (act === 'whats-new') api('/api/whats-new?all=1').then(news => showWhatsNew(news, true), () => {})
  if (act === 'add-section') {
    draft.push({ title: '', query: 'is:pr is:open ' })
    renderEditor()
    document.querySelector('#editor-rows .editor-row:last-child input')?.focus()
  }
  if (act === 'reset-sections') {
    draft.splice(0, draft.length, ...withActivity(draft.defaults))
    renderEditor()
  }
  if (act === 'save-sections') {
    const activityAt = draft.findIndex(d => d.activity)
    const sections = draft.filter(d => !d.activity)
    post('/api/config', { sections, activityAt })
      .then(() => {
        $('#editor').close()
        // the refresh after it brings new and renamed sections
        // by query, which a rename leaves alone; sections not in the draft go last
        const rank = section => sections.findIndex(d => d.query.trim() === section.query) >>> 0
        if (data?.sections) {
          // the order and the count and load options show at once
          const options = section => {
            const d = sections.find(d => d.query.trim() === section.query)
            return d ? { ...section, showCount: d.showCount !== false, lazy: !!d.lazy } : section
          }
          data = { ...data, activityAt, sections: [...data.sections].sort((a, b) => rank(a) - rank(b)).map(options) }
          render()
        }
      })
      .catch(() => ($('#editor-error').textContent = 'Each section needs a title and a query.'))
  }
  const move = t.closest('[data-move-row]')
  if (move) {
    const from = Number(move.dataset.moveRow)
    const to = from + Number(move.dataset.step)
    draft.splice(to, 0, ...draft.splice(from, 1))
    renderEditor()
    // keep focus on the moved row's button, so it can be moved again right away
    const again = document.querySelector(`[data-move-row="${to}"][data-step="${move.dataset.step}"]`)
    ;(again?.disabled ? document.querySelector(`[data-move-row="${to}"]:not([disabled])`) : again)?.focus()
  }
  const remove = t.closest('[data-remove-row]')
  if (remove) {
    draft.splice(Number(remove.dataset.removeRow), 1)
    renderEditor()
  }
})

document.addEventListener('input', event => {
  const field = event.target.dataset.field
  if (field) {
    const row = draft[Number(event.target.closest('[data-row]').dataset.row)]
    row[field] = event.target.type === 'checkbox' ? event.target.checked : event.target.value
  }
  if (event.target.id === 'filter') render()
})

document.addEventListener('change', event => {
  const section = event.target.dataset?.sortSection
  if (section === undefined) return
  store(`sort:${section}`, event.target.value)
  render()
})

$('#repo-filter').addEventListener('change', event => {
  repoFilter = event.target.value
  store('inbox-repo', repoFilter)
  render()
})

document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.metaKey && event.target.closest('#editor')) {
    event.preventDefault()
    return document.querySelector('#editor [data-act="save-sections"]')?.click()
  }
  if (event.target.closest('input, textarea, select, dialog')) {
    // Escape hands the keys back to the list (a dialog closes itself)
    if (event.key === 'Escape' && !event.target.closest('dialog')) event.target.blur()
    if (event.target.id !== 'filter') return
    // a pasted PR link or owner/repo#123 opens that PR, wherever it is; other text opens the first PR it left
    const pr = event.key === 'Enter' && parsePr(event.target.value.trim())
    if (pr) location.href = reviewUrl(pr.repo, pr.number)
    else if (event.key === 'Enter' && event.target.value.trim()) visibleRows().find(r => r.matches('a'))?.click()
    // ↓ goes on into the list, at its first row, where j, k and ↵ carry on
    else if (event.key === 'ArrowDown' && !event.isComposing) {
      event.preventDefault()
      event.target.blur()
      setFocus(visibleRows()[0])
    }
    return
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return
  if (event.key === 'f' || event.key === '/') {
    event.preventDefault()
    $('#filter').focus()
  }
  // ↑ ↓ or j k, as in GitHub's and Gmail's lists; ↑ past the first row goes back to the filter
  if (event.key === 'j' || event.key === 'ArrowDown') {
    event.preventDefault()
    moveFocus(1)
  }
  if (event.key === 'k' || event.key === 'ArrowUp') {
    event.preventDefault()
    const first = visibleRows()[0]
    if (event.key === 'ArrowUp' && first && rowKey(first) === focusKey) $('#filter').focus()
    else moveFocus(-1)
  }
  if (event.key === 'r') refreshNow()
  // the sort of the section you are in, else of the first one
  if (event.key === 's') {
    event.preventDefault()
    const row = visibleRows().find(r => rowKey(r) === focusKey)
    ;(row?.closest('section') ?? document).querySelector('.section-sort')?.focus()
  }
  if (event.key === 'e') openEditor()
  if (event.key === 'x') toggleFocused()
  // m: marks the highlighted activity as read without opening it
  if (event.key === 'm') {
    const row = visibleRows().find(r => rowKey(r) === focusKey)
    if (row?.dataset.note) {
      moveFocus(1)
      if (focusKey === rowKey(row)) moveFocus(-1)
      markRead(row.dataset.note)
      render()
    }
  }
  // a focused link or button does its own thing on Enter
  if (event.key === 'Enter' && focusKey && !event.target.closest('a, button')) {
    const row = visibleRows().find(r => rowKey(r) === focusKey)
    // a folded section opens like x, so the highlight moves into it
    if (row?.matches('header')) toggleFocused()
    else row?.click()
  }
})

// relative times stay current without a server round trip
setInterval(() => !document.hidden && $('#status') && data.at && !data.refreshing && ($('#status').textContent = `Updated ${ago(data.at)} ago`.replace('now ago', 'just now')), 30_000)

poll()

/* updates from the app's GitHub releases */

let release = null

async function checkUpdate() {
  release = await api('/api/update').catch(() => null)
  const button = $('#update')
  button.hidden = !release?.available
  if (release?.available) {
    button.textContent = release.installing ? 'Installing…' : `Update to ${release.latest}`
    button.title = release.canInstall ? 'Install the new version and restart Stack Review' : 'Open the release on GitHub'
  }
}

$('#update').addEventListener('click', async () => {
  if (!release?.available) return
  if (!release.canInstall) return window.open(release.url, '_blank', 'noreferrer')
  if (!confirm(`Install Stack Review ${release.latest} and restart? Pending comments stay saved.`)) return
  $('#update').disabled = true
  $('#update').textContent = 'Installing…'
  const result = await post('/api/update', {}).catch(() => null)
  if (result?.ok) return ($('#update').textContent = 'Restarting…')
  $('#update').disabled = false
  $('#update').textContent = `Update to ${release.latest}`
  alert(`The update failed: ${result?.message ?? 'the review server did not answer'}`)
})

checkUpdate()
setInterval(checkUpdate, 3600_000)

/* what's new: after an update, every release since the version whose notes were last shown */

function showWhatsNew({ version, releases }, all) {
  if (!releases.length) return
  $('#whats-new-title').textContent = all ? "What's new" : `What's new in Stack Review ${version}`
  $('#whats-new-list').innerHTML = releases
    .map(r => {
      const items = r.changes.length ? r.changes.map(c => {
        const [, emoji, text] = c.match(/^(\p{Extended_Pictographic}\S*)\s+(.*)$/u) ?? [, '•', c]
        return `<li><span class="change-emoji" aria-hidden="true">${esc(emoji)}</span><span>${esc(text)}</span></li>`
      }).join('') : '<li><span class="change-emoji" aria-hidden="true">🔧</span><span>Small fixes</span></li>'
      const date = r.date ? new Date(r.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : ''
      return `<section class="release"><h3>${esc(r.version)} <span class="muted">${esc(date)}</span></h3><ul>${items}</ul></section>`
    })
    .join('')
  $('#whats-new').showModal()
}

$('#whats-new').addEventListener('close', () => post('/api/whats-new', {}).catch(() => {}))
api('/api/whats-new').then(news => showWhatsNew(news, false), () => {})
// the first inbox ever: Otto gives the ten-second tour (a fresh install has no What's new to show)
if (firstVisit) $('#welcome').showModal()

/* Otto in the sidebar: naps when nothing waits for your review, counts today's reviews, says something when clicked */

const OTTO_LINES = [
  "Otters hold hands while they sleep so they don't drift apart. Stacked PRs do the same.",
  'Every review you send today adds a stone to my pile.',
  'Small PRs are the easiest stones to stack.',
  'Press j and k to hop between PRs.',
]
let ottoSays = -1
let ottoQuiet

function paintOtto() {
  const review = (data.sections ?? []).find(s => s.query.includes('review-requested:@me'))
  const napping = !!review && !review.unloaded && !review.error && !review.items.length
  const n = stonesToday()
  const line = ottoSays >= 0 ? OTTO_LINES[ottoSays]
    : n ? `${n} review${n === 1 ? '' : 's'} sent today`
    : napping ? 'Nothing waits for your review. Otto is napping.'
    : "Hi, I'm Otto!"
  const html = `${ottoImg(napping ? 'nap' : 'hello')}<span>${esc(line)}</span>`
  // unchanged, he is left alone, so a refresh does not cut his hop short
  if ($('#otto').dataset.shown === html) return
  $('#otto').dataset.shown = html
  $('#otto').innerHTML = html
}

$('#otto').addEventListener('click', () => {
  ottoSays = (ottoSays + 1) % OTTO_LINES.length
  clearTimeout(ottoQuiet)
  ottoQuiet = setTimeout(() => {
    ottoSays = -1
    paintOtto()
  }, 6000)
  paintOtto()
  const otto = $('#otto .otto')
  otto.classList.remove('hop')
  void otto.offsetWidth
  otto.classList.add('hop')
})
