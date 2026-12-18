import hljs from 'highlight.js/lib/common'
import { diffLines, diffWordsWithSpace } from 'diff'
import DOMPurify from 'dompurify'
import { codeRuns, inCode, indentUnit, shiftLines } from './code-edit.js'
import { sharedPrefix, withoutPrefix } from './titles.js'
import './find.js'
import { showFreshness } from './freshness.js'
import { addStone, celebrate, ottoImg } from './otto.js'
import { linkKey, rememberSize, sizeOf } from './media-size.js'

const query = new URLSearchParams(location.search)
const token = query.get('t') ?? ''
const repo = query.get('repo') ?? ''
const prNumber = query.get('pr') ?? ''
// per-branch keys (they contain ':') belong to one repository; layout preferences are global
const scoped = key => (key.includes(':') ? `${repo}|${key}` : key)
const $ = selector => document.querySelector(selector)
const esc = text =>
  String(text ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])

const ICONS = {
  smiley:
    '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.75" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="5.75" cy="6.5" r="1" fill="currentColor"/><circle cx="10.25" cy="6.5" r="1" fill="currentColor"/><path d="M5.25 9.75a3.25 3.25 0 0 0 5.5 0" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  chevron: '<svg class="chevron" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M12.78 5.22a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L3.22 6.28a.75.75 0 0 1 1.06-1.06L8 8.94l3.72-3.72a.75.75 0 0 1 1.06 0Z"/></svg>',
  unfold: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="m8.177.677 2.896 2.896a.25.25 0 0 1-.177.427H8.75v1.25a.75.75 0 0 1-1.5 0V4H5.104a.25.25 0 0 1-.177-.427L7.823.677a.25.25 0 0 1 .354 0ZM7.25 10.75a.75.75 0 0 1 1.5 0V12h2.146a.25.25 0 0 1 .177.427l-2.896 2.896a.25.25 0 0 1-.354 0l-2.896-2.896A.25.25 0 0 1 5.104 12H7.25v-1.25Zm-5-2a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5ZM6 8a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1 0-1.5h.5A.75.75 0 0 1 6 8Zm2.25.75a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5ZM12 8a.75.75 0 0 1-.75.75h-.5a.75.75 0 0 1 0-1.5h.5A.75.75 0 0 1 12 8Zm2.25.75a.75.75 0 0 0 0-1.5h-.5a.75.75 0 0 0 0 1.5h.5Z"/></svg>',
  down: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M8.177 14.323a.25.25 0 0 1-.354 0l-2.896-2.896A.25.25 0 0 1 5.104 11H7.25V7.75a.75.75 0 0 1 1.5 0V11h2.146a.25.25 0 0 1 .177.427ZM2.25 5a.75.75 0 0 1 0-1.5h11.5a.75.75 0 0 1 0 1.5Z"/></svg>',
  copy: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z"/><path d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"/></svg>',
  foldUp: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M7.823 1.677a.25.25 0 0 1 .354 0l2.896 2.896A.25.25 0 0 1 10.896 5H8.75v3.25a.75.75 0 0 1-1.5 0V5H5.104a.25.25 0 0 1-.177-.427ZM13.75 11a.75.75 0 0 1 0 1.5H2.25a.75.75 0 0 1 0-1.5Z"/></svg>',
  up: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M3.47 7.78a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 0l4.25 4.25a.751.751 0 0 1-.018 1.042.751.751 0 0 1-1.042.018L9 4.81v7.44a.75.75 0 0 1-1.5 0V4.81L4.53 7.78a.75.75 0 0 1-1.06 0Z"/></svg>',
  github: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>',
  graphite: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M8 1.2 13.9 4.6v6.8L8 14.8 2.1 11.4V4.6Z"/><path d="M8 4.6 10.95 6.3v3.4L8 11.4 5.05 9.7V6.3Z" fill="currentColor" stroke="none"/></svg>',
  // a gear drawn as a dashed ring: eight teeth around a hub
  gear: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="8" cy="8" r="5.6" stroke-width="2.4" stroke-dasharray="2.2 2.2"/><circle cx="8" cy="8" r="3.6" stroke-width="1.6"/></svg>',
  comment: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M1 2.75C1 1.784 1.784 1 2.75 1h10.5c.966 0 1.75.784 1.75 1.75v7.5A1.75 1.75 0 0 1 13.25 12H9.06l-2.573 2.573A1.458 1.458 0 0 1 4 13.543V12H2.75A1.75 1.75 0 0 1 1 10.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h2a.75.75 0 0 1 .75.75v2.19l2.72-2.72a.749.749 0 0 1 .53-.22h4.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"/></svg>',
  downArrow: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M13.03 8.22a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L3.47 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018l2.97 2.97V3.75a.75.75 0 0 1 1.5 0v7.44l2.97-2.97a.75.75 0 0 1 1.06 0Z"/></svg>',
}

const LANGUAGES = {
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  vue: 'xml', svelte: 'xml', html: 'xml', svg: 'xml', xml: 'xml',
  json: 'json', css: 'css', scss: 'scss', less: 'less', md: 'markdown', yml: 'yaml', yaml: 'yaml',
  sh: 'bash', bash: 'bash', zsh: 'bash', py: 'python', go: 'go', rs: 'rust', rb: 'ruby',
  java: 'java', kt: 'kotlin', swift: 'swift', sql: 'sql', graphql: 'graphql', gql: 'graphql',
  php: 'php', c: 'c', h: 'c', cpp: 'cpp', toml: 'ini', ini: 'ini', diff: 'diff', patch: 'diff',
}

const stored = (key, fallback) => {
  try {
    const value = localStorage.getItem(scoped(key))
    return value === null ? fallback : JSON.parse(value)
  } catch {
    return fallback
  }
}
const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'
const kbd = keys => `<kbd aria-hidden="true">${keys.replace('⌘', MOD)}</kbd>`
const SAVE_KEY = kbd('⌘↵')
const SEND_KEY = kbd('⇧⌘↵')
for (const el of document.querySelectorAll('kbd[data-mod]')) el.textContent = el.textContent.replace('⌘', MOD)

const store = (key, value) => {
  try {
    if (value === undefined || value === false) localStorage.removeItem(scoped(key))
    else localStorage.setItem(scoped(key), JSON.stringify(value))
  } catch {}
}

const session = {
  get(key) {
    try {
      return JSON.parse(sessionStorage.getItem(scoped(key)) ?? 'null')
    } catch {
      return null
    }
  },
  set(key, value) {
    try {
      if (value === null) sessionStorage.removeItem(scoped(key))
      else sessionStorage.setItem(scoped(key), JSON.stringify(value))
    } catch {}
  },
}

function saveDraft() {
  if (!selected) return
  const summary = $('#summary')?.value ?? ''
  const draft = { summary, composers, describing, threadNotes }
  session.set(`draft:${selected}`, summary || composers.length || describing || threadNotes.length ? draft : null)
}

function restoreDraft() {
  const draft = session.get(`draft:${selected}`)
  $('#summary').value = draft?.summary ?? ''
  composers = draft?.composers ?? (draft?.composer ? [draft.composer] : [])
  describing = draft?.describing ?? null
  threadNotes = draft?.threadNotes ?? []
}

const prefs = {
  format: stored('format', 'split'),
  whitespace: stored('whitespace', false),
  compare: stored('compare', 'parent'),
  compareMessage: stored('compareMessage', false),
  uncommitted: { true: 'all', false: 'committed' }[stored('uncommitted', 'all')] ?? stored('uncommitted', 'all'),
}
if (prefs.format !== 'unified' && prefs.format !== 'split') prefs.format = 'split'

let state = { version: -1, rows: [] }
const drafts = new Map() // text typed into these boxes survives re-renders
let editing = null // { id } of the comment, or `pr:<number>` for the title and description
let timelineOpen = false
let mergeMethod = ''
let selected = decodeURIComponent(location.hash.replace(/^#branch=/, '')) || ''
let current = null
let renderedKey = ''
let files = []
let comments = []
let jumps = []
let commentsTab = 'pending'
let ghFilter = 'open'
let pendingJump = null
let composers = []
let threadNotes = []
const noteAt = id => threadNotes.find(n => n.id === id)
const composerAt = target => composers.find(c => !c.replyTo && sameTarget(c, target))
const composerFor = el => composers.find(c => boxKey(c) === el?.closest?.('.composer')?.dataset.box)
const lastBox = () => composers.findLast(c => !c.replyTo)
let shownHeavy = new Set()
/** A Set kept in localStorage under `key`, so folds survive a reload; the newest `limit` entries are kept. */
class SavedSet extends Set {
  constructor(key, limit = 500) {
    super(stored(key, []))
    Object.assign(this, { key, limit })
  }
  add(value) {
    super.delete(value)
    super.add(value)
    while (this.key && this.size > this.limit) super.delete(this.values().next().value)
    if (this.key) store(this.key, [...this])
    return this
  }
  delete(value) {
    const had = super.delete(value)
    if (had && this.key) store(this.key, this.size ? [...this] : undefined)
    return had
  }
  /** Replaces every entry at once, as the fold-all actions do. */
  reset(values) {
    super.clear()
    for (const v of values) super.add(v)
    store(this.key, this.size ? [...this] : undefined)
    return this
  }
}

// files folded per PR: a path, or open:<path> for a viewed file you opened again
let collapsed = new SavedSet(`folded:${selected}`)
let expansions = new Map()
let previews = new Map()
let pending = new Map()

const api = (path, init) =>
  fetch(`${path}${path.includes('?') ? '&' : '?'}t=${encodeURIComponent(token)}&repo=${encodeURIComponent(repo)}&pr=${encodeURIComponent(prNumber)}`, init).then(res => {
    if (!res.ok) throw new Error(`${res.status}`)
    return res.json()
  })

// under every comment box, as on GitHub; the box also takes pasted and dropped files (see attachFiles)
const ATTACH = '<button type="button" class="attach" data-attach title="Uploaded to GitHub with your gh sign-in, like gh pr comment --attach">Paste, drop or click to add images and videos</button>'

const newId = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36)
const ensureIds = list => list.forEach(c => (c.id ??= newId()))

const stackRows = () => state.rows.filter(row => !row.isTrunk)
const selectedRow = () => state.rows.find(row => row.branch === selected)
const viewedKey = file => `viewed:${selected}:${file.path}:${file.hash}`
const isViewed = file => stored(viewedKey(file), false) || (ownDiff() && !!selectedRow()?.pr?.viewed?.includes(file.path))
// GitHub's viewed marks belong to the PR's own diff, not to a diff against trunk or an older version
const ownDiff = () => !versionView && !commitView && prefs.compare !== 'trunk'
const cardOf = path => [...document.querySelectorAll('.file')].find(card => card.dataset.file === path)

function hash(text) {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

function select(branch) {
  if (!branch || branch === selected) return
  $('#next-up').hidden = true
  selected = branch
  history.replaceState(null, '', `${location.search}#branch=${encodeURIComponent(branch)}`)
  shownHeavy = new Set()
  collapsed = new SavedSet(`folded:${branch}`)
  expansions = new Map()
  descriptionOpen = true
  commitView = null
  versionView = null
  versionsOpen = false
  comments = stored(`comments:${branch}`, [])
  restoreDraft()
  // the PR you left goes at once: its header and description come from the stack, the diff follows from the server
  current = null
  files = []
  pending = new Map()
  previews = new Map()
  renderedKey = ''
  peek = null
  renderStack()
  window.scrollTo(0, 0)
  const seen = freshDiff(branch)
  if (seen) showDiff(seen, true)
  else renderAll()
  loadDiff(!seen)
}

/* parsing */

function parseFiles(diff) {
  const generated = state.generated ? new RegExp(state.generated) : null
  return diff
    .split(/^(?=diff --git )/m)
    .filter(chunk => chunk.startsWith('diff --git '))
    .map(chunk => {
      const lines = chunk.replace(/\n$/, '').split('\n')
      const head = /^diff --git a\/(.*) b\/(.*)$/.exec(lines[0]) ?? []
      const file = { oldPath: head[1], newPath: head[2], status: 'modified', binary: false, hunks: [], added: 0, removed: 0 }
      let i = 1
      for (; i < lines.length && !lines[i].startsWith('@@'); i++) {
        const line = lines[i]
        if (line.startsWith('new file mode')) file.status = 'added'
        else if (line.startsWith('deleted file mode')) file.status = 'deleted'
        else if (line.startsWith('rename from ')) {
          file.oldPath = line.slice(12)
          file.status = 'renamed'
        } else if (line.startsWith('rename to ')) file.newPath = line.slice(10)
        else if (line.startsWith('Binary files') || line.startsWith('GIT binary patch')) file.binary = true
        else if (line.startsWith('--- ') && line !== '--- /dev/null') file.oldPath = line.slice(4).replace(/^a\//, '')
        else if (line.startsWith('+++ ') && line !== '+++ /dev/null') file.newPath = line.slice(4).replace(/^b\//, '')
      }
      let hunk
      for (; i < lines.length; i++) {
        const line = lines[i]
        const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(line)
        if (h) {
          hunk = {
            oldStart: +h[1],
            oldLines: h[2] === undefined ? 1 : +h[2],
            newStart: +h[3],
            newLines: h[4] === undefined ? 1 : +h[4],
            heading: h[5],
            lines: [],
          }
          file.hunks.push(hunk)
          continue
        }
        if (!hunk || line.startsWith('\\')) continue
        const type = line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : 'ctx'
        if (type === 'add') file.added++
        if (type === 'del') file.removed++
        hunk.lines.push({ type, text: line.slice(1) })
      }
      file.path = file.status === 'deleted' ? file.oldPath : file.newPath
      file.hash = hash(chunk)
      file.isGenerated = generated?.test(file.path) ?? false
      file.isHeavy = file.isGenerated || file.added + file.removed > 1500 || chunk.length > 400_000
      file.language = LANGUAGES[file.path.split('.').pop()?.toLowerCase() ?? '']
      return file
    })
}

/* highlighting */

function splitHtmlLines(html) {
  const out = []
  const stack = []
  let line = ''
  const re = /(<span[^>]*>)|(<\/span>)|([^<]+)/g
  let m
  while ((m = re.exec(html))) {
    if (m[1]) {
      stack.push(m[1])
      line += m[1]
    } else if (m[2]) {
      stack.pop()
      line += m[2]
    } else {
      const parts = m[3].split('\n')
      line += parts[0]
      for (let i = 1; i < parts.length; i++) {
        out.push(line + '</span>'.repeat(stack.length))
        line = stack.join('') + parts[i]
      }
    }
  }
  out.push(line)
  return out
}

function highlight(texts, language) {
  if (!texts.length) return []
  try {
    if (language && hljs.getLanguage(language)) {
      const lines = splitHtmlLines(hljs.highlight(texts.join('\n'), { language, ignoreIllegals: true }).value)
      if (lines.length === texts.length) return lines
    }
  } catch {}
  return texts.map(esc)
}

function markHtml(html, ranges, kind) {
  if (!ranges?.length) return html
  const template = document.createElement('template')
  template.innerHTML = html
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT)
  const nodes = []
  while (walker.nextNode()) nodes.push(walker.currentNode)
  let offset = 0
  for (const node of nodes) {
    const start = offset
    const end = offset + node.data.length
    offset = end
    const hits = ranges.filter(([a, b]) => a < end && b > start)
    if (!hits.length) continue
    const fragment = document.createDocumentFragment()
    let pos = 0
    for (const [a, b] of hits) {
      const from = Math.max(a - start, 0)
      const to = Math.min(b - start, node.data.length)
      if (from > pos) fragment.append(node.data.slice(pos, from))
      const mark = document.createElement('span')
      mark.className = `word ${kind}`
      mark.textContent = node.data.slice(from, to)
      fragment.append(mark)
      pos = to
    }
    if (pos < node.data.length) fragment.append(node.data.slice(pos))
    node.replaceWith(fragment)
  }
  return template.innerHTML
}

function similarity(before, after) {
  if (before.length + after.length > 2000) return 0
  const parts = diffWordsWithSpace(before, after)
  let common = 0
  for (const part of parts) if (!part.added && !part.removed) common += part.value.trim().length
  return common / Math.max(before.trim().length, after.trim().length, 1)
}

function wordRanges(before, after) {
  const parts = diffWordsWithSpace(before, after)
  const oldRanges = []
  const newRanges = []
  let o = 0
  let n = 0
  for (const part of parts) {
    const length = part.value.length
    if (part.added) {
      if (part.value.trim()) newRanges.push([n, n + length])
      n += length
    } else if (part.removed) {
      if (part.value.trim()) oldRanges.push([o, o + length])
      o += length
    } else {
      o += length
      n += length
    }
  }
  return [oldRanges, newRanges]
}

function alignRun(dels, adds) {
  const rows = []
  let a = 0
  for (const del of dels) {
    let best = -1
    let score = 0.45
    if (dels.length * adds.length <= 2500) {
      for (let k = a; k < adds.length; k++) {
        const value = similarity(del.text, adds[k].text)
        if (value > score) {
          score = value
          best = k
        }
      }
    }
    if (best < 0) {
      rows.push([del, null])
      continue
    }
    while (a < best) rows.push([null, adds[a++]])
    rows.push([del, adds[a++]])
  }
  while (a < adds.length) rows.push([null, adds[a++]])
  return rows
}

function prepareLines(lines, language) {
  const oldSide = lines.filter(line => line.type !== 'add')
  const newSide = lines.filter(line => line.type !== 'del')
  highlight(oldSide.map(line => line.text), language).forEach((html, i) => (oldSide[i].html = html))
  highlight(newSide.map(line => line.text), language).forEach((html, i) => {
    if (newSide[i].type === 'add') newSide[i].html = html
  })
  for (let i = 0; i < lines.length; ) {
    if (lines[i].type !== 'del') {
      i++
      continue
    }
    const dels = []
    while (lines[i]?.type === 'del') dels.push(lines[i++])
    const adds = []
    while (lines[i]?.type === 'add') adds.push(lines[i++])
    const aligned = alignRun(dels, adds)
    dels[0].aligned = aligned
    for (const [del, add] of aligned) {
      if (!del || !add) continue
      const [oldRanges, newRanges] = wordRanges(del.text, add.text)
      del.html = markHtml(del.html, oldRanges, 'del')
      add.html = markHtml(add.html, newRanges, 'add')
    }
  }
  return lines
}

function numberLines(hunk) {
  let o = hunk.oldStart
  let n = hunk.newStart
  return hunk.lines.map(line => ({
    ...line,
    old: line.type === 'add' ? undefined : o++,
    new: line.type === 'del' ? undefined : n++,
  }))
}

function contextLines(text, from, to, offset) {
  const all = text.split('\n')
  if (all.at(-1) === '') all.pop()
  const out = []
  for (let n = from; n <= Math.min(to, all.length); n++) out.push({ type: 'ctx', text: all[n - 1] ?? '', old: n + offset, new: n })
  return out
}

/* rendering */

function targetOf(line) {
  return line.type === 'del' ? { side: 'old', line: line.old } : { side: 'new', line: line.new }
}

const sameTarget = (a, b) => !!a && !!b && a.path === b.path && a.side === b.side && a.line === b.line
const sameBox = (a, b) => sameTarget(a, b) && a.replyTo === b.replyTo

const covers = (range, path, target) =>
  !!range && range.path === path && range.side === target.side && (range.start ?? range.line) <= target.line && target.line <= range.line

const byPlace = (a, b) => a.path.localeCompare(b.path) || (a.line ?? 0) - (b.line ?? 0)
const isFile = c => c.kind === 'file'
const rangeLabel = c => (isFile(c) ? 'this file' : c.start && c.start !== c.line ? `lines ${c.start}–${c.line}` : `line ${c.line}`)

function lnCell(path, line, number, extra = '', column = 'new') {
  if (number === undefined) return `<td class="ln ${extra}"></td>`
  const target = targetOf(line)
  const commented = comments.some(c => c.kind !== 'thread' && covers(c, path, target))
  if (composers.some(c => !c.replyTo && covers(c, path, target))) extra += ' in-range'
  const isPending = column === 'new' && line.type !== 'del' && pending.get(path)?.has(line.new)
  return `<td class="ln ${extra}${commented ? ' commented' : ''}${isPending ? ' pending' : ''}"${isPending ? ' title="Uncommitted change"' : ''} data-path="${esc(path)}" data-side="${target.side}" data-line="${target.line}">${number}<button class="add-comment" tabindex="-1" title="Comment on this line">+</button></td>`
}

let renderedTargets = new Set()
const targetKey = t => (isFile(t) ? `${t.path}|file` : `${t.path}|${t.side}|${t.line}`)
const boxKey = t => (t.replyTo ? `${targetKey(t)}|${t.replyTo}` : targetKey(t))

function pendingCard(comment, index, note = '') {
  return `<div class="comment">${pendingMsg(comment, index, `<span>on ${rangeLabel(comment)}</span>${note}`)}</div>`
}

function pendingMsg(comment, index, extra = '') {
  return `<div class="msg"><div class="comment-head"><strong>You</strong><span class="badge">Pending</span>${comment.replyTo ? '<span>follow-up</span>' : ''}${extra}<span class="spacer"></span>
      <button class="btn invisible" data-send-now="${index}" title="Post just this comment to GitHub now">Comment now</button>
      <button class="btn invisible" data-edit="${index}">Edit</button>
      <button class="btn invisible" data-remove="${index}">Delete</button></div>
    <div class="comment-body">${bodyWithSuggestions(comment)}</div></div>`
}

// a .vue, .svelte or .html file mixes markup, styles and scripts: lines of it get the language of the <style>,
// <script> or <template> they're in, found upward in the diff's lines; failing that, the language they read as
function snippetLanguage(path, texts, line) {
  const language = LANGUAGES[path?.split('.').pop()?.toLowerCase() ?? '']
  if (language !== 'xml') return language
  const file = files.find(f => f.path === path)
  const known = new Map((file?.hunks ?? []).flatMap(h => numberLines(h).flatMap(l => (l.new === undefined ? [] : [[l.new, l.text]]))))
  expansions.get(path)?.text?.split('\n').forEach((text, i) => known.set(i + 1, text))
  for (let n = (line ?? 1) - 1; n > 0; n--) {
    const tag = known.get(n)?.match(/^<(\/?)(style|script|template)\b([^>]*)/)
    if (!tag) continue
    if (tag[1]) break
    const lang = tag[3].match(/lang=["']?(\w+)/)?.[1] ?? ''
    if (tag[2] === 'style') return { sass: 'scss', scss: 'scss', less: 'less' }[lang] ?? 'css'
    if (tag[2] === 'script') return /^ts/.test(lang) ? 'typescript' : 'javascript'
    return language
  }
  return hljs.highlightAuto(texts.join('\n'), ['xml', 'scss', 'typescript']).language ?? language
}

// the comment as written, its code highlighted: ```suggestion in the file's language, other blocks in the one they name
function writtenHtml(text, at) {
  const runs = codeRuns(text).flatMap(r =>
    r.info === null ? r.lines.map(esc) : highlight(r.lines, r.info === 'suggestion' ? snippetLanguage(at?.path, r.lines, at?.start ?? at?.line) : (LANGUAGES[r.info] ?? r.info)),
  )
  return `${runs.join('\n')}\n`
}

// a comment box with its code drawn in color by a layer under the see-through text
const highlighted = (textarea, text, at) => `<div class="hl-edit"><pre class="hl-layer" aria-hidden="true">${writtenHtml(text, at)}</pre>${textarea}</div>`

// the lines a comment box is about: a new comment's, or the thread's when replying or editing in one
const writtenAt = area => composerFor(area) ?? threadList().find(t => t.id === area.closest('[data-thread]')?.dataset.thread)

const paintWritten = area => {
  const layer = area.previousElementSibling
  if (layer?.classList.contains('hl-layer')) layer.innerHTML = writtenHtml(area.value, writtenAt(area))
}

// Tab and ⇧Tab indent the lines of a code block in a comment box, in the file's indent; elsewhere Tab moves on as usual
function indentCode(event) {
  const area = event.target
  if (event.metaKey || event.ctrlKey || event.altKey || !area.matches?.('.hl-edit textarea') || !inCode(area.value, area.selectionStart)) return false
  event.preventDefault()
  const file = files.find(f => f.path === writtenAt(area)?.path)
  const unit = indentUnit([...(file?.hunks ?? []).flatMap(h => h.lines.map(l => l.text)), ...area.value.split('\n')])
  const { selectionStart: from, selectionEnd: to, value } = area
  // insertText keeps ⌘Z working and fires input, which saves the draft and paints the code
  if (from === to && !event.shiftKey) return document.execCommand('insertText', false, unit)
  const { start, end, text } = shiftLines(value, from, to, unit, event.shiftKey)
  area.setSelectionRange(start, end)
  document.execCommand('insertText', false, text)
  const caret = Math.max(start, from - (end - start - text.length))
  if (from === to) area.setSelectionRange(caret, caret)
  else area.setSelectionRange(start, start + text.length)
  return true
}

function composerBox(composer) {
  const reply = !!composer.replyTo
  return `<div class="composer" data-box="${esc(boxKey(composer))}">
    ${highlighted(`<textarea placeholder="${`Leave a comment on ${rangeLabel(composer)}…`}">${esc(composer.text ?? '')}</textarea>`, composer.text ?? '', composer)}${ATTACH}
    <div class="actions">${composer.side === 'new' && !reply && !isFile(composer) ? '<button class="btn invisible" data-act="suggest" title="Suggest a replacement for the selected lines">± Suggest change</button>' : ''}${reply ? '' : '<button class="btn invisible" data-act="ask-ai" title="Ask Claude Code a question about these lines instead of commenting">Ask Claude</button>'}<span class="spacer"></span>
      <button class="btn" data-act="cancel" title="Esc">Cancel</button>
      <button class="btn" data-act="send-now" title="Post just this comment to GitHub now, without the rest of the review">Add single comment${SEND_KEY}</button>
      <button class="btn primary" data-act="save">${composer.existing ? 'Update comment' : pendingCount() ? 'Add review comment' : 'Start a review'}${SAVE_KEY}</button></div>
    </div>`
}

function strandedComments(path, isRendered) {
  const stranded = comments
    .map((comment, index) => ({ comment, index }))
    .filter(({ comment }) => !comment.kind && comment.path === path && !isRendered(comment))
  const composerStranded = composers.filter(c => c.path === path && !isFile(c) && !isRendered(c))
  if (!stranded.length && !composerStranded.length) return ''
  let html = `<div class="stranded"><div class="stranded-head">Comments on lines that are no longer in this diff</div>`
  for (const { comment, index } of stranded) {
    if (composerAt(comment)) continue
    html += pendingCard(comment, index)
  }
  for (const box of composerStranded) html += composerBox(box)
  return `${html}</div>`
}

const closedChanges = new Set()

function changesHtml(diff) {
  const list = parseFiles(diff)
  if (!list.length) return '<div class="placeholder">No file changes.</div>'
  return list
    .slice(0, 20)
    .map(file => {
      const head = `<details class="changes-block" data-changes-file="${esc(file.path)}" open><summary class="changes-file">${ICONS.chevron}<span class="path">${pathHtml(file.path)}</span><span class="stat"><span class="add">+${file.added}</span> <span class="del">−${file.removed}</span></span></summary>`
      if (file.binary) return `${head}<div class="placeholder">Binary file not shown</div></details>`
      if (file.isHeavy) return `${head}<div class="placeholder">Large diff not shown</div></details>`
      const rows = file.hunks
        .map(
          hunk =>
            hunkRow(false, [], `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@ ${hunk.heading}`) +
            prepareLines(numberLines(hunk), file.language)
              .map(line => `<tr class="${line.type}"><td class="ln">${line.old ?? ''}</td><td class="ln">${line.new ?? ''}</td><td class="code">${line.html ?? ''}</td></tr>`)
              .join(''),
        )
        .join('')
      return `${head}<table class="diff unified"><colgroup><col class="num"><col class="num"><col></colgroup><tbody>${rows}</tbody></table></details>`
    })
    .join('')
}

const threadList = () => selectedRow()?.pr?.threads ?? []
// resolved threads you unfolded, across the stack (thread ids are unique)
const openResolved = new SavedSet(`open-threads:${prNumber}`, 300)
const threadErrors = new Map()
let renderedThreads = new Set()
const threadLine = t => t.line ?? t.originalLine ?? 1
const isPlaced = t => !t.file && !t.outdated && !!t.line

// the rest of a resolved thread's head folds it too, like sections and stacks in the inbox
document.addEventListener('click', event => {
  const head = event.target.closest?.('.comment.gh.resolved > .comment-head')
  if (!head || event.target.closest('button, a, input, select, textarea')) return
  head.querySelector('.thread-fold')?.click()
})

function threadCard(thread) {
  const first = thread.comments[0]
  const inReview = comments.some(c => c.thread?.id === thread.id)
  const shown = !thread.resolved || openResolved.has(thread.id)
  const error = threadErrors.get(thread.id)
  const id = `data-thread="${esc(thread.id)}"`
  const buttons = (thread.resolved
    ? (thread.canToggle ? `<button class="btn invisible" data-thread-act="resolve" ${id}>Unresolve</button>` : '')
    : (inReview
        ? `<button class="btn invisible" data-thread-act="remove" ${id} title="Take your reply out of the pending review">Remove reply</button><button class="btn invisible" data-thread-act="add" ${id}>Edit reply</button>`
        : `<button class="btn invisible" data-thread-act="add" ${id}>Reply</button>`) +
      (thread.canToggle ? `<button class="btn invisible" data-thread-act="resolve" ${id}>Resolve</button>` : '')) +
    (shown && first ? commentButtons('review-comment', first) : '')
  const history = thread.comments
    .map(
      (c, i) =>
        `<div class="gh-comment">${
          i ? `<div class="gh-reply-head">${avatar({ avatarUrl: c.avatar })}<strong>${esc(c.author)}</strong><span>${esc(timeAgo(Date.parse(c.createdAt)))}</span><span class="spacer"></span>${commentButtons('review-comment', c)}</div>` : ''
        }${editing?.id === c.id ? editBox('review-comment', c) : `<div class="markdown">${suggestionsHtml(cleanHtml(c.bodyHtml), thread.path)}</div>${reactionsRow(c)}`}</div>`,
    )
    .join('')
  return `<div class="comment gh${thread.resolved ? ' resolved' : ''}" ${id}>
    <div class="comment-head">${
      thread.resolved
        ? `<button class="btn icon invisible thread-fold${shown ? '' : ' collapsed'}" data-thread-act="toggle" ${id} aria-expanded="${shown}" title="${shown ? 'Collapse' : 'Expand'} this resolved thread">${ICONS.chevron}</button>`
        : ''
    }${avatar({ avatarUrl: first?.avatar })}<strong>${esc(first?.author ?? '')}</strong>${ghBadge(first?.url)}${
      thread.outdated ? '<span class="badge">Outdated</span>' : ''
    }${thread.resolved ? '<span class="badge sent">Resolved</span>' : ''}${
      inReview ? '<span class="badge pending">Reply pending</span>' : ''
    }<span>${esc(timeAgo(Date.parse(first?.createdAt)))}</span><span>on ${rangeLabel({ kind: thread.file ? 'file' : undefined, start: thread.start, line: threadLine(thread) })}</span><span class="spacer"></span><span class="head-actions">${buttons}</span></div>
    ${shown ? `<div class="gh-thread">${history}</div>` : ''}
    ${noteBox(thread, inReview)}
    ${error ? `<div class="thread-error">${esc(error)}</div>` : ''}</div>`
}

function suggestionsHtml(html, path) {
  if (!html.includes('js-suggested-changes-blob')) return html
  const template = document.createElement('template')
  template.innerHTML = html
  for (const blob of template.content.querySelectorAll('.js-suggested-changes-blob')) {
    const rows = [...blob.querySelectorAll('tr')].map(tr => {
      const code = tr.querySelector('.blob-code-inner')
      return { del: !!code?.classList.contains('blob-code-deletion'), num: tr.querySelector('[data-line-number]')?.getAttribute('data-line-number') ?? '', text: code?.textContent ?? '' }
    })
    const box = document.createElement('div')
    box.className = 'suggestion'
    box.innerHTML = suggestionTable(rows.filter(r => r.del), rows.filter(r => !r.del), snippetLanguage(path, rows.map(r => r.text), Number(rows[0]?.num) || undefined))
    blob.replaceWith(box)
  }
  return template.innerHTML
}

function suggestionTable(del, add, language) {
  const lines = [...highlight(del.map(r => r.text), language), ...highlight(add.map(r => r.text), language)]
  const body = [...del, ...add]
    .map((r, i) => `<tr class="${r.del ? 'sg-del' : 'sg-add'}"><td class="sg-num">${esc(r.num)}</td><td class="sg-sign">${r.del ? '−' : '+'}</td><td class="sg-code">${lines[i]}</td></tr>`)
    .join('')
  return `<div class="suggestion-head">Suggested change</div><table><tbody>${body}</tbody></table>`
}

function bodyWithSuggestions(c) {
  if (!c.code || !c.text.includes('```suggestion')) return esc(c.text)
  const first = c.start ?? c.line
  const language = snippetLanguage(c.path, c.code.split('\n'), first)
  const old = c.code.split('\n').map((text, i) => ({ del: true, num: String(first + i), text }))
  return c.text
    .split(/\n?```suggestion\n([\s\S]*?)\n?```\n?/)
    .map((part, i) =>
      i % 2
        ? `<div class="suggestion">${suggestionTable(old, part.split('\n').map((text, k) => ({ del: false, num: String(first + k), text })), language)}</div>`
        : esc(part),
    )
    .join('')
}

function noteBox(thread, inReview) {
  const note = noteAt(thread.id)
  const saved = comments.find(c => c.thread?.id === thread.id)?.note
  if (!note) {
    if (saved && !thread.resolved) return `<div class="comment-body"><strong>You (pending):</strong> ${esc(saved)}</div>`
    return thread.resolved ? '' : `<div class="reply-field"><input readonly data-note-field="${esc(thread.id)}" placeholder="Reply…"></div>`
  }
  const id = `data-thread="${esc(thread.id)}"`
  return `<div class="composer thread-note" ${id}>
    ${highlighted(`<textarea placeholder="Reply…">${esc(note.text)}</textarea>`, note.text, thread)}${ATTACH}
    <div class="actions"><span class="muted hint">Esc to cancel</span>
      <button class="btn" data-thread-act="note-cancel" ${id}>Cancel</button>
      <button class="btn" data-thread-act="note-reply" ${id} title="Post this reply on GitHub now, without the rest of the review">Reply now${SEND_KEY}</button>
      <button class="btn primary" data-thread-act="note-add" ${id}>${inReview ? 'Update' : 'Add to review'}${SAVE_KEY}</button></div>
    </div>`
}

/* Claude's notes on this PR's lines, from its answers (parseNotes in server/ai.mjs): kept in the app, never posted */

const claudeNotes = () => chat.messages.flatMap(m => m.notes ?? []).filter(n => !n.dismissed && n.branch === selected)
const noteById = id => chat.messages.flatMap(m => m.notes ?? []).find(n => n.id === id)
let renderedNotes = new Set()

function claudeNoteCard(n) {
  const id = `data-claude-note="${esc(n.id)}"`
  return `<div class="comment gh claude-note" ${id}>
    <div class="comment-head"><strong>Claude</strong><span class="badge local" title="Kept in this app on your Mac, never posted to GitHub">Only on this Mac</span><span>on ${rangeLabel(n)}</span><span class="spacer"></span><span class="head-actions">
      <button class="btn invisible" data-claude-act="reply" ${id} title="Ask Claude about these lines">Reply</button>
      <button class="btn invisible" data-claude-act="use" ${id} title="Start a review comment of yours with this note">Use as my comment</button>
      <button class="btn invisible" data-claude-act="dismiss" ${id}>Dismiss</button></span></div>
    <div class="gh-comment"><div class="markdown">${n.html ? cleanHtml(n.html) : esc(n.body)}</div></div></div>`
}

function strandedNotes(path, isRendered) {
  const stranded = claudeNotes().filter(n => n.path === path && !isRendered(n))
  return stranded.length ? `<div class="stranded"><div class="stranded-head">Claude's notes on lines that are not in this diff</div>${stranded.map(claudeNoteCard).join('')}</div>` : ''
}

// files whose notes changed are drawn again
let shownNotes = []
function paintNotes() {
  const now = claudeNotes()
  if (now.map(n => n.id).join() === shownNotes.map(n => n.id).join()) return
  const paths = new Set([...shownNotes, ...now].map(n => n.path))
  shownNotes = now
  for (const path of paths) if (files.some(f => f.path === path)) rerenderFile(path)
}

// ⌘-click on a name in the diff shows where it is declared, at this PR's head, under the clicked line
let peek = null

function peekCard() {
  const { name, result: r, error } = peek
  let body = `<div class="peek-msg">Looking up <code>${esc(name)}</code>…</div>`
  if (error) body = `<div class="peek-msg">${esc(error)}</div>`
  else if (r?.external) body = `<div class="peek-msg"><code>${esc(name)}</code> comes from <code>${esc(r.external)}</code>, which isn't part of this repository.</div>`
  else if (r) {
    // shortcut: shows 200 lines from the declaration on; scroll a whole file if that turns out too short
    const lines = r.text.split('\n')
    const from = Math.max(0, r.line - 3)
    r.html ??= highlight(lines.slice(0, from + 200), LANGUAGES[r.path.split('.').pop()?.toLowerCase() ?? ''])
    body = `<div class="peek-body"><table>${r.html
      .slice(from)
      .map((html, i) => `<tr${from + i + 1 === r.line ? ' class="peek-hit"' : ''}><td class="peek-ln">${from + i + 1}</td><td class="peek-code">${html}</td></tr>`)
      .join('')}</table></div>`
  }
  const where = r && !r.external ? `<span class="peek-path">${esc(r.path)}:${r.line}</span>` : ''
  return `<div class="comment peek" data-peek-path="${esc(r?.path ?? '')}">
    <div class="comment-head"><strong>${esc(name)}</strong>${where}<span class="spacer"></span><span class="head-actions">
      ${r?.local && !r.external ? '<button class="btn" data-peek-act="editor" title="Opens this file in your own clone, which may be on another branch">Open in VS Code</button>' : ''}
      ${r && !r.external ? `<a class="btn invisible" href="https://github.com/${esc(repo)}/blob/${esc(r.sha)}/${esc(r.path)}#L${r.line}">GitHub</a>` : ''}
      <button class="btn invisible" data-peek-act="close">Close<kbd aria-hidden="true">esc</kbd></button></span></div>
    ${body}</div>`
}

/** The range of the identifier under a screen point, or null. */
function nameRangeAt(x, y) {
  const range = document.caretRangeFromPoint?.(x, y)
  const node = range?.startContainer
  if (node?.nodeType !== Node.TEXT_NODE) return null
  const text = node.textContent
  const isName = c => /[\w$]/.test(c ?? '')
  let a = range.startOffset
  let b = a
  while (isName(text[a - 1])) a--
  while (isName(text[b])) b++
  if (!/^[A-Za-z_$][\w$]*$/.test(text.slice(a, b))) return null
  range.setStart(node, a)
  range.setEnd(node, b)
  return range
}

/** The identifier under a screen point, or ''. */
const nameAt = (x, y) => nameRangeAt(x, y)?.toString() ?? ''

function setPeek(next) {
  const before = peek?.at.path
  peek = next
  if (before) rerenderFile(before)
  if (next && next.at.path !== before) rerenderFile(next.at.path)
}

// `where` ({ line, col }) is the click in the PR's version of `from`, so a local name resolves to the declaration in scope there
async function lookUp(at, from, name, where) {
  const asked = { at, name }
  setPeek(asked)
  const result = await api(`/definition?${new URLSearchParams({ branch: selected, path: from, name, ...where })}`).catch(() => ({ error: 'The review server did not answer.' }))
  if (peek !== asked) return
  setPeek(result.error ? { at, name, error: result.error } : { at, name, result })
  if (!defTip.hidden) tipDone()
}

document.addEventListener(
  'click',
  event => {
    if (!event.metaKey || event.altKey || event.shiftKey || event.ctrlKey) return
    const cell = event.target.closest?.('#diff td.code, .peek td.peek-code')
    const range = cell && nameRangeAt(event.clientX, event.clientY)
    const name = range?.toString()
    if (!name) return
    event.preventDefault()
    event.stopPropagation()
    const before = document.createRange()
    before.setStart(cell, 0)
    before.setEnd(range.startContainer, range.startOffset)
    const col = before.toString().length
    const inPeek = cell.closest('.peek')
    if (inPeek) return lookUp(peek.at, inPeek.dataset.peekPath, name, { line: cell.previousElementSibling.textContent, col })
    const ln = cell.previousElementSibling?.dataset.line ? cell.previousElementSibling : [...cell.parentElement.querySelectorAll('td.ln[data-line]')].at(-1)
    if (!ln) return
    // the server reads the PR's head, so only the new side's line numbers point into it
    lookUp({ path: ln.dataset.path, side: ln.dataset.side, line: Number(ln.dataset.line) }, ln.dataset.path, name, ln.dataset.side === 'new' ? { line: ln.dataset.line, col } : {})
  },
  true,
)

document.addEventListener('click', async event => {
  const button = event.target.closest?.('[data-peek-act]')
  if (!button) return
  if (button.dataset.peekAct === 'close') return setPeek(null)
  const { path, line } = peek.result
  const result = await api('/open-editor', { method: 'POST', body: JSON.stringify({ path, line, name: peek.name }) }).catch(() => null)
  if (!result?.ok) showError(button, result)
})

// holding ⌘ marks code as clickable and underlines the name under the mouse, as editors do
let pointer = null
function markName(held) {
  document.body.classList.toggle('cmd-held', held)
  if (!globalThis.Highlight || !CSS.highlights) return
  const cell = held && pointer && document.elementFromPoint(...pointer)?.closest('#diff td.code, .peek td.peek-code')
  const range = cell && nameRangeAt(...pointer)
  if (range && cell.contains(range.startContainer)) CSS.highlights.set('definition-name', new Highlight(range))
  else CSS.highlights.delete('definition-name')
}
for (const type of ['keydown', 'keyup']) addEventListener(type, event => markName(event.metaKey))
addEventListener('mousemove', event => {
  pointer = [event.clientX, event.clientY]
  if (event.metaKey || document.body.classList.contains('cmd-held')) markName(event.metaKey)
})
addEventListener('blur', () => markName(false))

// until you have used it once, a tip above the diff says how to see a definition
const defTip = $('#def-tip')
const tipDone = () => {
  store('definition-tip-done', true)
  defTip.hidden = true
}
defTip.hidden = stored('definition-tip-done', false)
defTip.querySelector('kbd').textContent = MOD.replace('+', '')
defTip.querySelector('button').addEventListener('click', tipDone)

function strandedThreads(path, isRendered, openOnly = false) {
  const stranded = threadList().filter(t => !t.file && t.path === path && !isRendered(t) && !(openOnly && t.resolved))
  if (!stranded.length) return ''
  return `<div class="stranded"><div class="stranded-head">GitHub threads on lines that are not in this diff</div>${stranded.map(threadCard).join('')}</div>`
}

function threadRows(path, targets, colspan) {
  let html = ''
  const row = (content, side) =>
    colspan === 4
      ? side === 'old'
        ? `<tr class="thread"><td colspan="2">${content}</td><td colspan="2" class="thread-gap"></td></tr>`
        : `<tr class="thread"><td colspan="2" class="thread-gap"></td><td colspan="2">${content}</td></tr>`
      : `<tr class="thread"><td colspan="${colspan}">${content}</td></tr>`
  for (const target of targets) {
    const at = { path, ...target }
    renderedTargets.add(targetKey(at))
    for (const thread of threadList().filter(t => isPlaced(t) && t.path === path && t.side === at.side && t.line === at.line)) {
      renderedThreads.add(thread.id)
      html += row(threadCard(thread), target.side)
    }
    if (at.side === 'new')
      for (const n of claudeNotes().filter(n => n.path === path && n.line === at.line)) {
        renderedNotes.add(n.id)
        html += row(claudeNoteCard(n), 'new')
      }
    for (const comment of comments.filter(c => c.kind !== 'thread' && sameTarget(c, at))) {
      if (composerAt(at)) continue
      html += row(pendingCard(comment, comments.indexOf(comment)), target.side)
    }
    const box = composerAt(at)
    if (box) html += row(composerBox(box), target.side)
    // full width so code stays readable, but pushed to the column that was clicked in split view
    if (peek && sameTarget(peek.at, at)) html += `<tr class="thread"><td colspan="${colspan}"${colspan === 4 && at.side === 'new' ? ' class="peek-right"' : ''}>${peekCard()}</td></tr>`
  }
  return html
}

const isHalf = file => prefs.format === 'split' && (file.status === 'added' || file.status === 'deleted')

function lineRows(file, lines, split) {
  let html = ''
  if (isHalf(file)) {
    for (const line of lines) {
      html += `<tr class="${line.type}">${lnCell(file.path, line, line.new ?? line.old, '', line.new === undefined ? 'old' : 'new')}<td class="code">${line.html ?? ''}</td></tr>`
      html += threadRows(file.path, [targetOf(line)], 2)
    }
    return html
  }
  if (!split) {
    for (const line of lines) {
      html += `<tr class="${line.type}">${lnCell(file.path, line, line.old, '', 'old')}${lnCell(file.path, line, line.new)}<td class="code">${line.html ?? ''}</td></tr>`
      html += threadRows(file.path, [targetOf(line)], 3)
    }
    return html
  }
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]
    if (line.type === 'ctx') {
      html += `<tr>${lnCell(file.path, line, line.old, '', 'old')}<td class="code old">${line.html}</td>${lnCell(file.path, line, line.new)}<td class="code">${line.html}</td></tr>`
      html += threadRows(file.path, [targetOf(line)], 4)
      i++
      continue
    }
    const dels = []
    while (lines[i]?.type === 'del') dels.push(lines[i++])
    const adds = []
    while (lines[i]?.type === 'add') adds.push(lines[i++])
    const aligned = dels[0]?.aligned ?? adds.map(add => [null, add])
    for (const [del, add] of aligned) {
      const left = del
        ? `${lnCell(file.path, del, del.old, 'del', 'old')}<td class="code old del">${del.html}</td>`
        : '<td class="ln empty"></td><td class="code old empty"></td>'
      const right = add
        ? `${lnCell(file.path, add, add.new, 'add')}<td class="code add">${add.html}</td>`
        : '<td class="ln empty"></td><td class="code empty"></td>'
      html += `<tr>${left}${right}</tr>`
      html += threadRows(file.path, [del && targetOf(del), add && targetOf(add)].filter(Boolean), 4)
    }
  }
  return html
}

const EXPAND_STEP = 20

function hunkRow(split, buttons, label, half = false) {
  const numbers = split || half ? 1 : 2
  const expandCell = buttons.length
    ? `<td class="expand" colspan="${numbers}">${buttons.map(b => `<button type="button" data-expand="${b.key}" title="${esc(b.title)}" aria-label="${esc(b.title)}">${b.icon}</button>`).join('')}</td>`
    : `<td colspan="${numbers}"></td>`
  return `<tr class="hunk">${expandCell}<td class="heading" colspan="${split ? 3 : 1}">${esc(label)}</td></tr>`
}

function fileComments(path, openOnly = false) {
  const at = { path, kind: 'file' }
  let html = ''
  for (const thread of threadList().filter(t => t.file && t.path === path && !(openOnly && t.resolved))) {
    renderedThreads.add(thread.id)
    html += threadCard(thread)
  }
  for (const comment of comments.filter(c => isFile(c) && c.path === path)) {
    if (composerAt(at)) continue
    html += pendingCard(comment, comments.indexOf(comment))
  }
  const box = composerAt(at)
  if (box?.existing) html += composerBox(box)
  return html ? `<div class="file-comments">${html}</div>` : ''
}

function fileOverlay(path) {
  const box = composerAt({ path, kind: 'file' })
  return box && !box.existing ? `<div class="file-composer">${composerBox(box)}</div>` : ''
}

function fileBody(file) {
  renderedTargets = new Set()
  renderedThreads = new Set()
  renderedNotes = new Set()
  const top = fileComments(file.path)
  const body = fileBodyInner(file)
  return top + strandedComments(file.path, c => renderedTargets.has(targetKey(c))) + strandedThreads(file.path, t => renderedThreads.has(t.id)) + strandedNotes(file.path, n => renderedNotes.has(n.id)) + body
}

function svgPreview(file) {
  const shot = previews.get(file.path)
  if (!shot) {
    previews.set(file.path, {})
    loadPreview(file)
    return ''
  }
  const pane = (label, text) =>
    text === undefined ? '' : `<figure><figcaption>${label}</figcaption><img alt="${label}" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}"></figure>`
  const html = pane('Before', shot.old) + pane('After', shot.new)
  return html ? `<div class="svg-preview">${html}</div>` : ''
}

async function loadPreview(file) {
  const map = previews
  const read = params => api(`/file?${new URLSearchParams(params)}`).then(r => r.text).catch(() => undefined)
  const [old, now] = await Promise.all([
    file.status === 'added' ? undefined : read({ branch: selected, path: file.oldPath ?? file.path, ref: current?.mode === 'uncommitted' ? 'HEAD' : (current?.base ?? '') }),
    file.status === 'deleted' ? undefined : read({ branch: selected, path: file.path, worktree: current?.includeWorktree ? '1' : '0' }),
  ])
  if (previews !== map) return
  previews.set(file.path, { old, new: now })
  if (old !== undefined || now !== undefined) rerenderFile(file.path)
}

function fileBodyInner(file) {
  if (file.binary) return '<div class="placeholder">Binary file not shown</div>'
  if (file.isHeavy && !shownHeavy.has(file.path)) {
    return `<div class="placeholder">${file.isGenerated ? 'Generated file' : 'Large diff'} not rendered by default.
      <button class="btn" data-show="${esc(file.path)}">Load diff</button></div>`
  }
  const preview = /\.svg$/i.test(file.path) ? svgPreview(file) : ''
  if (!file.hunks.length) {
    return preview || `<div class="placeholder">${file.status === 'renamed' ? 'File renamed without changes' : 'No content changes'}</div>`
  }
  const split = prefs.format === 'split' && file.status !== 'added' && file.status !== 'deleted'
  const expanded = expansions.get(file.path) ?? { gaps: new Map(), end: 0 }
  const hasText = expanded.text !== undefined
  const canExpand = file.status !== 'added' && file.status !== 'deleted'
  const lines = n => `${n} line${n === 1 ? '' : 's'}`
  const context = (from, to) => lineRows(file, prepareLines(contextLines(expanded.text, from, to, offset), file.language), split)
  let rows = ''
  let previousEnd = 1
  let offset = 0
  file.hunks.forEach((hunk, k) => {
    const gapFrom = previousEnd
    const gapTo = hunk.newStart - 1
    const gap = gapTo - gapFrom + 1
    offset = hunk.oldStart - hunk.newStart
    const label = `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@ ${hunk.heading}`
    if (canExpand && gap > 0) {
      const reveal = expanded.all ? { top: Infinity, bottom: 0 } : (expanded.gaps.get(k) ?? { top: 0, bottom: 0 })
      const top = hasText ? Math.min(reveal.top, gap) : 0
      const bottom = hasText ? Math.min(reveal.bottom, gap - top) : 0
      const hidden = gap - top - bottom
      if (top) rows += context(gapFrom, gapFrom + top - 1)
      if (hidden) {
        const buttons =
          hidden > EXPAND_STEP
            ? [
                ...(k ? [{ key: `${k}:down`, icon: ICONS.down, title: `Expand ${EXPAND_STEP} lines down` }] : []),
                { key: `${k}:up`, icon: ICONS.foldUp, title: `Expand ${EXPAND_STEP} lines up` },
              ]
            : [{ key: `${k}:all`, icon: ICONS.unfold, title: `Expand ${lines(hidden)}` }]
        rows += hunkRow(split, buttons, label, isHalf(file))
      }
      if (bottom) rows += context(gapTo - bottom + 1, gapTo)
    } else {
      rows += hunkRow(split, [], label, isHalf(file))
    }
    rows += lineRows(file, prepareLines(numberLines(hunk), file.language), split)
    previousEnd = hunk.newStart + hunk.newLines
    offset = hunk.oldStart + hunk.oldLines - previousEnd
  })
  if (canExpand) {
    const rest = hasText ? contextLines(expanded.text, previousEnd, Infinity, offset) : null
    const end = expanded.all ? Infinity : expanded.end
    if (rest && end) rows += lineRows(file, prepareLines(rest.slice(0, end), file.language), split)
    const hidden = rest ? Math.max(0, rest.length - end) : 0
    if (!rest || hidden) {
      const button =
        !rest || hidden > EXPAND_STEP
          ? { key: 'end', icon: ICONS.down, title: `Expand ${EXPAND_STEP} lines down` }
          : { key: 'end:all', icon: ICONS.unfold, title: `Expand ${lines(hidden)}` }
      rows += hunkRow(split, [button], rest ? `${hidden} more line${hidden === 1 ? '' : 's'}` : '')
    }
  }
  const cols = split
    ? '<col class="num"><col><col class="num"><col>'
    : isHalf(file)
      ? '<col class="num"><col>'
      : '<col class="num"><col class="num"><col>'
  return `${preview}<table class="diff ${split ? 'split' : 'unified'}"><colgroup>${cols}</colgroup><tbody>${rows}</tbody></table>`
}

function bars(file) {
  const total = file.added + file.removed
  const filled = total ? Math.min(5, Math.max(1, Math.round(Math.log2(total + 1)))) : 0
  const adds = total ? Math.round((filled * file.added) / total) : 0
  return `<span class="bars">${Array.from({ length: 5 }, (_, i) => `<i class="${i < adds ? 'add' : i < filled ? 'del' : ''}"></i>`).join('')}</span>`
}

function pathHtml(path) {
  const at = path.lastIndexOf('/')
  return at < 0 ? esc(path) : `<span class="dir">${esc(path.slice(0, at + 1))}</span>${esc(path.slice(at + 1))}`
}

function isCollapsed(file) {
  if (collapsed.has(file.path)) return true
  return isViewed(file) && !collapsed.has(`open:${file.path}`)
}

function fileCard(file) {
  const viewed = isViewed(file)
  const closed = isCollapsed(file)
  const status = { added: 'Added', deleted: 'Deleted', renamed: 'Renamed' }[file.status]
  const name = file.status === 'renamed' ? `${pathHtml(file.oldPath)} → ${pathHtml(file.newPath)}` : pathHtml(file.path)
  const count = comments.filter(c => c.path === file.path).length
  const openThreadCount = threadList().filter(t => t.path === file.path && !t.resolved).length
  const side = isHalf(file) ? (file.status === 'added' ? ' half new-side' : ' half old-side') : ''
  return `<section class="file${closed ? ' collapsed' : ''}${side}${file.path === fileInView ? ' in-view' : ''}" data-file="${esc(file.path)}">
    <div class="file-head">
      <button class="btn icon invisible" data-collapse="${esc(file.path)}" title="${closed ? 'Expand' : 'Collapse'} file">${ICONS.chevron}</button>
      <span class="path" title="${esc(file.path)}">${name}</span>
      <button class="btn icon invisible" data-copy="${esc(file.path)}" title="Copy path">${ICONS.copy}</button>
      ${file.hunks.length && !file.binary && file.status !== 'added' && file.status !== 'deleted' && !expansions.get(file.path)?.all ? `<button class="btn icon invisible" data-expand="all" title="Expand all lines">${ICONS.unfold}</button>` : ''}
      ${status ? `<span class="badge">${status}</span>` : ''}
      <span class="spacer"></span>
      <span class="stat"><span class="add">+${file.added}</span> <span class="del">−${file.removed}</span>${bars(file)}</span>
      ${pending.has(file.path) ? '<span class="badge pending" title="Has uncommitted changes">Uncommitted</span>' : ''}
      ${openThreadCount ? `<span class="badge gh" title="Unresolved GitHub review threads">${openThreadCount} open thread${openThreadCount === 1 ? '' : 's'}</span>` : ''}
      ${count ? `<span class="badge pending">${count} comment${count === 1 ? '' : 's'}</span>` : ''}
      <button class="btn icon invisible" data-file-comment="${esc(file.path)}" title="Comment on this file">${ICONS.comment}</button>
      <label class="viewed-toggle"><input type="checkbox" data-viewed="${esc(file.path)}" ${viewed ? 'checked' : ''}>Viewed${kbd('v')}</label>
    </div>
    ${closed ? '' : fileOverlay(file.path)}
    <div class="file-body">${closed ? '' : fileBody(file)}</div>
  </section>`
}

const PUSH_TIP = { ahead: 'Local commits not on GitHub yet', rewritten: 'Rebased locally, needs a force push' }
const PR_DOT = { OPEN: 'Green dot: open PR', MERGED: 'Purple dot: merged PR', CLOSED: 'Red dot: closed PR' }

function laneTip(row) {
  const pr = row.pr
  return [
    row.isTrunk ? 'Trunk' : pr ? (pr.isDraft ? 'Grey dot: draft PR' : (PR_DOT[pr.state] ?? `PR ${pr.state.toLowerCase()}`)) : 'Hollow dot: no PR yet',
    row.isCurrent ? 'Ring around the dot: the checked-out branch' : '',
    row.needsRestack ? "Dotted line: not based on its parent's latest commit" : '',
  ].filter(Boolean).join('\n')
}

let titlePrefix = ''

// how the stack was made: GitHub's own stacks, gt submit, or plain PRs that target each other's branches
function stackKind() {
  const prs = state.rows.filter(r => r.pr).map(r => r.pr)
  if (prs.some(p => p.nativeStack)) return ['github', 'GitHub stack', "A stack in GitHub's native stacked pull requests"]
  if (prs.some(p => p.graphiteStack)) return ['graphite', 'Graphite stack', "Submitted with Graphite: Graphite's stack comment links these PRs"]
  if (prs.length > 1) return ['branches', 'Branch stack', 'Found from base branches: each PR targets the branch of the PR below it']
  return null
}

const waitsForYou = pr => pr?.state === 'OPEN' && !pr.viewerDidAuthor && !!pr.reviewers?.some(r => r.name === state.viewer && r.state === 'REQUESTED')

// what a PR wants from you: your requested review, your verdict, and what others wrote since you last did
function yourStatus(pr) {
  const me = state.viewer
  if (!pr || !me) return ''
  const mine = pr.reviewers?.find(r => r.name === me)?.state
  const comments = [...(pr.timeline ?? []), ...(pr.threads ?? []).flatMap(t => t.comments)]
  const last = comments.filter(c => c.author === me).map(c => c.createdAt).sort().at(-1)
  // on your own PR everything others wrote counts until you answer; elsewhere only after you took part
  const since = last ?? (pr.viewerDidAuthor ? '' : null)
  const fresh = since === null ? 0 : comments.filter(c => c.author !== me && c.createdAt > since).length
  return [
    waitsForYou(pr) ? '<span class="you review" title="Waiting for your review">Review</span>' : '',
    mine === 'APPROVED' ? '<span class="you ok" title="You approved this PR">✓</span>' : '',
    mine === 'CHANGES_REQUESTED' ? '<span class="you no" title="You requested changes">✕</span>' : '',
    fresh ? `<span class="you new" title="${fresh} comment${fresh === 1 ? '' : 's'} or review${fresh === 1 ? '' : 's'} by others since you last wrote here">${fresh} new</span>` : '',
  ].join('')
}

function renderStack() {
  const kind = stackKind()
  $('#stack-source').innerHTML = `${state.repo ? `· ${esc(state.repo)}` : ''}${kind ? ` <span class="stack-kind ${kind[0]}" title="${esc(kind[2])}">${kind[1]}</span>` : ''}`
  // a topic every title starts with shows once above the list, so the rows show what tells PRs apart
  const prefix = (titlePrefix = sharedPrefix(state.rows.filter(r => r.pr).map(r => r.pr.title)))
  const head = prefix ? `<div class="stack-prefix" title="Every PR title in this stack starts with this">${esc(prefix.trim())}</div>` : ''
  $('#stack').innerHTML =
    head +
    state.rows
      .map(row => {
        const pr = row.pr
        const stat = row.diff
          ? `<span class="stat" title="Lines added and removed against the parent branch"><span class="add">+${row.diff.added}</span> <span class="del">−${row.diff.removed}</span></span>`
          : ''
        const name = pr
          ? `<span class="title">${esc(withoutPrefix(pr.title, prefix))}</span>`
          : row.title
            ? `<span class="title">${esc(row.title)}</span>`
            : `<span class="title ${row.isTrunk ? '' : 'branch'}">${esc(row.branch)}</span>`
        const meta = [
          pr ? `<span class="num">#${pr.number}</span>` : '',
          row.needsRestack ? `<span class="restack" title="Needs a restack: not based on its parent's latest commit">↻</span>` : '',
          row.dirty ? '<span class="restack" title="Uncommitted changes in the working tree">●</span>' : '',
          row.push ? `<span class="restack" title="${PUSH_TIP[row.push]}">${row.push === 'ahead' ? '↑' : '⇅'}</span>` : '',
          stat,
        ].join('')
        // what the PR wants from you sits at the right of the title, above the size
        const marks = yourStatus(pr)
        const classes = ['row', row.isTrunk ? 'trunk' : '', row.branch === selected ? 'selected' : ''].join(' ')
        return `<div class="${classes}" data-branch="${esc(row.branch)}"${pr ? ' tabindex="0" role="button"' : ''} title="${esc(pr ? `${pr.title}\n${row.branch}` : row.branch)}">${row.lane.replace('>', `><title>${esc(laneTip(row))}</title>`)}<div class="row-text">${marks ? `<div class="row-line">${name}${marks}</div>` : name}${meta ? `<div class="row-meta">${meta}</div>` : ''}</div></div>`
      })
      .join('')
}

// Otto at the foot of the sidebar keeps an eye on how far through the files you are
function paintOtto(viewed, total) {
  const otto = $('#otto')
  otto.hidden = !total
  if (!total) return
  // your own PR gets no review from you, so r has nothing to finish there
  const line = viewed === total ? (selectedRow()?.pr?.viewerDidAuthor ? 'Every file viewed. Nice work!' : 'Every file viewed. Press r to finish your review.')
    : !viewed ? 'Reading along with you. Press v when a file is done.'
    : viewed * 2 >= total ? 'More than halfway there!'
    : 'Good start, keep going.'
  const html = `${ottoImg(viewed === total ? 'celebrate' : 'reviewing')}<span>${esc(line)}</span>`
  // unchanged, he is left alone, so a repaint does not cut his hop short
  if (otto.dataset.shown === html) return
  otto.dataset.shown = html
  otto.innerHTML = html
}

$('#otto').addEventListener('click', () => {
  const img = $('#otto .otto')
  img?.classList.remove('hop')
  void img?.offsetWidth
  img?.classList.add('hop')
})

function renderSidebar() {
  renderChecks()
  const viewedCount = files.filter(isViewed).length
  $('#files-progress').textContent = files.length ? `${viewedCount} / ${files.length} viewed` : ''
  paintOtto(viewedCount, files.length)
  $('#files-section').hidden = !files.length
  $('#files').innerHTML = files
    .map(file => {
      const at = file.path.lastIndexOf('/')
      const viewed = isViewed(file)
      return `<div class="file-item${viewed ? ' viewed' : ''}${file.path === fileInView ? ' in-view' : ''}" data-goto="${esc(file.path)}" tabindex="0" role="button" title="${esc(file.path)}">
        <span class="check">${viewed ? '✓' : pending.has(file.path) ? '<i class="dot" title="Uncommitted changes"></i>' : ''}</span>
        <span class="name"><span>${at < 0 ? '' : `<span class="muted">${esc(file.path.slice(0, at + 1))}</span>`}${esc(file.path.slice(at + 1))}</span></span>
        <span class="stat"><span class="add">+${file.added}</span> <span class="del">−${file.removed}</span></span></div>`
    })
    .join('')
  const commits = current?.commits ?? []
  $('#commits-section').hidden = !commits.length
  $('#commits').innerHTML = commits
    .map(
      c =>
        `<div class="commit${c.full === commitView ? ' active' : ''}" data-commit="${esc(c.full ?? '')}" tabindex="0" role="button" title="${esc(`${c.subject}\n${c.author}, ${timeAgo(c.when)}\nClick to see this commit on its own`)}"><code>${esc(c.sha)}</code><span>${esc(c.subject)}</span></div>`,
    )
    .join('')
  const versions = current?.versions ?? []
  $('#versions-section').hidden = versions.length < 2
  $('#versions').innerHTML = versions
    .toReversed()
    .map(
      v =>
        `<div class="commit${versionView?.to === v.number ? ' active' : ''}" data-version="${v.number}" tabindex="0" role="button" title="${esc(`${KIND_TIPS[v.kind] ?? v.kind}\n${v.sha.slice(0, 8)}: click to see what changed in this version`)}"><code>v${v.number}</code><span>${esc(versionDate(v))}</span><span class="muted">${esc(kindLabel(v))}</span></div>`,
    )
    .join('')
}

const KIND_LABELS = { seen: 'first seen', commit: 'new commits', 'force-push': 'force-pushed' }
const KIND_TIPS = {
  seen: 'The first version this app saw',
  commit: 'Commits were pushed on top of the previous version',
  'force-push': 'The branch was rewritten: rebased, restacked or amended',
}
const kindLabel = v => KIND_LABELS[v.kind] ?? v.kind
const versionDate = v => new Date(v.time * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/* versions */

let versionView = null
const versionDiffs = new Map()

function showVersion(to, from = to - 1) {
  versionView = { from, to }
  commitView = null
  const latest = current?.versions?.at(-1)?.number
  renderSidebar()
  renderHeader()
  renderCommit()
  window.scrollTo(0, 0)
}

let versionsOpen = false

function versionPicker() {
  if (current?.mode === 'uncommitted') return ''
  const versions = current?.versions ?? []
  const latest = versions.at(-1)?.number
  const view = versionView ?? { from: prefs.compare === 'trunk' ? -1 : 0, to: latest }
  const to = versions.find(v => v.number === view.to)
  const from = versions.find(v => v.number === view.from)
  const trunk = esc(state.trunk ?? 'trunk')
  const label = versionView ? (from ? `v${from.number} → v${to.number}` : `v${to.number} vs parent`) : view.from < 0 ? `vs ${trunk}` : 'vs parent'
  const fromRadio = (value, title, disabled) =>
    `<label class="from"><input type="radio" name="version-from" data-version-pick="from" value="${value}" title="${title}"${view.from === value ? ' checked' : ''}${disabled ? ' disabled' : ''}></label>`
  return `<span class="version-menu">
      <button class="btn" data-act="versions" aria-expanded="${versionsOpen}" title="What to compare: the parent branch, ${trunk}, or earlier versions of this branch">${label} ▾</button>
      ${
        versionsOpen
          ? `<div class="version-popover"><div class="version-hint"><span class="muted">Compare from on the left, to on the right</span><button class="btn small" data-act="versions-reset" title="Back to the parent branch and the latest version"${!versionView && prefs.compare !== 'trunk' ? ' disabled' : ''}>Reset</button></div><div class="version-picker">
      <div class="version-row">${fromRadio(-1, `Compare with ${trunk}`, view.to !== latest)}<span class="to"></span><span class="version-label">${trunk}</span></div>
      <div class="version-row">${fromRadio(0, 'Compare with the parent branch')}<span class="to"></span><span class="version-label">Parent branch</span></div>
      ${versions
        .map(
          v => `<div class="version-row${v.number === view.to ? ' current' : ''}">
        ${fromRadio(v.number, `Compare from v${v.number}`, v.number >= view.to)}
        <label class="to"><input type="radio" name="version-to" data-version-pick="to" value="${v.number}" title="Compare to v${v.number}"${v.number === view.to ? ' checked' : ''}${v.number <= view.from ? ' disabled' : ''}></label>
        <span class="version-label"><span>v${v.number} <code>${esc(v.sha.slice(0, 7))}</code>${v.number === latest ? ' <span class="badge">Latest</span>' : ''}</span>
          <span class="muted" title="${esc(KIND_TIPS[v.kind] ?? '')}">${esc(versionDate(v))} · ${esc(kindLabel(v))}</span></span></div>`,
        )
        .join('')}
    </div></div>`
          : ''
      }
    </span>`
}

function pickVersions(from, to) {
  const latest = current?.versions?.at(-1)?.number
  if (from > 0 || (to && to !== latest)) return showVersion(to, Math.max(from, 0))
  versionView = null
  const compare = from < 0 ? 'trunk' : 'parent'
  if (prefs.compare !== compare) return setPref('compare', compare)
  renderSidebar()
  renderHeader()
  renderCommit()
}

async function renderVersion() {
  const section = $('#commit-view')
  const versions = current?.versions ?? []
  const find = n => versions.find(v => v.number === n)
  const to = find(versionView.to)
  const from = find(versionView.from)
  if (!to) {
    versionView = null
    return renderCommit()
  }
  section.hidden = false
  document.body.classList.add('commit-view')
  const key = `${from?.sha ?? 'base'}:${to.sha}:${prefs.whitespace ? 1 : 0}`
  const loaded = versionDiffs.get(key)
  section.innerHTML = `<div class="commit-nav">
      <button class="btn small" data-commit="" title="Back to all changes of the branch">← All changes</button>
      <span class="muted">${from ? `Changes from v${from.number} to v${to.number}` : `All changes of v${to.number}`}</span>
    </div>
    ${loaded?.note ? `<div class="version-note muted">${loaded.note}</div>` : ''}
    <div class="changes-body">${loaded?.html ?? '<div class="placeholder">Loading…</div>'}</div>`
  if (loaded) return
  const ws = prefs.whitespace ? '1' : '0'
  const result = await api(
    from ? `/interdiff?${new URLSearchParams({ oldBase: from.base, old: from.sha, newBase: to.base, new: to.sha, ws })}` : `/changes?${new URLSearchParams({ from: to.base, to: to.sha, ws })}`,
  ).catch(() => ({ error: 'unreachable' }))
  versionDiffs.set(key, {
    html: result.error ? '<div class="placeholder">These versions are not available any more.</div>' : changesHtml(result.diff ?? ''),
    note: result.conflict
      ? `v${from.number} doesn't apply cleanly to the newer base, so conflicting files show conflict markers.`
      : result.rebased
        ? `The branch was rebased in between; changes that came from the parent branch are left out.`
        : '',
  })
  if (versionView?.to === to.number && versionView.from === (from?.number ?? 0)) renderVersion()
}

/* single commit */

let commitView = null
const commitDiffs = new Map()

function showCommit(sha) {
  commitView = sha || null
  versionView = null
  versionsOpen = false
  renderSidebar()
  renderHeader()
  renderCommit()
  window.scrollTo(0, 0)
}

async function renderCommit() {
  if (versionView) return renderVersion()
  const section = $('#commit-view')
  const commits = current?.commits ?? []
  const at = commits.findIndex(c => c.full === commitView)
  if (at < 0) commitView = null
  section.hidden = !commitView
  document.body.classList.toggle('commit-view', !!commitView)
  if (!commitView) return
  const c = commits[at]
  const key = `${c.full}:${prefs.whitespace ? 1 : 0}`
  const older = commits[at + 1]
  const newer = commits[at - 1]
  section.innerHTML = `<div class="commit-nav">
      <button class="btn small" data-commit="" title="Back to all changes of the branch">← All changes</button>
      <span class="muted">Commit ${commits.length - at} of ${commits.length}</span>
      <button class="btn small" data-commit="${esc(older?.full ?? '')}" ${older ? '' : 'disabled'} title="Older commit">‹ Older</button>
      <button class="btn small" data-commit="${esc(newer?.full ?? '')}" ${newer ? '' : 'disabled'} title="Newer commit">Newer ›</button>
    </div>
    <div class="commit-message"><div class="commit-title">${esc(c.subject)}</div>${c.body ? `<div class="commit-body">${esc(c.body)}</div>` : ''}
      <div class="muted commit-meta"><code>${esc(c.sha)}</code> · ${esc(c.author)}, ${esc(timeAgo(c.when))}</div></div>
    <div class="changes-body">${commitDiffs.get(key) ?? '<div class="placeholder">Loading…</div>'}</div>`
  if (commitDiffs.has(key) || !c.parent) return
  const params = new URLSearchParams({ from: c.parent, to: c.full, ws: prefs.whitespace ? '1' : '0' })
  const result = await api(`/changes?${params}`).catch(() => ({ error: 'unreachable' }))
  commitDiffs.set(key, result.error ? '<div class="placeholder">This commit\'s changes are not available.</div>' : changesHtml(result.diff ?? ''))
  if (commitView === c.full) renderCommit()
}

const MEDIA_HOSTS = /^https:\/\/([a-z0-9-]+\.)*(github\.com|githubusercontent\.com)\//i

DOMPurify.addHook('afterSanitizeAttributes', node => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noreferrer noopener')
  }
  if (node.tagName === 'IMG' || node.tagName === 'VIDEO' || node.tagName === 'SOURCE') {
    const src = node.getAttribute('src') ?? ''
    if (src && !MEDIA_HOSTS.test(src)) node.removeAttribute('src')
    node.removeAttribute('srcset')
    if (src && MEDIA_HOSTS.test(src)) viaMediaCache(node, src)
  }
})

// GitHub's media come through the local server's disk cache: its links expire within minutes, the cached file does not.
// The space is held at the size the file had last time, or by a placeholder until it first loads.
function viaMediaCache(node, src) {
  const key = linkKey(src)
  // with only its metadata WebKit paints no frame (a blank box with a play button): the #t= start makes it fetch
  // and show the first moment as the poster, a small range request to the cache
  const video = node.tagName === 'VIDEO' || node.tagName === 'SOURCE'
  node.setAttribute('src', `/media?${new URLSearchParams({ u: src, t: token })}${video ? '#t=0.1' : ''}`)
  if (node.tagName === 'SOURCE') return
  node.dataset.media = key
  if (node.tagName === 'VIDEO') node.setAttribute('preload', 'metadata')
  // a size GitHub gave (badges, resized screenshots) stands
  if (node.hasAttribute('width') || node.hasAttribute('height')) return
  const size = sizeOf(key)
  if (size) {
    node.setAttribute('width', size[0])
    node.setAttribute('height', size[1])
  } else node.classList.add('media-pending')
}

const mediaLoaded = event => {
  const el = event.target
  if (!el.dataset?.media) return
  el.classList.remove('media-pending')
  if (el.tagName === 'VIDEO') rememberSize(el.dataset.media, el.videoWidth, el.videoHeight)
  else rememberSize(el.dataset.media, el.naturalWidth, el.naturalHeight)
}
document.addEventListener('load', mediaLoaded, true)
document.addEventListener('loadedmetadata', mediaLoaded, true)
document.addEventListener(
  'error',
  event => {
    const el = event.target
    if (!el.dataset?.media) return
    // a saved page's links expire within minutes: while GitHub is asked again it stays a placeholder, since the fresh
    // links redraw it; what still fails after that shows as failed (settleFailedMedia)
    el.dataset.failed = '1'
    if (!state.refreshing) settleFailedMedia()
  },
  true,
)

const cleanHtml = html => {
  const clean = DOMPurify.sanitize(html.replace(/\sstyle=("[^"]*"|'[^']*')/gi, ''), {
    FORBID_TAGS: ['style', 'form', 'iframe', 'object', 'embed'],
    FORBID_ATTR: ['style'],
  })
  if (!clean.includes('issue-link')) return clean
  const template = document.createElement('template')
  template.innerHTML = clean
  titleRefs(template.content)
  return template.innerHTML
}

/* PRs and issues linked from a list show their state and title, as on GitHub */

const path16 = d => `<svg class="ref-icon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">${d.map(p => `<path d="${p}"/>`).join('')}</svg>`
const REF_ICONS = {
  open: path16([
    'M1.5 3.25a2.25 2.25 0 1 1 3 2.122v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.25 2.25 0 0 1 1.5 3.25Zm5.677-.177L9.573.677A.25.25 0 0 1 10 .854V2.5h1A2.5 2.5 0 0 1 13.5 5v5.628a2.251 2.251 0 1 1-1.5 0V5a1 1 0 0 0-1-1h-1v1.646a.25.25 0 0 1-.427.177L7.177 3.427a.25.25 0 0 1 0-.354ZM3.75 2.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm0 9.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm8.25.75a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Z',
  ]),
  draft: path16([
    'M3.25 1A2.25 2.25 0 0 1 4 5.372v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.251 2.251 0 0 1 3.25 1Zm9.5 14a2.25 2.25 0 1 1 0-4.5 2.25 2.25 0 0 1 0 4.5ZM2.5 3.25a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0ZM3.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm9.5 0a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM14 7.5a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0Zm0-4.25a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0Z',
  ]),
  merged: path16([
    'M5.45 5.154A4.25 4.25 0 0 0 9.25 7.5h1.378a2.251 2.251 0 1 1 0 1.5H9.25A5.734 5.734 0 0 1 5 7.123v3.505a2.25 2.25 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.95-.218ZM4.25 13.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm8.5-4.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5ZM5 3.25a.75.75 0 1 0 0 .005V3.25Z',
  ]),
  closed: path16([
    'M3.25 1A2.25 2.25 0 0 1 4 5.372v5.256a2.251 2.251 0 1 1-1.5 0V5.372A2.251 2.251 0 0 1 3.25 1Zm9.5 5.5a.75.75 0 0 1 .75.75v3.378a2.251 2.251 0 1 1-1.5 0V7.25a.75.75 0 0 1 .75-.75Zm-2.03-5.273a.75.75 0 0 1 1.06 0l.97.97.97-.97a.748.748 0 0 1 1.265.332.75.75 0 0 1-.205.729l-.97.97.97.97a.751.751 0 0 1-.018 1.042.751.751 0 0 1-1.042.018l-.97-.97-.97.97a.749.749 0 0 1-1.275-.326.749.749 0 0 1 .215-.734l.97-.97-.97-.97a.75.75 0 0 1 0-1.06ZM2.5 3.25a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0ZM3.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm9.5 0a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Z',
  ]),
  'issue-open': path16(['M8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z', 'M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Z']),
  'issue-closed': path16([
    'M11.28 6.78a.75.75 0 0 0-1.06-1.06L7.25 8.69 5.78 7.22a.75.75 0 0 0-1.06 1.06l2 2a.75.75 0 0 0 1.06 0l3.5-3.5Z',
    'M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0Zm-1.5 0a6.5 6.5 0 1 0-13 0 6.5 6.5 0 0 0 13 0Z',
  ]),
  'issue-skip': path16([
    'M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm9.78-2.22-5.5 5.5a.749.749 0 0 1-1.275-.326.749.749 0 0 1 .215-.734l5.5-5.5a.751.751 0 0 1 1.042.018.751.751 0 0 1 .018 1.042Z',
  ]),
}
const REF_MAX_AGE = 10 * 60_000
// kept on this Mac, so titles show at once; older than REF_MAX_AGE they still show while GitHub is asked again
const refTitles = new Map(Object.entries(stored('refTitles', {})))
const refsWanted = new Set()
let refsTimer = 0

function titleRefs(root) {
  for (const a of root.querySelectorAll('li a.issue-link:not(.ref-title)')) {
    const m = a.getAttribute('href')?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:pull|issues)\/(\d+)$/)
    if (!m) continue
    const key = `${m[1]}#${m[2]}`
    const ref = refTitles.get(key)
    if (!ref || Date.now() - ref.at > REF_MAX_AGE) refsWanted.add(key)
    if (!ref?.title) continue
    a.classList.add('ref-title', `ref-${ref.icon}`)
    a.innerHTML = `${REF_ICONS[ref.icon] ?? ''}${esc(ref.title)} ${esc(a.textContent)}`
  }
  if (refsWanted.size && !refsTimer) refsTimer = setTimeout(loadRefTitles, 50)
}

async function loadRefTitles() {
  const refs = [...refsWanted].slice(0, 100)
  refsWanted.clear()
  const result = await runAction({ type: 'refs-load', refs }).catch(() => null)
  refsTimer = 0
  if (!result?.ok) return
  const now = Date.now()
  // a render while this was loading asked for the same ones again
  for (const [key, ref] of Object.entries(result.data)) {
    refTitles.set(key, { ...ref, at: now })
    refsWanted.delete(key)
  }
  for (const [key, ref] of refTitles) if (now - ref.at > 7 * 86_400_000) refTitles.delete(key)
  store('refTitles', Object.fromEntries(refTitles))
  titleRefs(document)
}

/* mermaid: GitHub sends the diagram source in a placeholder its own renderer would fill */

const mermaidSvgs = new Map()
let mermaidLoad = null
let mermaidIds = 0

const loadMermaid = () =>
  (mermaidLoad ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'mermaid.js'
    script.onload = () => {
      window.mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        htmlLabels: false,
        flowchart: { htmlLabels: false },
        theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'default',
        // a diagram may not restyle the page through its init directive
        secure: ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'htmlLabels', 'flowchart', 'theme', 'themeCSS', 'themeVariables', 'fontFamily'],
      })
      resolve(window.mermaid)
    }
    script.onerror = reject
    document.head.append(script)
  }))

async function renderMermaid(el) {
  el.dataset.drawn = 'pending'
  const source = el.querySelector('[data-plain]')?.dataset.plain ?? el.querySelector('pre')?.textContent ?? el.textContent
  try {
    if (!mermaidSvgs.has(source)) {
      const { svg } = await (await loadMermaid()).render(`mermaid-${++mermaidIds}`, source)
      // mermaid's strict mode cleans labels; this pass keeps it to plain SVG plus its own styles
      mermaidSvgs.set(source, DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_TAGS: ['style'] }))
    }
    const diagram = document.createElement('div')
    diagram.className = 'mermaid-diagram'
    diagram.innerHTML = mermaidSvgs.get(source)
    el.replaceWith(diagram)
  } catch {
    el.dataset.drawn = 'failed' // the source stays readable
  }
}

// GitHub sends its renderer's placeholder, or without repo context a highlighted or plain code block
const MERMAID =
  'section[data-type="mermaid"]:not([data-drawn]), .highlight-source-mermaid:not([data-drawn]), pre[lang="mermaid"]:not([data-drawn]):not(section[data-type="mermaid"] pre)'
new MutationObserver(() => document.querySelectorAll(MERMAID).forEach(renderMermaid)).observe(document.body, {
  childList: true,
  subtree: true,
})

let descriptionHtml = null
// the full description shows by default; long ones can be collapsed
let descriptionOpen = true

// attribution lines differ by design between PR bodies and commits, so they never count as a difference
const TRAILER = /^(?:🤖 Generated with .*|Co-Authored-By: .*)$/gim
const comparable = text => (text ?? '').replace(/\r\n/g, '\n').replace(TRAILER, '').replace(/[ \t]+$/gm, '').trim()

const wordsHtml = (online, local) =>
  diffWordsWithSpace(online, local)
    .map(part => (part.removed ? (part.value.trim() ? `<del>${esc(part.value)}</del>` : '') : part.added && part.value.trim() ? `<ins>${esc(part.value)}</ins>` : esc(part.value)))
    .join('')

// the commit text line by line: similar lines show their changed words, other lines are marked whole
function changedHtml(online, local) {
  let html = ''
  let dels = []
  const lines = value => value.replace(/\n$/, '').split('\n').map(text => ({ text }))
  for (const part of diffLines(online, local)) {
    if (part.removed) {
      dels = lines(part.value)
      continue
    }
    if (part.added) {
      for (const [del, add] of alignRun(dels, lines(part.value)))
        html += del && add ? `${wordsHtml(del.text, add.text)}\n` : del ? `<del class="line">${esc(del.text)}</del>\n` : `<ins class="line">${esc(add.text)}</ins>\n`
    } else {
      html += dels.map(del => `<del class="line">${esc(del.text)}</del>\n`).join('') + esc(part.value)
    }
    dels = []
  }
  return html + dels.map(del => `<del class="line">${esc(del.text)}</del>\n`).join('')
}

function renderDescription() {
  renderDescriptionBody()
  renderTimeline()
  renderMergeBox()
}

function renderDescriptionBody() {
  const section = $('#description')
  const pr = selectedRow()?.pr
  const draftBody = !pr && current?.branch === selected ? (current?.draft?.body ?? '') : ''
  const body = pr ? (pr.bodyHtml?.trim() ?? '') : draftBody
  const showDraft = !pr && !!current?.draft
  const draft = current?.branch === selected ? current?.draft : undefined
  const differs = pr?.body !== undefined && !!draft && (comparable(pr.title) !== comparable(draft.title) || comparable(pr.body) !== comparable(draft.body))
  const compare = differs && prefs.compareMessage
  const compareToggle = section.querySelector('[data-act="compare-message"]')
  compareToggle.hidden = !differs
  compareToggle.textContent = compare ? 'Hide commit message' : 'Compare with commit message'
  section.hidden = !pr && !showDraft && !compare
  const editingPr = !!pr && editing?.id === `pr:${pr.number}`
  section.querySelector('[data-pr-act="pr-edit"]').hidden = !pr?.can?.update || editingPr
  section.querySelector('[data-act="describe"]').hidden = !!pr?.partial
  section.classList.toggle('editing', editingPr)
  if (editingPr) {
    descriptionHtml = null
    const target = section.querySelector('.description-body')
    if (!typingIn(target)) target.innerHTML = prEditor(pr)
    return renderDescriptionThreads()
  }
  section.classList.toggle('draft', !pr)
  section.classList.toggle('compare', compare)
  if (section.hidden) {
    descriptionHtml = null
    return
  }
  const key = `${pr?.partial ? 'partial' : pr ? 'html' : 'text'}:${body}:${compare ? JSON.stringify(draft) : ''}`
  if (key !== descriptionHtml) {
    descriptionHtml = key
    const target = section.querySelector('.description-body')
    if (compare) {
      target.innerHTML = `<p class="draft-note">The PR description differs from the commit message.</p><div class="description-compare">
        <div><div class="compare-head">PR description</div><div class="commit-title">${esc(pr.title)}</div>${body ? cleanHtml(body) : '<p class="muted">No description.</p>'}</div>
        <div><div class="compare-head">Commit message</div><div class="commit-title">${wordsHtml(pr.title, draft.title)}</div>${
          draft.body ? `<div class="commit-body">${changedHtml(comparable(pr.body), comparable(draft.body))}</div>` : '<p class="muted">The commit message has no body.</p>'
        }</div></div>`
    } else if (pr?.partial) {
      // the rest of the stack is still loading behind the PR you opened
      target.innerHTML = '<p class="muted">Loading this PR from GitHub…</p>'
    } else if (pr) {
      target.innerHTML = body ? cleanHtml(body) : '<p class="muted">No description provided.</p>'
    } else {
      target.innerHTML = `<p class="draft-note">Preview from the first commit's message, which becomes the PR title and description.</p>${
        body ? `<div class="commit-body">${esc(body)}</div>` : '<p class="muted">The commit message has no body.</p>'
      }`
    }
  }
  sizeDescription()
  requestAnimationFrame(sizeDescription)
  renderDescriptionThreads()
}

function sizeDescription() {
  const section = $('#description')
  if (section.hidden) return
  const inner = section.querySelector('.description-body')
  section.classList.toggle('open', descriptionOpen)
  const overflows = inner.scrollHeight > 220
  section.classList.toggle('capped', overflows && !descriptionOpen)
  const toggle = section.querySelector('.description-toggle')
  toggle.hidden = !overflows
  toggle.textContent = descriptionOpen ? 'Collapse' : 'Show all'
}

let describing = null

function renderDescriptionThreads() {
  const box = $('#description .description-threads')
  if (!box) return
  const quote = q => (q ? `<blockquote>${esc(q)}</blockquote>` : '')
  let html = ''
  comments.forEach((c, index) => {
    if (c.kind !== 'description' || describing?.index === index) return
    html += `<div class="comment"><div class="comment-head"><strong>You</strong><span class="badge">Pending</span><span>on the description</span><span class="spacer"></span>
      <button class="btn invisible" data-send-now="${index}" title="Post just this comment to GitHub now">Comment now</button><button class="btn invisible" data-describe-edit="${index}">Edit</button><button class="btn invisible" data-remove="${index}">Delete</button></div>
      <div class="comment-body">${quote(c.quote)}${esc(c.text)}</div></div>`
  })
  if (describing) {
    html += `<div class="composer">${describing.quote ? `<blockquote>${esc(describing.quote)}</blockquote>` : ''}
      <textarea placeholder="Comment on the PR description (posted in the review text, quoting your selection)…">${esc(describing.text ?? '')}</textarea>${ATTACH}
      <div class="actions"><span class="muted hint">Esc to cancel</span>
        <button class="btn" data-act="describe-cancel">Cancel</button>
        <button class="btn" data-act="describe-send" title="Post just this comment to GitHub now, without the rest of the review">Add single comment${SEND_KEY}</button>
        <button class="btn primary" data-act="describe-save">${describing.index === undefined ? 'Add comment' : 'Update comment'}${SAVE_KEY}</button></div></div>`
  }
  box.innerHTML = html
  box.hidden = !html
}

function openDescribe(quote, index) {
  const existing = index === undefined ? undefined : comments[index]
  describing = { quote: existing?.quote ?? quote, text: existing?.text ?? '', index }
  renderDescriptionThreads()
  const area = $('#description .composer textarea')
  area?.focus()
  saveDraft()
}

function saveDescribe() {
  if (!describing) return
  const text = $('#description .composer textarea')?.value.trim() ?? ''
  const { quote, index } = describing
  describing = null
  if (index !== undefined) comments.splice(index, 1)
  if (text) {
    comments.push({ kind: 'description', path: 'PR description', side: 'new', line: 0, id: Date.now(), quote, text, base: current?.parent })
  }
  persistComments()
  renderHeader()
  renderCommentViews()
  saveDraft()
}

function descriptionSelection() {
  const selection = window.getSelection()
  const body = $('#description .description-body')
  if (!selection || selection.isCollapsed || !body.contains(selection.anchorNode)) return ''
  return selection.toString().trim().slice(0, 1000)
}

const REVIEW_STATES = {
  APPROVED: ['approved', 'Approved', '✓'],
  CHANGES_REQUESTED: ['changes', 'Requested changes', '±'],
  COMMENTED: ['commented', 'Commented', '💬'],
  DISMISSED: ['dismissed', 'Review dismissed', '–'],
  PENDING: ['requested', 'Review pending', '…'],
  REQUESTED: ['requested', 'Review requested', '○'],
}

function labelInk(color) {
  const [r, g, b] = [0, 2, 4].map(i => Number.parseInt(color.slice(i, i + 2), 16))
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1f2328' : '#ffffff'
}

function prInfo(pr) {
  const status = pr.state === 'MERGED' ? 'merged' : pr.state === 'CLOSED' ? 'closed' : pr.isDraft ? 'draft' : 'open'
  if (pr.partial) return `<div class="pr-info"><span class="state ${status}">${status[0].toUpperCase()}${status.slice(1)}</span></div>`
  return `<div class="pr-info">
    <span class="state ${status}">${status[0].toUpperCase()}${status.slice(1)}</span>
    ${mergeButton(pr)}
    ${
      pr.state === 'OPEN'
        ? `<button class="btn" data-act="pr-ready" data-number="${pr.number}" data-ready="${pr.isDraft}">${pr.isDraft ? 'Ready for review' : 'Convert to draft'}</button>`
        : ''
    }
    ${pr.state === 'OPEN' && pr.can?.close ? '<button class="btn invisible danger" data-pr-act="merge" data-how="close" title="Close without merging; Reopen brings it back">Close</button>' : ''}
  </div>`
}

function prDetails(pr) {
  const reviewers = (pr.reviewers ?? [])
    .map(r => {
      const [kind, label, mark] = REVIEW_STATES[r.state] ?? REVIEW_STATES.REQUESTED
      const again =
        pr.state === 'OPEN' && kind !== 'requested'
          ? `<button class="rerequest" data-act="rerequest" data-number="${pr.number}" data-name="${esc(r.name)}" title="Re-request review from ${esc(r.name)}" aria-label="Re-request review from ${esc(r.name)}">↻</button>`
          : ''
      const drop =
        pr.state === 'OPEN' && r.state === 'REQUESTED'
          ? `<button class="rerequest unrequest" data-act="unrequest" data-number="${pr.number}" data-id="${esc(r.id ?? r.name)}" title="Remove the review request for ${esc(r.name)}" aria-label="Remove the review request for ${esc(r.name)}">×</button>`
          : ''
      return `<div class="who reviewer ${kind}">${avatar({ avatarUrl: r.avatar })}<span class="name">${esc(r.name)}</span>${again}${drop}<i title="${esc(label)}" aria-label="${esc(label)}">${mark}</i></div>`
    })
    .join('')
  const labels = (pr.labels ?? [])
    .map(l => {
      const color = /^[0-9a-f]{6}$/i.test(l.color) ? l.color : '8b949e'
      const remove =
        pr.state === 'OPEN'
          ? `<button class="label-remove" data-act="label-remove" data-number="${pr.number}" data-name="${esc(l.name)}" title="Remove the label ${esc(l.name)}" aria-label="Remove the label ${esc(l.name)}">×</button>`
          : ''
      return `<span class="label" data-color="${color}" title="${esc(l.description ?? l.name)}">${esc(l.name)}${remove}</span>`
    })
    .join('')
  const edit = (act, title) =>
    pr.state === 'OPEN' ? `<button class="btn icon invisible" data-act="${act}" data-number="${pr.number}" title="${title}" aria-label="${title}">${ICONS.gear}</button>` : ''
  return `<div class="detail"><h3>Author</h3><div class="people"><div class="who">${avatar({ avatarUrl: pr.authorAvatar })}<span class="name">${esc(pr.author ?? 'ghost')}</span></div></div></div>
    <div class="detail"><h3>Reviewers${edit('reviewers', 'Request or remove reviewers')}</h3><div class="people">${reviewers || '<span class="muted">None yet</span>'}</div></div>
    <div class="detail"><h3>Labels${edit('labels', 'Add or remove labels')}</h3><div class="list">${labels || '<span class="muted">None yet</span>'}</div></div>`
}

function paintLabels() {
  for (const el of document.querySelectorAll('.label[data-color]')) {
    const color = el.dataset.color
    el.style.setProperty('--label', `#${color}`)
    el.style.setProperty('--label-ink', labelInk(color))
  }
}

const shortBranch = branch => (branch ?? '').replace(/^[^/]+\//, '')

const ICON_COLORS = ['#d1242f', '#e16f24', '#b08800', '#65a30d', '#1a7f37', '#0d9488', '#0891b2', '#0969da', '#4338ca', '#8250df', '#c026d3', '#db2777', '#57606a', '#7c4a03']

function mix(text) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

function updateIdentity() {
  const root = stackRows().at(-1)?.branch ?? selected
  const name = shortBranch(root) || 'stack'
  const color = ICON_COLORS[mix(root || 'stack') % ICON_COLORS.length]
  const letter = esc((name.match(/[a-z0-9]/i)?.[0] ?? 'S').toUpperCase())
  const icon =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${color}"/>` +
    `<text x="16" y="22.5" font-size="19" font-weight="700" font-family="system-ui,-apple-system,sans-serif" fill="#fff" text-anchor="middle">${letter}</text></svg>`
  const link = $('#favicon')
  const href = `data:image/svg+xml,${encodeURIComponent(icon)}`
  if (link.getAttribute('href') !== href) link.setAttribute('href', href)
  const row = selectedRow()
  const draftTitle = current?.branch === selected ? current?.draft?.title : undefined
  const label = row?.pr ? `#${row.pr.number} ${row.pr.title}` : draftTitle || shortBranch(selected) || 'Review'
  const pendingCountNow = pendingCount()
  document.title = `${pendingCountNow ? `(${pendingCountNow}) ` : ''}${label} · ${name}`
}

const branchChip = name =>
  `<span class="chip">${esc(name)}<button class="chip-copy" data-copy="${esc(name)}" title="Copy branch name">${ICONS.copy}</button></span>`

function renderHeader() {
  const row = selectedRow()
  if (!row) {
    $('#header').innerHTML = '<h1>Pick a branch</h1>'
    renderDescription()
    return
  }
  const pr = row.pr
  const title = pr
    ? `${esc(pr.title)} <span class="num">#${pr.number}</span>
      <span class="pr-links">
        <a class="btn icon invisible" href="${esc(pr.url)}" target="_blank" rel="noreferrer" title="Open on GitHub">${ICONS.github}</a>
        ${pr.graphiteUrl ? `<a class="btn icon invisible" href="${esc(pr.graphiteUrl)}" target="_blank" rel="noreferrer" title="Open on Graphite">${ICONS.graphite}</a>` : ''}
      </span>`
    : current?.draft?.title && current.branch === row.branch
      ? esc(current.draft.title)
      : esc(row.title ?? row.branch)
  const base = current?.parent ?? (prefs.compare === 'trunk' ? state.trunk : row.parent)
  const totals = files.reduce((sum, f) => ({ added: sum.added + f.added, removed: sum.removed + f.removed }), { added: 0, removed: 0 })
  const order = stackRows()
  const index = order.findIndex(r => r.branch === selected)
  const changePaths = shownChangePaths()
  const allClosed = changePaths ? changePaths.length > 0 && changePaths.every(p => closedChanges.has(p)) : files.length > 0 && files.every(isCollapsed)
  $('#header').innerHTML = `
    ${
      pr
        ? prInfo(pr)
        : `<div class="pr-info"><span class="state none">No PR yet</span>
</div>`
    }
    <h1>${title}</h1>
    <div class="meta">
      ${
        current?.mode === 'uncommitted'
          ? `${branchChip(row.branch)}<span title="receives">←</span><span class="chip">working copy</span>`
          : `${branchChip(base)}<span title="receives">←</span>${branchChip(row.branch)}`
      }
      <span>${files.length} file${files.length === 1 ? '' : 's'}</span>
      <span class="stat"><span class="add">+${totals.added}</span> <span class="del">−${totals.removed}</span></span>
      ${current?.mode === 'all' ? '<span class="badge pending">Includes uncommitted changes</span>' : ''}
      ${current?.mode === 'uncommitted' ? '<span class="badge pending">Uncommitted changes only</span>' : ''}
    </div>
    <div class="toolbar">
      <span class="segmented" role="radiogroup" aria-label="Diff layout">
        <button data-format="split" ${radio(prefs.format === 'split')}>Split</button>
        <button data-format="unified" ${radio(prefs.format === 'unified')}>Unified</button>
      </span>
      ${versionPicker()}
      <label class="switch"><input type="checkbox" data-toggle="whitespace" ${prefs.whitespace ? '' : 'checked'}>Hide whitespace</label>
      <span class="def-hint" title="Shows where a function, type or constant is declared, following imports">${kbd('⌘')}click a name: its definition</span>
      <span class="spacer"></span>
      <button class="btn icon" data-nav="-1" ${index >= order.length - 1 ? 'disabled' : ''} title="Previous PR: the parent branch">${ICONS.downArrow}${kbd('p')}</button>
      <button class="btn icon" data-nav="1" ${index <= 0 ? 'disabled' : ''} title="Next PR: the child branch">${ICONS.up}${kbd('n')}</button>
      <button class="btn" data-act="collapse-all">${allClosed ? 'Expand all' : 'Collapse all'}</button>
      <button class="btn" data-act="ai" title="Ask Claude Code about this PR">Ask Claude${kbd('a')}</button>
      <button class="btn" data-act="comments" title="All comments">Comments${kbd('c')}</button>
      <button class="btn primary" data-act="review" ${pr?.partial ? 'disabled title="Loading this PR from GitHub…"' : ''}>Review${pendingCount() ? ` <span class="count">${pendingCount()}</span>` : ''}${kbd('r')}</button>
    </div>`
  $('#pr-details').innerHTML = pr && !pr.partial ? prDetails(pr) : ''
  showBusy()
  paintLabels()
  document.documentElement.style.setProperty('--header-height', `${$('#header').offsetHeight}px`)
  updateIdentity()
  renderDescription()
}

const serverNotice = () => state.preparing || (state.error ? `${state.error}${state.fix ? ` Run in a terminal: ${state.fix}` : ''}` : '')

function renderDiff() {
  $('#notice').textContent = serverNotice() || current?.error || ''
  const paths = new Set(files.map(f => f.path))
  const gone = [
    ...new Set([
      ...comments.filter(c => (!c.kind || isFile(c)) && !paths.has(c.path)).map(c => c.path),
      ...threadList().filter(t => !t.resolved && !paths.has(t.path)).map(t => t.path),
    ]),
  ]
  const orphans = gone
    .map(path => `<section class="file" data-file="${esc(path)}"><div class="file-head"><span class="path">${pathHtml(path)}</span><span class="badge">No longer changed</span></div>
      <div class="file-body">${fileComments(path, true)}${strandedComments(path, () => false)}${strandedThreads(path, () => false, true)}</div></section>`)
    .join('')
  $('#diff').innerHTML = orphans + (files.length
    ? files.map(fileCard).join('')
    : current?.error
      ? ''
      : current
        ? '<div class="empty-state">No changes on this branch.</div>'
        : '<div class="empty-state">Loading the changes…</div>')
}

function renderAll() {
  const scroll = window.scrollY
  renderHeader()
  renderSidebar()
  renderDiff()
  renderCommentViews()
  renderCommit()
  window.scrollTo(0, scroll)
  markFileInView()
}

function rerenderFile(path) {
  const file = files.find(f => f.path === path)
  const card = cardOf(path)
  if (file && card) card.outerHTML = fileCard(file)
  else if (!file) renderDiff()
}

/* data */

// diffs already seen or warmed, by request: switching to a layer shows its diff at once, the server's answer follows
const diffCache = new Map()
const diffParams = branch =>
  new URLSearchParams({
    branch,
    compare: prefs.compare,
    ws: prefs.whitespace ? '1' : '0',
    uncommitted: { all: '1', committed: '0', only: 'only' }[prefs.uncommitted] ?? '1',
  })
async function fetchDiff(params) {
  const result = await api(`/diff?${params}`)
  diffCache.delete(params.toString())
  diffCache.set(params.toString(), result)
  if (diffCache.size > 40) diffCache.delete(diffCache.keys().next().value)
  return result
}

// a cached diff still at the head GitHub reports for the PR (a push since makes it stale, so it isn't shown)
function freshDiff(branch) {
  const hit = diffCache.get(diffParams(branch).toString())
  const head = stackRows().find(r => r.branch === branch)?.pr?.head
  return hit && !hit.error && (!head || hit.head === head) ? hit : null
}

// once the shown layer is in, the others of the stack load one after another, so switching to them is instant
let warming = false
async function warmLayers() {
  if (warming) return
  warming = true
  for (const row of stackRows()) {
    if (row.pr && row.branch !== selected && !freshDiff(row.branch)) await fetchDiff(diffParams(row.branch)).catch(() => {})
  }
  warming = false
}

async function loadDiff(force = false) {
  if (!selected) return
  let result
  try {
    result = await fetchDiff(diffParams(selected))
  } catch {
    return
  }
  if (result.branch && result.branch !== selected) return
  showDiff(result, force)
  warmLayers()
}

function showDiff(result, force) {
  const key = JSON.stringify([result.diff, result.pending, result.error, result.base])
  current = result
  if (!force && key === renderedKey) {
    renderHeader()
    renderSidebar()
    return
  }
  renderedKey = key
  previews = new Map()
  files = result.error ? [] : parseFiles(result.diff ?? '')
  pending = new Map(
    parseFiles(result.pending ?? '').map(file => [
      file.path,
      new Set(file.hunks.flatMap(hunk => numberLines(hunk).filter(line => line.type === 'add').map(line => line.new))),
    ]),
  )
  const reopen = [...expansions.keys()]
  for (const path of reopen) expansions.set(path, { ...expansions.get(path), text: undefined })
  renderAll()
  for (const path of reopen) expand(path, null)
  applyJump()
}

async function expand(path, key) {
  if (!files.some(f => f.path === path)) return
  const expansion = expansions.get(path) ?? { gaps: new Map(), end: 0 }
  if (key === 'all') expansion.all = true
  else if (key === 'end') expansion.end += EXPAND_STEP
  else if (key === 'end:all') expansion.end = Infinity
  else if (key !== null) {
    const [k, direction] = key.split(':')
    const reveal = expansion.gaps.get(Number(k)) ?? { top: 0, bottom: 0 }
    if (direction === 'down') reveal.top += EXPAND_STEP
    else if (direction === 'up') reveal.bottom += EXPAND_STEP
    else reveal.top = Infinity
    expansion.gaps.set(Number(k), reveal)
  }
  expansions.set(path, expansion)
  if (expansion.text === undefined) {
    const params = new URLSearchParams({ branch: selected, path, worktree: current?.includeWorktree ? '1' : '0' })
    const result = await api(`/file?${params}`).catch(() => ({}))
    if (result.text === undefined) return
    expansion.text = result.text
  }
  rerenderFile(path)
}

const pendingCount = () => comments.length

function persistComments() {
  store(`comments:${selected}`, comments.length ? comments : undefined)
}

function timeAgo(at) {
  const minutes = Math.round((Date.now() - (at ?? 0)) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  return hours < 24 ? `${hours} h ago` : new Date(at).toLocaleDateString()
}

function collect() {
  return stackRows().flatMap(row => {
    const list = row.branch === selected ? comments : stored(`comments:${row.branch}`, [])
    return list.map((comment, index) => ({ ...comment, branch: row.branch, index }))
  })
}

function locationLabel(c) {
  if (c.kind === 'description') return 'PR description'
  if (isFile(c) || c.file) return `${c.path} (file)`
  return `${c.path}:${c.start && c.start !== c.line ? `${c.start}–${c.line}` : c.line}`
}

function commentItems(list) {
  if (!list.length) return ''
  const groups = new Map()
  for (const comment of list) groups.set(comment.branch, [...(groups.get(comment.branch) ?? []), comment])
  let html = ''
  for (const [branch, items] of groups) {
    html += `<div class="group-head">${esc(branch)}</div>`
    for (const comment of items) {
      jumps.push(comment)
      html += `<div class="comment-item" data-jump="${jumps.length - 1}" tabindex="0" role="button">
        <div class="where">${comment.kind === 'thread' ? `${ghBadge(comment.thread?.url)}<span class="muted">reply</span>` : ''}<code>${esc(locationLabel(comment))}</code>
          <button class="btn invisible delete-item" data-remove-at="${jumps.length - 1}" title="Delete this comment">Delete</button></div>
        <div class="text">${esc(comment.kind === 'thread' ? comment.note : comment.text)}</div></div>`
    }
  }
  return html
}

function ghItems(threads) {
  let html = ''
  for (const row of stackRows()) {
    const items = threads.filter(t => t.branch === row.branch)
    if (!items.length) continue
    html += `<div class="group-head">${esc(row.branch)}</div>`
    for (const t of items) {
      const first = t.comments[0]
      const last = t.comments.at(-1)
      jumps.push({ branch: t.branch, path: t.path, side: t.side, line: threadLine(t), threadId: t.id })
      html += `<div class="comment-item gh" data-jump="${jumps.length - 1}" tabindex="0" role="button">
        <div class="where">${ghBadge(first?.url)}<code>${esc(t.path)}${t.file ? ' (file)' : `:${threadLine(t)}`}</code>${t.outdated ? '<span class="badge">Outdated</span>' : ''}${
          t.resolved ? '<span class="badge sent">Resolved</span>' : ''
        }<span class="muted">${esc(last?.author ?? '')} · ${esc(timeAgo(Date.parse(last?.createdAt)))}</span></div>
        <div class="text"><strong>${esc(first?.author ?? '')}:</strong> ${esc(first?.body ?? '')}</div>${
          t.comments.length > 1 ? `<div class="text muted">${t.comments.length - 1} repl${t.comments.length === 2 ? 'y' : 'ies'}</div>` : ''
        }</div>`
    }
  }
  return html
}

function renderCommentViews() {
  jumps = []
  const pendingAll = collect()
  const layer = pendingAll.filter(c => c.branch === selected)
  $('#submit-list').innerHTML = layer.length
    ? `<div class="list-head">${layer.length} pending comment${layer.length === 1 ? '' : 's'} on this PR</div>${commentItems(layer)}`
    : '<div class="empty-note">No line comments on this PR yet: click a line or drag over line numbers to add some.</div>'
  const elsewhere = pendingAll.length - layer.length
  if (elsewhere) {
    $('#submit-list').innerHTML += `<div class="empty-note">${elsewhere} more pending on other PRs of the stack; open them to submit those.</div>`
  }
  const threads = stackRows().flatMap(row => (row.pr?.threads ?? []).map(thread => ({ ...thread, branch: row.branch })))
  const ghCounts = { open: threads.filter(t => !t.resolved).length, resolved: threads.filter(t => t.resolved).length, all: threads.length }
  const tab = (key, label, count) =>
    `<button data-act="comments-tab" data-tab="${key}" ${radio(commentsTab === key)}>${label} <span class="count">${count}</span></button>`
  const tabs = `<div class="comments-tabs"><span class="segmented" role="radiogroup" aria-label="Which comments">${tab('pending', 'Pending', pendingAll.length)}${tab('github', 'On GitHub', ghCounts.open)}</span>${
    commentsTab === 'github'
      ? `<span class="segmented" role="radiogroup" aria-label="Which GitHub threads">${['open', 'resolved', 'all']
          .map(key => `<button data-act="gh-filter" data-filter="${key}" ${radio(ghFilter === key)}>${key[0].toUpperCase()}${key.slice(1)} <span class="count">${ghCounts[key]}</span></button>`)
          .join('')}</span>`
      : ''
  }</div>`
  if (commentsTab === 'github') {
    $('#comments-list').innerHTML = tabs + (ghItems(threads.filter(t => (ghFilter === 'open' ? !t.resolved : ghFilter === 'resolved' ? t.resolved : true))) || '<div class="empty-note">No GitHub threads here.</div>')
    return
  }
  $('#comments-list').innerHTML = tabs + (commentItems(pendingAll) || '<div class="empty-note">Nothing pending. Comments wait here until you submit the review.</div>')
}

function applyJump() {
  const target = pendingJump
  if (!target || target.branch !== selected) return
  if (target.kind === 'description' || target.kind === 'summary') {
    pendingJump = null
    $(target.kind === 'summary' ? '#overall-review' : '#description').scrollIntoView({ block: 'start' })
    return
  }
  if (!files.length) return
  pendingJump = null
  const file = files.find(f => f.path === target.path)
  if (!file) return
  if (isCollapsed(file)) {
    collapsed.delete(file.path)
    if (isViewed(file)) collapsed.add(`open:${file.path}`)
    rerenderFile(file.path)
  }
  if (target.threadId) {
    const card = document.querySelector(`#diff .comment.gh[data-thread="${CSS.escape(target.threadId)}"]`)
    if (card) {
      window.scrollTo({ top: card.getBoundingClientRect().top + window.scrollY - $('#header').offsetHeight - 40 })
      card.classList.add('flash')
      setTimeout(() => card.classList.remove('flash'), 1600)
      return
    }
  }
  const cell = [...document.querySelectorAll('#diff td.ln[data-line]')].find(
    c => c.dataset.path === target.path && c.dataset.side === target.side && Number(c.dataset.line) === target.line,
  )
  if (!cell) {
    scrollToFile(target.path)
    return
  }
  const top = cell.getBoundingClientRect().top + window.scrollY - $('#header').offsetHeight - 120
  window.scrollTo({ top })
  cell.closest('tr').classList.add('flash')
  setTimeout(() => cell.closest('tr')?.classList.remove('flash'), 1600)
}

function jumpTo(target) {
  pendingJump = target
  if (target.branch === selected) applyJump()
  else select(target.branch)
}

function openComposer(target) {
  const existing = comments.find(c => c.kind !== 'thread' && sameBox(c, target))
  const file = isFile(target)
  const start = target.start ?? existing?.start ?? target.line
  const open = composers.find(c => sameBox(c, target))
  const touched = new Set([target.path])
  composers = composers.filter(c => {
    const keep = (c.text ?? '').trim() && !sameBox(c, target)
    if (!keep) touched.add(c.path)
    return keep
  })
  const box = { path: target.path, ...(file ? { kind: 'file' } : { side: target.side, start, line: target.line }), text: target.text ?? open?.text ?? existing?.text ?? '', existing: !!existing, ...(target.replyTo ? { replyTo: target.replyTo } : {}) }
  composers.push(box)
  touched.forEach(rerenderFile)
  const area = document.querySelector(`.composer[data-box="${CSS.escape(boxKey(box))}"] textarea`)
  area?.focus()
  area?.setSelectionRange(area.value.length, area.value.length)
  saveDraft()
}

function codeAt(range) {
  if (isFile(range)) return ''
  const file = files.find(f => f.path === range.path)
  const found = new Map()
  for (const hunk of file?.hunks ?? []) {
    for (const line of numberLines(hunk)) {
      if (covers(range, range.path, targetOf(line))) found.set(targetOf(line).line, line.text)
    }
  }
  const text = expansions.get(range.path)?.text?.split('\n')
  const out = []
  for (let n = range.start ?? range.line; n <= range.line; n++) {
    const line = found.get(n) ?? (range.side === 'new' ? text?.[n - 1] : undefined)
    if (line !== undefined) out.push(line)
  }
  return out.join('\n')
}

function saveComposer(composer) {
  if (!composer) return
  const text = document.querySelector(`.composer[data-box="${CSS.escape(boxKey(composer))}"] textarea`)?.value.trim() ?? composer.text?.trim() ?? ''
  const target = isFile(composer) ? { path: composer.path, kind: 'file' } : { path: composer.path, side: composer.side, line: composer.line }
  const range = composer.start !== composer.line ? { ...target, start: composer.start } : target
  comments = comments.filter(c => c.kind === 'thread' || !sameBox(c, composer))
  if (text) comments.push({ ...range, text, ...(isFile(range) ? {} : { code: codeAt(range) }), base: current?.parent })
  comments.sort(byPlace)
  composers = composers.filter(c => c !== composer)
  persistComments()
  rerenderFile(target.path)
  renderHeader()
  renderCommentViews()
  saveDraft()
}

// head: the commit whose diff was on screen, since the diff is not reloaded while someone types
const postReview = async (list, { summary = '', event = 'COMMENT' } = {}) => {
  const undo = showVerdict(event)
  const result = await runAction({ type: 'review', branch: selected, head: current?.branch === selected ? current.head : undefined, comments: list, summary, event }).catch(() => null)
  if (!result?.ok) undo()
  return result
}

// your review shows in the stack and the reviewers before GitHub answers; the refresh after it brings GitHub's own state.
// Returns what puts the reviewers back if GitHub refuses it.
function showVerdict(event) {
  const pr = selectedRow()?.pr
  if (!pr || !state.viewer) return () => {}
  const before = pr.reviewers
  const mine = before?.find(r => r.name === state.viewer)
  // a comment keeps an earlier approval or change request, as GitHub shows it
  const kept = mine && mine.state !== 'REQUESTED' ? mine.state : 'COMMENTED'
  const verdict = { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED' }[event] ?? kept
  const avatar = mine?.avatar ?? myAvatar()
  const shown = [...(before ?? []).filter(r => r !== mine), { ...mine, name: state.viewer, state: verdict, avatar }]
  pr.reviewers = shown
  renderStack()
  renderHeader()
  return () => {
    // only if nothing newer replaced it meanwhile
    if (pr.reviewers !== shown) return
    pr.reviewers = before
    renderStack()
    renderHeader()
  }
}

async function sendNow(comment, button) {
  button.disabled = true
  button.textContent = 'Posting…'
  const result = await postReview([comment]).catch(() => null)
  if (!result?.ok) {
    button.disabled = false
    button.textContent = 'Retry'
    $('#notice').textContent = `Not posted, the comment is kept: ${result?.message ?? 'the review server did not answer'}`
    return false
  }
  comments = comments.filter(c => c !== comment)
  persistComments()
  if (comment.kind !== 'description') rerenderFile(comment.path)
  renderHeader()
  renderCommentViews()
  renderDescriptionThreads()
  showTip(document.querySelector('[data-act="review"]') ?? button, 'Posted to GitHub ✓')
  return true
}

async function sendComposerNow(button, composer) {
  if (!composer) return
  const text = button.closest('.composer')?.querySelector('textarea')?.value.trim() ?? ''
  if (!text) return
  const target = { path: composer.path, side: composer.side, line: composer.line }
  saveComposer(composer)
  const index = comments.findIndex(c => c.kind !== 'thread' && sameBox(c, composer))
  if (index < 0) return
  await sendNow(comments[index], document.querySelector(`[data-send-now="${index}"]`) ?? button)
}

const ghBadge = url =>
  url
    ? `<a class="badge gh" href="${esc(url)}" target="_blank" rel="noreferrer noopener" title="Open this thread on GitHub">GitHub ↗</a>`
    : '<span class="badge gh">GitHub</span>'

function threadComment(thread, note = '') {
  const range = thread.file ? { path: thread.path } : { path: thread.path, side: thread.side, ...(thread.start ? { start: thread.start } : {}), line: threadLine(thread) }
  return {
    kind: 'thread',
    ...(thread.file ? { file: true } : {}),
    ...range,
    text: thread.comments.map(c => `@${c.author}: ${c.body.trim().slice(0, 2000)}`).join('\n\n'),
    ...(note ? { note } : {}),
    code: thread.outdated || thread.file ? '' : codeAt(range),
    base: current?.parent,
    thread: { id: thread.id, url: thread.comments[0]?.url ?? '' },
  }
}

function refreshThread(thread) {
  rerenderFile(thread.path)
  renderHeader()
  renderCommentViews()
}

// resolving folds the thread at once; GitHub's answer only matters if it refuses
async function resolveThread(thread) {
  const resolve = !thread.resolved
  const wasOpen = openResolved.has(thread.id)
  thread.resolved = resolve
  openResolved.delete(thread.id)
  threadErrors.delete(thread.id)
  refreshThread(thread)
  const result = await runAction({ type: 'thread-resolve', threadId: thread.id, resolve, branch: selected }).catch(() => null)
  if (result?.ok) return
  if (thread.resolved === resolve) {
    thread.resolved = !resolve
    if (wasOpen) openResolved.add(thread.id)
  }
  threadErrors.set(thread.id, result ? (result.message ?? 'GitHub refused the change') : 'The review server did not answer')
  refreshThread(thread)
}

async function replyOnGitHub(thread, button, body) {
  if (!body) return
  const stand = pendingComment(body)
  const note = noteAt(thread.id)
  const branch = selected
  thread.comments.push(stand)
  threadNotes = threadNotes.filter(n => n.id !== thread.id)
  saveDraft()
  threadErrors.delete(thread.id)
  refreshThread(thread)
  const result = await runAction({ type: 'thread-reply', threadId: thread.id, body }).catch(() => null)
  const at = thread.comments.indexOf(stand)
  if (result?.ok) {
    if (at >= 0 && result.data?.comment) thread.comments.splice(at, 1, result.data.comment)
  } else {
    if (at >= 0) thread.comments.splice(at, 1)
    // the reply goes back into its box, unless a new one was started meanwhile; on the PR it was written on
    if (selected === branch) {
      if (note && !noteAt(thread.id)) threadNotes.push(note)
      saveDraft()
    } else if (note) {
      const draft = session.get(`draft:${branch}`) ?? { summary: '', composers: [], describing: null, threadNotes: [] }
      if (!draft.threadNotes.some(n => n.id === note.id)) session.set(`draft:${branch}`, { ...draft, threadNotes: [...draft.threadNotes, note] })
    }
    threadErrors.set(thread.id, result ? (result.message ?? 'GitHub refused the reply') : 'The review server did not answer')
  }
  refreshThread(thread)
}

function threadAct(button) {
  const thread = threadList().find(t => t.id === button.dataset.thread)
  const act = button.dataset.threadAct
  if (!thread) return
  if (act === 'toggle') {
    if (!openResolved.delete(thread.id)) openResolved.add(thread.id)
    refreshThread(thread)
  }
  if (act === 'add') {
    if (!noteAt(thread.id)) threadNotes.push({ id: thread.id, path: thread.path, text: comments.find(c => c.thread?.id === thread.id)?.note ?? '' })
    refreshThread(thread)
    saveDraft()
    const area = document.querySelector(`.thread-note[data-thread="${CSS.escape(thread.id)}"] textarea`)
    area?.focus()
    area?.setSelectionRange(area.value.length, area.value.length)
    return
  }
  if (act === 'note-add') {
    const note = noteAt(thread.id)?.text.trim() ?? ''
    comments = [...comments.filter(c => c.thread?.id !== thread.id), threadComment(thread, note)].sort(byPlace)
    threadNotes = threadNotes.filter(n => n.id !== thread.id)
    persistComments()
    refreshThread(thread)
    saveDraft()
  }
  if (act === 'note-cancel') {
    threadNotes = threadNotes.filter(n => n.id !== thread.id)
    refreshThread(thread)
    saveDraft()
  }
  if (act === 'note-reply') replyOnGitHub(thread, button, noteAt(thread.id)?.text.trim() ?? '')
  if (act === 'remove') {
    comments = comments.filter(c => c.thread?.id !== thread.id)
    persistComments()
    refreshThread(thread)
  }
  if (act === 'resolve') resolveThread(thread)
}

function insertSuggestion(composer, area) {
  if (!composer || !area) return
  const before = area.value.slice(0, area.selectionStart)
  const block = `${before && !before.endsWith('\n') ? '\n' : ''}\`\`\`suggestion\n${codeAt(composer)}\n\`\`\`\n`
  area.setRangeText(block, area.selectionStart, area.selectionEnd, 'end')
  area.focus()
  paintWritten(area)
  composer.text = area.value
  saveDraft()
}

function closeComposer(composer) {
  if (!composer) return
  composers = composers.filter(c => c !== composer)
  rerenderFile(composer.path)
  saveDraft()
}

function clearComments() {
  comments = []
  persistComments()
  renderAll()
}

// labels of header buttons waiting for GitHub, kept across header redraws
const busy = new Map()
const busyKey = button => `${button.dataset.act}:${button.dataset.number ?? selected}`
function setBusy(key, text) {
  if (text) busy.set(key, text)
  else busy.delete(key)
  renderHeader()
}
function showBusy() {
  for (const button of $('#header').querySelectorAll('[data-act]')) {
    const text = busy.get(busyKey(button))
    if (!text) continue
    button.textContent = text
    button.disabled = true
  }
}

async function setReady(button) {
  const ready = button.dataset.ready === 'true'
  const pr = selectedRow()?.pr
  if (!pr || pr.number !== Number(button.dataset.number)) return
  const was = pr.isDraft
  pr.isDraft = !ready
  renderHeader()
  renderStack()
  showTip($('#header h1'), ready ? 'Ready for review ✓' : 'Draft ✓')
  const result = await runAction({ type: 'pr-ready', number: pr.number, ready }).catch(() => null)
  if (result?.ok) return
  if (pr.isDraft === !ready) {
    pr.isDraft = was
    renderHeader()
    renderStack()
  }
  $('#notice').textContent = `GitHub refused the change: ${result?.message ?? 'the review server did not answer'}`
}

// the review goes on in the background: the dialog closes and the next PR is offered at once;
// if GitHub refuses, the comments and the summary come back to the PR they were written on
async function sendReview() {
  const summary = $('#summary').value.trim()
  const event = document.querySelector('#submit [name="event"]:checked')?.value ?? 'COMMENT'
  if (!comments.length && !summary && event !== 'APPROVE') {
    $('#summary').focus()
    return
  }
  const branch = selected
  const list = comments
  const sending = postReview(list, { summary, event })
  $('#submit-error').textContent = ''
  $('#submit').hidden = true
  $('#summary').value = ''
  saveDraft()
  clearComments()
  showNextUp('Submitting your review…', nextUp())
  const result = await sending
  const here = selected === branch
  if (result?.ok) {
    addStone()
    if (event === 'APPROVE') celebrate()
    const moved = result.data?.moved
    const message = moved ? `Review submitted ✓ (${moved} comment${moved === 1 ? '' : 's'} outside the PR's diff went into the review text)` : 'Review submitted ✓'
    if (here && !$('#next-up').hidden) showNextUp(message, nextUp())
    else if (moved) $('#notice').textContent = message
    return
  }
  const error = `Not submitted, your comments are kept: ${result?.message ?? 'the review server did not answer'}`
  const kept = [...list, ...(here ? comments : stored(`comments:${branch}`, []))].sort(byPlace)
  if (here) {
    comments = kept
    persistComments()
    renderAll()
    $('#summary').value = summary
    saveDraft()
    $('#next-up').hidden = true
    $('#submit').hidden = false
    $('#submit-error').textContent = error
    return
  }
  store(`comments:${branch}`, kept.length ? kept : undefined)
  const draft = session.get(`draft:${branch}`) ?? { composers: [], describing: null, threadNotes: [] }
  if (summary) session.set(`draft:${branch}`, { ...draft, summary })
  $('#notice').textContent = `Your review on ${shortBranch(branch)}: ${error}`
}

// after a review: the next PR up the stack that still waits for you (wrapping to the bottom), else the one right above
function nextUp() {
  const order = stackRows()
  const at = order.findIndex(r => r.branch === selected)
  return [...order.slice(0, at).reverse(), ...order.slice(at + 1).reverse()].find(r => waitsForYou(r.pr)) ?? order[at - 1]
}

function showNextUp(message, row) {
  const label = row && `${waitsForYou(row.pr) ? 'Next for you' : 'Next in stack'}: ${row.pr ? `#${row.pr.number} ${withoutPrefix(row.pr.title, titlePrefix)}` : row.branch}`
  $('#next-up').innerHTML = `<span>${esc(message)}</span>${
    row ? `<button class="btn primary" data-branch="${esc(row.branch)}" title="${esc(label)}">${esc(label)}</button>` : '<span class="muted">Nothing else in this stack waits for your review.</span>'
  }<button class="btn icon invisible" data-act="close-next-up" title="Close" aria-label="Close">✕</button>`
  $('#next-up').hidden = false
}

function navigate(step) {
  const order = stackRows()
  const next = order[order.findIndex(r => r.branch === selected) - step]
  if (next) select(next.branch)
}

function setPref(key, value) {
  prefs[key] = value
  store(key, value)
  if (key === 'format') {
    renderAll()
    return
  }
  expansions = new Map()
  loadDiff(true)
}

let fileInView
// j and k scroll to a file and mark it; the scroll they cause keeps that mark
let keyedScroll = false
function markFileInView() {
  if (keyedScroll) return (keyedScroll = false)
  const mid = window.innerHeight / 2
  const card = [...document.querySelectorAll('#diff .file')].find(c => {
    const r = c.getBoundingClientRect()
    return r.top <= mid && r.bottom > mid
  })
  markFile(card?.dataset.file)
}
function markFile(path) {
  if (path === fileInView) return
  fileInView = path
  for (const item of document.querySelectorAll('#files .file-item')) {
    const on = item.dataset.goto === path
    item.classList.toggle('in-view', on)
    if (on) item.scrollIntoView({ block: 'nearest' })
  }
  for (const card of document.querySelectorAll('#diff .file')) card.classList.toggle('in-view', card.dataset.file === path)
}

function stepFile(step) {
  const cards = [...document.querySelectorAll('#diff .file')]
  const at = cards.findIndex(c => c.dataset.file === fileInView)
  const next = cards[at < 0 ? (step > 0 ? 0 : cards.length - 1) : at + step]
  if (!next) return
  keyedScroll = true
  scrollToFile(next.dataset.file)
  markFile(next.dataset.file)
}
let inViewFrame
window.addEventListener('scroll', () => (inViewFrame ??= requestAnimationFrame(() => ((inViewFrame = undefined), markFileInView()))), { passive: true })
// the file under the pointer beats the middle of the window; leaving the diff keeps the last one
document.addEventListener('pointerover', e => {
  const path = e.target.closest?.('#diff .file')?.dataset.file
  if (path) markFile(path)
})

function scrollToFile(path) {
  const card = cardOf(path)
  if (card) window.scrollTo({ top: card.getBoundingClientRect().top + window.scrollY - $('#header').offsetHeight - 8 })
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {}
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.className = 'offscreen'
  document.body.append(field)
  field.select()
  const ok = document.execCommand('copy')
  field.remove()
  if (!ok) throw new Error('copy refused')
}

function showTip(anchor, text) {
  const rect = anchor.getBoundingClientRect()
  const tip = document.createElement('div')
  tip.className = 'tip'
  tip.textContent = text
  document.body.append(tip)
  tip.style.setProperty('--x', `${rect.left + rect.width / 2}px`)
  tip.style.setProperty('--y', `${rect.bottom + 6}px`)
  anchor.classList.add('copied')
  setTimeout(() => {
    tip.remove()
    anchor.classList.remove('copied')
  }, 1400)
}

/* reviewer picker */

let picker = null

const runAction = body => api('/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

function avatar(person) {
  const url = typeof person.avatarUrl === 'string' && MEDIA_HOSTS.test(person.avatarUrl) ? person.avatarUrl : ''
  return url ? `<img class="avatar" src="${esc(url)}" alt="">` : '<span class="avatar"></span>'
}

// the row ↑↓ point at in the reviewer or label picker; ↵ toggles it
let pickerActive = 0
function renderPicker() {
  drawPicker()
  const rows = [...document.querySelectorAll('#picker .person')]
  pickerActive = Math.min(pickerActive, Math.max(0, rows.length - 1))
  rows.forEach((row, i) => row.classList.toggle('active', i === pickerActive))
}

function drawPicker() {
  const box = $('#picker')
  if (!picker) {
    box.hidden = true
    return
  }
  const list = box.querySelector('.picker-list')
  const foot = box.querySelector('.picker-foot')
  if (picker.kind === 'labels') return renderLabelPicker(list, foot)
  if (picker.error) {
    list.innerHTML = `<div class="empty-note">${esc(picker.error)}</div>`
    return
  }
  if (!picker.data) {
    list.innerHTML = '<div class="empty-note">Loading people from GitHub…</div>'
    return
  }
  const query = picker.query.toLowerCase()
  const matches = p => !query || p.login.toLowerCase().includes(query) || (p.name ?? '').toLowerCase().includes(query)
  const reviewed = new Map(picker.data.reviewed.map(r => [r.login, r.state]))
  const seen = new Set()
  const take = people =>
    people.filter(p => {
      if (seen.has(p.login) || !matches(p)) return false
      seen.add(p.login)
      return true
    })
  const sections = [
    ['Suggestions', take(picker.data.suggestions)],
    ['Requested', take(picker.data.requested)],
    ['Everyone else', take(picker.data.users)],
  ]
  const row = p => {
    const state = reviewed.get(p.login)
    return `<div class="person${picker.selected.has(p.login) ? ' selected' : ''}" data-person="${esc(p.login)}">
      <span class="check">${picker.selected.has(p.login) ? '✓' : ''}</span>${avatar(p)}
      <span><strong>${esc(p.login)}</strong> <span class="muted">${esc(p.name ?? '')}</span>
      ${state ? `<br><span class="muted small">${esc((REVIEW_STATES[state] ?? REVIEW_STATES.COMMENTED)[1])}: select to re-request</span>` : ''}</span></div>`
  }
  list.innerHTML =
    sections
      .filter(([, people]) => people.length)
      .map(([title, people]) => `<div class="picker-section">${title}</div>${people.map(row).join('')}`)
      .join('') || '<div class="empty-note">Nobody found.</div>'
  const added = [...picker.selected].filter(l => !picker.initial.has(l)).length
  const removed = [...picker.initial].filter(l => !picker.selected.has(l)).length
  foot.textContent = added || removed ? `${added} to add, ${removed} to remove: applied when you close this` : 'Close to apply'
}

function showPicker(button, title, placeholder) {
  const rect = button.getBoundingClientRect()
  const box = $('#picker')
  box.hidden = false
  box.style.setProperty('--top', `${rect.bottom + 6}px`)
  box.style.setProperty('--left', `${Math.max(8, Math.min(rect.left, window.innerWidth - 380))}px`)
  box.querySelector('.picker-head strong').textContent = title
  box.querySelector('input').placeholder = placeholder
  box.querySelector('input').value = ''
  box.querySelector('input').focus()
}

function renderLabelPicker(list, foot) {
  if (!picker.data) {
    list.innerHTML = `<div class="empty-note">${esc(picker.error ?? 'Loading labels from GitHub…')}</div>`
    return
  }
  const query = picker.query.toLowerCase()
  const shown = picker.data.filter(l => !query || l.name.toLowerCase().includes(query) || (l.description ?? '').toLowerCase().includes(query))
  list.innerHTML =
    shown
      .map(
        l => `<div class="person${picker.selected.has(l.name) ? ' selected' : ''}" data-person="${esc(l.name)}">
      <span class="check">${picker.selected.has(l.name) ? '✓' : ''}</span><span class="label-dot" data-color="${/^[0-9a-f]{6}$/i.test(l.color) ? l.color : '8b949e'}"></span>
      <span><strong>${esc(l.name)}</strong>${l.description ? `<br><span class="muted small">${esc(l.description)}</span>` : ''}</span></div>`,
      )
      .join('') || '<div class="empty-note">No label found.</div>'
  for (const dot of list.querySelectorAll('.label-dot')) dot.style.setProperty('--label', `#${dot.dataset.color}`)
  const added = [...picker.selected].filter(l => !picker.initial.has(l)).length
  const removed = [...picker.initial].filter(l => !picker.selected.has(l)).length
  foot.textContent = added || removed ? `${added} to add, ${removed} to remove: applied when you close this` : 'Close to apply'
}

// the repo's labels and people, loaded with the page so pickers open with them and search right away
let repoLabels = null
let repoPeople = null
let preloaded = false

function preloadPickers() {
  if (preloaded) return
  preloaded = true
  runAction({ type: 'labels-load' }).then(r => r?.ok && (repoLabels = r.data), () => {})
  runAction({ type: 'people-load' }).then(r => {
    if (!r?.ok) return
    repoPeople = r.data
    // fetched now, the avatars are already there when the picker opens
    for (const p of r.data) if (MEDIA_HOSTS.test(p.avatarUrl ?? '')) new Image().src = p.avatarUrl
  }, () => {})
}

async function openLabelPicker(button) {
  pickerActive = 0
  showPicker(button, 'Apply labels', 'Filter labels')
  const number = Number(button.dataset.number)
  const current = new Set((state.rows.find(r => r.pr?.number === number)?.pr?.labels ?? []).map(l => l.name))
  picker = { kind: 'labels', number, query: '', selected: new Set(current), initial: current, data: repoLabels }
  renderPicker()
  const result = await runAction({ type: 'labels-load' }).catch(() => null)
  if (picker?.number !== number || picker.kind !== 'labels') return
  if (result?.ok) picker.data = repoLabels = result.data
  else if (!picker.data) picker.error = result?.message ?? 'The review server did not answer.'
  renderPicker()
}

async function openPicker(button) {
  pickerActive = 0
  showPicker(button, 'Request up to 15 reviewers', 'Find a user')
  const number = Number(button.dataset.number)
  const pr = state.rows.find(r => r.pr?.number === number)?.pr
  const requested = new Set((pr?.reviewers ?? []).filter(r => r.state === 'REQUESTED').map(r => r.name))
  // everyone in the repo shows at once; this PR's suggestions and past reviewers join when GitHub answers
  // an author cannot review their own PR
  const others = people => people.filter(p => p.login !== pr?.author)
  const everyone = people => ({ suggestions: [], requested: people.filter(p => requested.has(p.login)), reviewed: [], users: others(people) })
  picker = { number, query: '', selected: new Set(requested), initial: requested, data: repoPeople && everyone(repoPeople) }
  renderPicker()
  const [result, people] = await Promise.all([
    runAction({ type: 'reviewers-load', number }).catch(() => null),
    repoPeople ? null : runAction({ type: 'people-load' }).catch(() => null),
  ])
  if (people?.ok) repoPeople = people.data
  if (picker?.number !== number) return
  if (!result?.ok) {
    if (repoPeople) picker.data ??= everyone(repoPeople)
    else picker.error = result?.message ?? people?.message ?? 'The review server did not answer.'
  } else {
    const added = [...picker.selected].filter(l => !picker.initial.has(l))
    const removed = new Set([...picker.initial].filter(l => !picker.selected.has(l)))
    picker.data = { ...result.data, users: others(repoPeople ?? []) }
    picker.initial = new Set(result.data.requested.map(p => p.login))
    picker.selected = new Set([...picker.initial, ...added].filter(l => !removed.has(l)))
  }
  renderPicker()
}

// the whole list is here already, so search filters it without asking GitHub
function searchPicker(query) {
  picker.query = query
  pickerActive = 0
  renderPicker()
}

async function closePicker() {
  if (!picker) return
  const { kind, number, selected, initial, data } = picker
  picker = null
  renderPicker()
  const add = [...selected].filter(l => !initial.has(l))
  const remove = [...initial].filter(l => !selected.has(l))
  if (!add.length && !remove.length) return
  if (kind === 'labels') updateLabels(number, data, add, remove)
  else updateReviewers(number, add, remove)
}

async function updateLabels(number, known, add, remove) {
  $('#notice').textContent = 'Updating labels on GitHub…'
  const before = state
  state = {
    ...state,
    rows: state.rows.map(row => {
      if (row.pr?.number !== number) return row
      const kept = (row.pr.labels ?? []).filter(l => !remove.includes(l.name))
      return { ...row, pr: { ...row.pr, labels: [...kept, ...known.filter(l => add.includes(l.name))] } }
    }),
  }
  renderHeader()
  const result = await runAction({ type: 'labels-set', number, add, remove }).catch(() => null)
  if (!result?.ok) {
    revertOnPr(before, number, 'labels', l => [...add, ...remove].includes(l.name))
    renderHeader()
  }
  $('#notice').textContent = !result
    ? 'The review server did not answer: labels were not changed.'
    : result.ok
      ? ''
      : `GitHub refused the label change: ${result.message ?? 'unknown error'}`
}

// a refused change takes back only the entries it touched, so other changes made meanwhile stay
function revertOnPr(before, number, field, touched) {
  const old = before.rows.find(r => r.pr?.number === number)?.pr?.[field] ?? []
  state = {
    ...state,
    rows: state.rows.map(row => {
      if (row.pr?.number !== number) return row
      const now = (row.pr[field] ?? []).filter(x => !touched(x))
      return { ...row, pr: { ...row.pr, [field]: [...now, ...old.filter(touched)] } }
    }),
  }
}

async function updateReviewers(number, add, remove) {
  $('#notice').textContent = 'Updating reviewers on GitHub…'
  const before = state
  state = {
    ...state,
    rows: state.rows.map(row => {
      if (row.pr?.number !== number) return row
      const kept = (row.pr.reviewers ?? []).filter(r => !remove.includes(r.id ?? r.name)).map(r => (add.includes(r.name) ? { ...r, state: 'REQUESTED' } : r))
      return { ...row, pr: { ...row.pr, reviewers: [...kept, ...add.filter(name => !kept.some(r => r.name === name)).map(name => ({ name, state: 'REQUESTED' }))] } }
    }),
  }
  renderHeader()
  const result = await runAction({ type: 'reviewers-set', number, add, remove }).catch(() => null)
  if (!result?.ok) {
    revertOnPr(before, number, 'reviewers', r => [...add, ...remove].some(x => x === r.name || x === r.id))
    renderHeader()
  }
  $('#notice').textContent = !result
    ? 'The review server did not answer: reviewers were not changed.'
    : result.ok
      ? ''
      : `GitHub refused the reviewer change: ${result.message ?? 'unknown error'}`
}

/* events */

document.addEventListener('click', event => {
  const t = event.target
  if (t.closest('td.ln[data-line]') || t.closest('a.badge.gh')) return
  if (picker && !t.closest('#picker') && !t.closest('[data-act="reviewers"], [data-act="labels"]')) closePicker()
  if (versionsOpen && !t.closest('.version-menu')) {
    versionsOpen = false
    renderHeader()
  }
  const person = t.closest('#picker [data-person]')
  if (person && picker?.data) {
    const login = person.dataset.person
    if (picker.selected.has(login)) picker.selected.delete(login)
    else if (picker.kind === 'labels' || picker.selected.size < 15) picker.selected.add(login)
    renderPicker()
    return
  }
  const code = t.closest('#diff td.code:not(.empty)')
  if (code && window.getSelection()?.isCollapsed !== false) {
    let ln = code.previousElementSibling
    if (!ln?.dataset.line) ln = ln?.previousElementSibling
    if (ln?.dataset.line) {
      const at = cellTarget(ln)
      const last = lastBox()
      const extend = event.shiftKey && last && last.path === at.path && last.side === at.side
      const start = extend ? Math.min(last.start, at.line) : at.line
      const end = extend ? Math.max(last.line, at.line) : at.line
      if (extend) composers = composers.filter(c => c !== last)
      const carry = extend ? last.text : undefined
      openComposer({ ...at, start, line: end, text: carry })
      return
    }
  }
  const head = t.closest('.file-head')
  const headToggle =
    head && !t.closest('button, label, input, a') && window.getSelection()?.isCollapsed !== false ? head.querySelector('[data-collapse]') : null
  const el = headToggle ?? t.closest('[data-uncommitted],[data-branch],[data-nav],[data-format],[data-act],[data-show],[data-expand],[data-collapse],[data-copy],[data-file-comment],[data-goto],[data-edit],[data-remove],[data-jump],[data-describe-edit],[data-send-now],[data-remove-at],[data-thread-act],[data-commit],[data-version],[data-ai-use],[data-ai-jump],[data-claude-act],[data-claude-jump]')
  if (!t.closest('#submit') && !t.closest('[data-act="review"]')) $('#submit').hidden = true
  if (!el) return
  const d = el.dataset
  if (d.threadAct) return threadAct(el)
  if (d.commit !== undefined) return showCommit(d.commit)
  if (d.version) return showVersion(Number(d.version))
  if (d.branch !== undefined && !el.classList.contains('trunk')) select(d.branch)
  if (d.nav) navigate(Number(d.nav))
  if (d.format) setPref('format', d.format)
  if (d.uncommitted) setPref('uncommitted', d.uncommitted)
  if (d.show) {
    shownHeavy.add(d.show)
    rerenderFile(d.show)
  }
  if (d.expand !== undefined) expand(el.closest('.file').dataset.file, d.expand)
  if (d.collapse) {
    const file = files.find(f => f.path === d.collapse)
    if (!file) return
    const wasClosed = isCollapsed(file)
    if (event.altKey) {
      collapsed.reset(wasClosed ? files.filter(isViewed).map(f => `open:${f.path}`) : files.map(f => f.path))
      renderAll()
      scrollToFile(file.path)
      return
    }
    collapsed.delete(file.path)
    collapsed.delete(`open:${file.path}`)
    if (!wasClosed) collapsed.add(file.path)
    else if (isViewed(file)) collapsed.add(`open:${file.path}`)
    rerenderFile(file.path)
    if (!wasClosed && cardOf(file.path).getBoundingClientRect().top < 0) scrollToFile(file.path)
    renderHeader()
  }
  if (d.copy) {
    copyText(d.copy).then(
      () => showTip(el, 'Copied to clipboard'),
      () => showTip(el, "Couldn't copy"),
    )
  }
  if (d.fileComment) {
    const file = files.find(f => f.path === d.fileComment)
    if (file && isCollapsed(file)) {
      collapsed.delete(file.path)
      if (isViewed(file)) collapsed.add(`open:${file.path}`)
    }
    openComposer({ path: d.fileComment, kind: 'file' })
  }
  if (d.goto) {
    const file = files.find(f => f.path === d.goto)
    if (file && isCollapsed(file)) {
      collapsed.delete(file.path)
      if (isViewed(file)) collapsed.add(`open:${file.path}`)
      rerenderFile(file.path)
    }
    scrollToFile(d.goto)
  }
  if (d.edit) {
    const comment = comments[Number(d.edit)]
    if (comment) openComposer(comment)
  }
  if (d.remove) {
    const [comment] = comments.splice(Number(d.remove), 1)
    persistComments()
    if (comment) rerenderFile(comment.path)
    renderHeader()
    renderCommentViews()
    renderDescriptionThreads()
  }
  if (d.removeAt !== undefined) {
    const target = jumps[Number(d.removeAt)]
    if (!target) return
    if (target.branch === selected) {
      comments.splice(target.index, 1)
      persistComments()
    } else {
      const list = stored(`comments:${target.branch}`, [])
      list.splice(target.index, 1)
      store(`comments:${target.branch}`, list.length ? list : undefined)
    }
    renderAll()
    return
  }
  if (d.jump) {
    const target = jumps[Number(d.jump)]
    $('#submit').hidden = true
    $('#comments-panel').hidden = true
    if (target) jumpTo(target)
  }
  if (d.act === 'versions-reset') {
    versionsOpen = false
    return pickVersions(0, current?.versions?.at(-1)?.number)
  }
  if (d.act === 'versions') {
    versionsOpen = !versionsOpen
    renderHeader()
    // the header is redrawn, so focus goes to the menu's choice (or back to its button)
    return document.querySelector(versionsOpen ? '#header .version-menu input:checked' : '#header [data-act="versions"]')?.focus()
  }
  if (d.act === 'comments') {
    renderCommentViews()
    requestAnimationFrame(() => $('#comments-panel:not([hidden]) .comment-item')?.focus())
    $('#comments-panel').hidden = !$('#comments-panel').hidden
    $('#ai-panel').hidden = true
  }
  if (d.act === 'ai') openChat(!$('#ai-panel').hidden)
  if (d.act === 'close-ai') $('#ai-panel').hidden = true
  if (d.act === 'ai-send') sendQuestion()
  if (d.act === 'claude-setup') setUp(el)
  if (d.act === 'ai-stop') runAction({ type: 'ask-stop' }).catch(() => {})
  if (d.act === 'ai-new') runAction({ type: 'ask-new' }).then(r => chatNote(r.ok ? '' : r.message), () => chatNote('The review server did not answer.'))
  if (d.act === 'ask-ai') askAboutLines(composerFor(el))
  if (d.aiUse) useAnswer(Number(d.aiUse))
  if (d.claudeAct) claudeNoteAct(el)
  if (d.act === 'ai-lines-clear') {
    chatAbout = null
    renderChatAbout()
  }
  if (d.claudeJump) {
    const n = noteById(d.claudeJump)
    // a dismissed note comes back on its lines
    if (n?.dismissed)
      runAction({ type: 'ask-note', id: n.id, restore: true }).then(
        r => r.ok || showTip(el, r.message),
        () => showTip(el, 'The review server did not answer'),
      )
    if (n) jumpTo({ branch: n.branch, path: n.path, side: 'new', line: n.line })
  }
  if (d.aiJump) {
    const about = chat.messages[Number(d.aiJump)]?.about
    if (about) jumpTo({ branch: about.branch, path: about.path, side: about.side, line: about.line })
  }
  if (d.act === 'close-comments') $('#comments-panel').hidden = true
  if (d.act === 'comments-tab' || d.act === 'gh-filter') {
    if (d.act === 'comments-tab') commentsTab = d.tab
    else ghFilter = d.filter
    renderCommentViews()
  }
  if (d.act === 'pr-ready') setReady(el)
  if (d.act === 'rerequest') updateReviewers(Number(d.number), [d.name], [])
  if (d.act === 'unrequest') updateReviewers(Number(d.number), [], [d.id])
  if (d.act === 'refresh-pr') {
    el.classList.add('spinning')
    api('/state?force=1&v=-2').catch(() => {})
  }
  if (d.act === 'label-remove') updateLabels(Number(d.number), [], [], [d.name])
  if (d.act === 'reviewers' || d.act === 'labels') {
    if (picker) closePicker()
    else if (d.act === 'labels') openLabelPicker(el)
    else openPicker(el)
  }
  if (d.act === 'describe') openDescribe(el.dataset.quote ?? descriptionSelection())
  if (d.act === 'describe-save') saveDescribe()
  if (d.act === 'describe-send' && $('#description .composer textarea')?.value.trim()) {
    saveDescribe()
    const index = comments.length - 1
    sendNow(comments[index], document.querySelector(`[data-send-now="${index}"]`) ?? el)
  }
  if (d.act === 'describe-cancel') {
    describing = null
    renderDescriptionThreads()
    saveDraft()
  }
  if (d.describeEdit !== undefined) openDescribe('', Number(d.describeEdit))
  if (d.act === 'compare-message') {
    prefs.compareMessage = !prefs.compareMessage
    store('compareMessage', prefs.compareMessage)
    renderDescription()
  }
  if (d.act === 'close-next-up') $('#next-up').hidden = true
  if (d.act === 'toggle-description') {
    descriptionOpen = !descriptionOpen
    renderDescription()
  }
  if (d.act === 'send-now') sendComposerNow(el, composerFor(el))
  if (d.sendNow !== undefined) {
    const comment = comments[Number(d.sendNow)]
    if (comment) sendNow(comment, el)
  }
  if (d.act === 'save') saveComposer(composerFor(el))
  if (d.act === 'cancel') closeComposer(composerFor(el))
  if (d.act === 'suggest') insertSuggestion(composerFor(el), el.closest('.composer')?.querySelector('textarea'))
  if (d.act === 'collapse-all' && shownChangePaths()) {
    const paths = shownChangePaths()
    const close = !paths.every(p => closedChanges.has(p))
    for (const path of paths) close ? closedChanges.add(path) : closedChanges.delete(path)
    syncChanges()
  } else if (d.act === 'collapse-all') {
    const allClosed = files.every(isCollapsed)
    collapsed.reset(allClosed ? files.filter(isViewed).map(f => `open:${f.path}`) : files.map(f => f.path))
    renderAll()
  }
  if (d.act === 'review') {
    renderCommentViews()
    // GitHub refuses approving or requesting changes on your own PR
    const own = !!selectedRow()?.pr?.viewerDidAuthor
    for (const input of document.querySelectorAll('#submit [name="event"]')) input.disabled = own && input.value !== 'COMMENT'
    if (own) document.querySelector('#submit [name="event"][value="COMMENT"]').checked = true
    $('#submit').hidden = !$('#submit').hidden
    if (!$('#submit').hidden) $('#summary').focus()
  }
  if (d.act === 'send') sendReview()
  if (d.act === 'discard') {
    clearComments()
    $('#submit').hidden = true
  }
})

let drag = null

// commenting without the mouse: l puts the cursor on the first line of the file in view, ↑↓ move it,
// ⇧↑↓ widen it to a range on that side, ↵ opens the comment box, Esc leaves
let keyRange = null
const keyLineRows = cell => [...(cell.closest('.file')?.querySelectorAll('tr') ?? [])].filter(tr => tr.querySelector('td.ln[data-line]'))
function paintKeyRange() {
  for (const cell of document.querySelectorAll('#diff td.ln.key-range')) cell.classList.remove('key-range')
  if (!keyRange) return
  const from = Math.min(keyRange.start, keyRange.end)
  const to = Math.max(keyRange.start, keyRange.end)
  for (const cell of document.querySelectorAll(`#diff td.ln[data-path="${CSS.escape(keyRange.path)}"][data-side="${keyRange.side}"]`)) {
    const line = Number(cell.dataset.line)
    if (from <= line && line <= to) cell.classList.add('key-range')
  }
}
function focusLine(cell) {
  if (!cell) return
  cell.tabIndex = -1
  cell.focus({ preventScroll: true })
  cell.scrollIntoView({ block: 'nearest' })
}
function lineKey(event, cell) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const rows = keyLineRows(cell)
    const at = rows.indexOf(cell.closest('tr'))
    const step = event.key === 'ArrowDown' ? 1 : -1
    const here = cellTarget(cell)
    if (event.shiftKey) {
      // a range stays on one side of the diff, as a GitHub comment does
      let i = at + step
      while (rows[i] && !rows[i].querySelector(`td.ln[data-line][data-side="${here.side}"]`)) i += step
      const next = rows[i]?.querySelector(`td.ln[data-line][data-side="${here.side}"]`)
      if (!next) return
      if (!keyRange || keyRange.path !== here.path || keyRange.side !== here.side) keyRange = { path: here.path, side: here.side, start: here.line, end: here.line }
      keyRange.end = Number(next.dataset.line)
      paintKeyRange()
      return focusLine(next)
    }
    keyRange = null
    paintKeyRange()
    const row = rows[at + step]
    return focusLine(row?.querySelector(`td.ln[data-line][data-side="${here.side}"]`) ?? row?.querySelector('td.ln[data-line]'))
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    const here = cellTarget(cell)
    const range = keyRange?.path === here.path && keyRange.side === here.side && keyRange.end === here.line ? keyRange : { start: here.line, end: here.line }
    keyRange = null
    paintKeyRange()
    return openComposer({ ...here, start: Math.min(range.start, range.end), line: Math.max(range.start, range.end) })
  }
  if (event.key === 'Escape') {
    keyRange = null
    paintKeyRange()
    cell.blur()
  }
}

const cellTarget = cell => ({ path: cell.dataset.path, side: cell.dataset.side, line: Number(cell.dataset.line) })

function paintDrag() {
  const from = Math.min(drag.start, drag.end)
  const to = Math.max(drag.start, drag.end)
  for (const cell of document.querySelectorAll('#diff td.ln[data-line]')) {
    const at = cellTarget(cell)
    cell.classList.toggle('in-range', at.path === drag.path && at.side === drag.side && from <= at.line && at.line <= to)
  }
}

document.addEventListener('mousedown', event => {
  const describe = event.target.closest('[data-act="describe"]')
  if (describe) describe.dataset.quote = descriptionSelection()
  const cell = event.button === 0 && event.target.closest('#diff td.ln[data-line]')
  if (!cell) return
  event.preventDefault()
  const at = cellTarget(cell)
  const last = lastBox()
  const extend = event.shiftKey && last && last.path === at.path && last.side === at.side
  if (extend) composers = composers.filter(c => c !== last)
  drag = { path: at.path, side: at.side, start: extend ? last.start : at.line, end: at.line, text: extend ? last.text : undefined }
  document.body.classList.add('selecting')
  paintDrag()
})

document.addEventListener('mouseover', event => {
  if (!drag) return
  const row = event.target.closest('#diff tr')
  const cell = [...(row?.querySelectorAll('td.ln[data-line]') ?? [])].find(
    c => c.dataset.path === drag.path && c.dataset.side === drag.side,
  )
  if (!cell) return
  const at = cellTarget(cell)
  if (at.path !== drag.path || at.side !== drag.side || at.line === drag.end) return
  drag.end = at.line
  paintDrag()
})

document.addEventListener('mouseup', () => {
  if (!drag) return
  const { path, side, start, end, text } = drag
  drag = null
  document.body.classList.remove('selecting')
  openComposer({ path, side, start: Math.min(start, end), line: Math.max(start, end), text })
})

document.addEventListener('change', event => {
  const t = event.target
  if (t.dataset.versionPick) {
    const n = Number(t.value)
    // the header is redrawn: the radio you moved with the arrows keeps focus
    requestAnimationFrame(() => document.querySelector(`#header [data-version-pick="${t.dataset.versionPick}"][value="${t.value}"]`)?.focus())
    const view = versionView ?? { from: prefs.compare === 'trunk' ? -1 : 0, to: current?.versions?.at(-1)?.number }
    if (t.dataset.versionPick === 'to') return pickVersions(view.from < 0 && n !== view.to ? 0 : Math.min(view.from, n - 1), n)
    return pickVersions(n, view.to)
  }
  if (t.dataset.viewed) {
    const file = files.find(f => f.path === t.dataset.viewed)
    if (!file) return
    store(viewedKey(file), t.checked)
    syncViewed(file.path, t.checked)
    collapsed.delete(file.path)
    collapsed.delete(`open:${file.path}`)
    rerenderFile(file.path)
    renderSidebar()
    renderHeader()
    if (t.checked && cardOf(file.path).getBoundingClientRect().top < $('#header').offsetHeight) scrollToFile(file.path)
  }
  if (t.dataset.toggle === 'whitespace') setPref('whitespace', !t.checked)
})

// the highlighted code under a comment box scrolls with it
document.addEventListener('scroll', event => event.target.matches?.('.hl-edit textarea') && (event.target.previousElementSibling.scrollTop = event.target.scrollTop), true)

document.addEventListener('keydown', event => {
  if (event.key === 'Tab' && indentCode(event)) return
  if (event.key === 'Escape' && document.querySelector('.reaction-menu')) {
    const id = document.querySelector('.reaction-menu').dataset.id
    document.querySelector('.reaction-menu').remove()
    return focusReactButton(id)
  }
  if (event.key === 'Escape' && versionsOpen) {
    versionsOpen = false
    renderHeader()
    return document.querySelector('#header [data-act="versions"]')?.focus()
  }
  if (event.target.closest('#picker input')) {
    const rows = [...document.querySelectorAll('#picker .person')]
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      pickerActive = Math.max(0, Math.min(rows.length - 1, pickerActive + (event.key === 'ArrowDown' ? 1 : -1)))
      rows.forEach((row, i) => row.classList.toggle('active', i === pickerActive))
      rows[pickerActive]?.scrollIntoView({ block: 'nearest' })
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      rows[pickerActive]?.click()
    }
    if (event.key === 'Escape') {
      const button = picker?.kind === 'labels' ? 'labels' : 'reviewers'
      closePicker()
      document.querySelector(`[data-act="${button}"]`)?.focus()
    }
    return
  }
  if (event.target.id === 'ai-code' && event.key === 'Enter') return setUp($('#ai-setup [data-do="code"]'))
  if (event.target.id === 'ai-input') {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      sendQuestion()
    }
    if (event.key === 'Escape') {
      $('#ai-panel').hidden = true
      // the shortcuts work again once the closed panel's field lets go
      event.target.blur()
    }
    return
  }
  if (event.key === 'Enter' && event.shiftKey && (event.metaKey || event.ctrlKey) && event.target.closest('.composer textarea')) {
    event.preventDefault()
    event.target.closest('.composer').querySelector('[data-act="send-now"], [data-act="describe-send"], [data-thread-act="note-reply"]')?.click()
    return
  }
  if (event.target.closest('#description .composer textarea')) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) saveDescribe()
    if (event.key === 'Escape') {
      describing = null
      renderDescriptionThreads()
      saveDraft()
    }
    return
  }
  const noteArea = event.target.closest('.thread-note textarea')
  if (noteArea) {
    const id = noteArea.closest('.thread-note').dataset.thread
    const act = event.key === 'Escape' ? 'note-cancel' : event.key === 'Enter' && (event.metaKey || event.ctrlKey) ? 'note-add' : ''
    if (act) threadAct({ dataset: { thread: id, threadAct: act } })
    return
  }
  if (event.target.closest('.composer textarea')) {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) saveComposer(composerFor(event.target))
    if (event.key === 'Escape') closeComposer(composerFor(event.target))
    return
  }
  if (event.target.matches('[data-draft]')) {
    const box = event.target.closest('[data-draft-box]')
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      box?.querySelector('.btn.primary')?.click()
    }
    if (event.key === 'Escape') box?.querySelector('[data-pr-act$="cancel"]')?.click()
    return
  }
  // a field keeps its own keys (Escape closes a select's list, or leaves a field), so nothing below runs from one
  if (event.target.closest('textarea, input, select')) {
    if (event.target.id === 'summary' && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) sendReview()
    if (event.key === 'Escape' && !$('#submit').hidden) {
      $('#submit').hidden = true
      event.target.blur()
    }
    return
  }
  const lineCell = event.target.closest?.('#diff td.ln[data-line]')
  if (lineCell && ['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey) return lineKey(event, lineCell)
  // the sidebar's files, commits and versions, and the comment list, open with Enter or Space
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[role="button"]:not(button)')) {
    event.preventDefault()
    // the sidebar is redrawn by the click: focus goes to the same item again
    const attr = ['data-branch', 'data-goto', 'data-commit', 'data-version', 'data-jump'].find(a => event.target.hasAttribute(a))
    const again = attr && `[role="button"][${attr}="${CSS.escape(event.target.getAttribute(attr))}"]`
    event.target.click()
    if (again) requestAnimationFrame(() => document.querySelector(again)?.focus())
    return
  }
  if (event.key === 'Escape') {
    // Escape closes what is open first; with nothing open it goes back to the inbox
    const open = peek || !$('#submit').hidden || !$('#comments-panel').hidden || picker || !$('#merge').hidden
    if (peek) setPeek(null)
    $('#submit').hidden = true
    $('#comments-panel').hidden = true
    closePicker()
    if (!open && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) location.href = $('#back').href
    return
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return
  // letters are where they are on every layout; [ and ] need ⌥ on German and other layouts, so they stay only as extras
  if (event.key === 'p' || event.key === '[') navigate(-1)
  if (event.key === 'n' || event.key === ']') navigate(1)
  if (event.key === 'j' || event.key === 'k') stepFile(event.key === 'j' ? 1 : -1)
  if (event.key === 'v' && fileInView) {
    const box = document.querySelector(`[data-viewed="${CSS.escape(fileInView)}"]`)
    box?.click()
    if (box?.checked) stepFile(1)
  }
  const button = { a: 'ai', c: 'comments', r: 'review' }[event.key]
  if (button) {
    event.preventDefault()
    document.querySelector(`#header [data-act="${button}"]`)?.click()
  }
  if (event.key === 'l') focusLine(document.querySelector(`#diff td.ln[data-line][data-path="${CSS.escape(fileInView ?? '')}"]`) ?? document.querySelector('#diff td.ln[data-line]'))
})

document.addEventListener('input', event => {
  const area = event.target
  paintWritten(area)
  if (area.id === 'summary') saveDraft()
  if (area.closest?.('.thread-note')) {
    const note = noteAt(area.closest('.thread-note').dataset.thread)
    if (note) note.text = area.value
    saveDraft()
  } else if (area.closest?.('#description .composer') && describing) {
    describing.text = area.value
    saveDraft()
  } else if (composerFor(area)) {
    composerFor(area).text = area.value
    saveDraft()
  }
  if (event.target.closest('#picker input') && picker) searchPicker(event.target.value.trim())
})

window.addEventListener('resize', () => document.documentElement.style.setProperty('--header-height', `${$('#header').offsetHeight}px`))

let deferred = null

const isTyping = () =>
  !!(composers.length || threadNotes.length || describing || document.activeElement?.matches('textarea, input:not([type=checkbox])'))

function flushState() {
  if (!deferred || (renderedKey && isTyping())) return
  const { restarted, threadsWere } = deferred
  deferred = null
  const threadsChanged = JSON.stringify(selectedRow()?.pr?.threads) !== threadsWere
  loadDiff(restarted).then(() => threadsChanged && !restarted && renderAll())
}

// change views come from cached HTML, so collapsed files are re-applied whenever they are drawn
const shownChangePaths = () => (commitView || versionView ? [...document.querySelectorAll('#commit-view [data-changes-file]')].map(d => d.dataset.changesFile) : null)
function syncChanges() {
  document.querySelectorAll('[data-changes-file]').forEach(d => (d.open = !closedChanges.has(d.dataset.changesFile)))
  const paths = shownChangePaths()
  const button = document.querySelector('[data-act="collapse-all"]')
  const label = paths?.length && paths.every(p => closedChanges.has(p)) ? 'Expand all' : 'Collapse all'
  if (paths && button && button.textContent !== label) button.textContent = label
}
new MutationObserver(syncChanges).observe(document.body, { childList: true, subtree: true })
document.addEventListener('click', event => {
  const block = event.target.closest('summary.changes-file')?.parentElement
  if (!block) return
  event.preventDefault()
  const path = block.dataset.changesFile
  if (!closedChanges.delete(path)) closedChanges.add(path)
  syncChanges()
})

document.addEventListener('focusin', event => {
  const field = event.target.closest?.('.reply-field input[data-note-field]')
  if (field) threadAct({ dataset: { thread: field.dataset.noteField, threadAct: 'add' } })
})

document.addEventListener('focusout', () => setTimeout(flushState, 0))
setInterval(flushState, 1000)

const paintFreshness = s => {
  showFreshness($('#freshness'), $('[data-act="refresh-pr"]'), { at: s.at, refreshing: s.refreshing })
  if (!s.refreshing) settleFailedMedia()
}

// a short note in its place: each engine draws a broken image differently, none of them well
function settleFailedMedia() {
  for (const el of document.querySelectorAll('[data-media][data-failed]')) {
    const note = document.createElement('span')
    note.className = 'media-failed'
    note.textContent = `${el.tagName === 'VIDEO' ? 'Video' : el.getAttribute('alt')?.trim() || 'Image'} could not be loaded from GitHub`
    el.replaceWith(note)
  }
}
setInterval(() => paintFreshness(state), 30_000)

async function poll() {
  for (;;) {
    // a hidden page asks for nothing, so GitHub is not queried for it; once shown it catches up at once
    while (document.hidden && stackRows().length) await new Promise(resolve => document.addEventListener('visibilitychange', resolve, { once: true }))
    try {
      const next = await api(`/state?v=${state.version}`)
      $('#connection').className = 'connection'
      $('#connection').title = 'Connected to the local review server: this page updates live'
      $('#offline-alert').hidden = true
      if (next.version === state.version) continue
      // shown before the check below: a refresh that changed nothing still moves the stamp
      paintFreshness(next)
      // the stack refreshes every 30s: a refresh that found nothing new must not re-render under the reader's cursor
      const same = s => JSON.stringify({ ...s, version: 0, at: 0, refreshing: 0, rows: s.rows ?? [] })
      if (state.version >= 0 && same(next) === same(state)) {
        state.version = next.version
        continue
      }
      const restarted = next.version < state.version
      const threadsWere = JSON.stringify(selectedRow()?.pr?.threads)
      state = { ...next, rows: next.rows ?? [] }
      if (!state.rows.some(r => r.branch === selected && !r.isTrunk)) {
        const fallback = state.rows.find(r => r.isCurrent && !r.isTrunk) ?? stackRows()[0]
        selected = ''
        if (fallback) select(fallback.branch)
      }
      renderStack()
      if (state.rows.length) preloadPickers()
      if (!stackRows().length) $('#notice').textContent = serverNotice() || 'Loading this pull request from GitHub…'
      // Otto reads along only while there is nothing to show yet
      $('#otto-loading').hidden = !!stackRows().length || !!state.error
      // the side column, tip and footer have nothing to say yet, and alone the side column slides to the left
      document.body.classList.toggle('loading', !stackRows().length)
      deferred = { restarted: restarted || !!deferred?.restarted, threadsWere: deferred?.threadsWere ?? threadsWere }
      flushState()
    } catch {
      $('#connection').className = 'connection offline'
      $('#connection').title = 'The local review server is not running: reopen Stack Review'
      $('#offline-alert').hidden = false
      await new Promise(resolve => setTimeout(resolve, 3000))
    }
  }
}

// segmented controls are radio groups: only the checked button is tabbable, arrow keys move and select
function radio(on) {
  return `role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}"`
}
document.addEventListener('keydown', event => {
  const button = event.target.closest?.('[role=radiogroup] > [role=radio]')
  const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
  if (!button || !step) return
  event.preventDefault()
  const group = [...button.parentElement.querySelectorAll(':scope > [role=radio]')]
  const next = group[(group.indexOf(button) + step + group.length) % group.length]
  // the click re-renders the group, so focus the new copy of the button afterwards
  const key = [...next.attributes].filter(a => a.name.startsWith('data-')).map(a => `[${a.name}="${CSS.escape(a.value)}"]`).join('')
  next.click()
  requestAnimationFrame(() => document.querySelector(`[role=radiogroup] > [role=radio]${key}`)?.focus())
})

/** A draggable edge that sets a width: drag it, use the arrow keys, or double-click to reset; the width is kept on this Mac. */
function resizable(handle, { key, variable, fallback, min, max, fromPointer }) {
  let width
  let wanted = stored(key, fallback)
  const set = value => {
    width = Math.round(Math.min(Math.max(value, min), Math.max(min, max())))
    document.body.style.setProperty(variable, `${width}px`)
    handle.setAttribute('aria-valuenow', width)
  }
  const save = () => ((wanted = width), store(key, width === fallback ? undefined : width))
  set(wanted)
  // a narrower window shrinks it for the moment, a wider one gives the chosen width back
  addEventListener('resize', () => set(wanted))
  handle.addEventListener('pointerdown', event => {
    handle.setPointerCapture(event.pointerId)
    handle.classList.add('dragging')
    document.body.classList.add('resizing')
    const move = e => set(fromPointer(e.clientX))
    handle.addEventListener('pointermove', move)
    handle.addEventListener(
      'lostpointercapture',
      () => {
        handle.removeEventListener('pointermove', move)
        handle.classList.remove('dragging')
        document.body.classList.remove('resizing')
        save()
      },
      { once: true },
    )
  })
  handle.addEventListener('dblclick', () => (set(fallback), save()))
  handle.addEventListener('keydown', event => {
    // the arrow moves the edge: right widens the sidebar and narrows the panel
    const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key]
    if (!step) return
    event.preventDefault()
    set(fromPointer(handle.getBoundingClientRect().left + 3 + step))
    save()
  })
}
const sidebarSize = () => $('#sidebar').getBoundingClientRect().width
resizable($('#sidebar-resize'), { key: 'sidebarWidth', variable: '--sidebar-width', fallback: 300, min: 200, max: () => Math.min(700, innerWidth - 400), fromPointer: x => x })
// the Ask Claude and Comments panels share one width; docked (from 1440px, as in app.css) the diff keeps 600px at least
const docks = matchMedia('(min-width: 1440px)')
resizable($('#panel-resize'), { key: 'panelWidth', variable: '--panel-size', fallback: 420, min: 320, max: () => (docks.matches ? innerWidth - sidebarSize() - 600 : innerWidth - 48), fromPointer: x => innerWidth - x })

comments = stored(`comments:${selected}`, [])
restoreDraft()
$('#back').href = `/?t=${encodeURIComponent(token)}`
poll()

/* images and videos in comments: pasted, dropped or picked, uploaded by the server with the user's gh (server/upload.mjs) */

const commentArea = el => {
  const area = el?.closest?.('.composer, [data-draft-box], #submit')?.querySelector('textarea')
  return area && area.id !== 'ai-input' ? area : null
}
const hasFiles = event => [...(event.dataTransfer?.types ?? [])].includes('Files')

// a placeholder goes in at the caret right away, so typing can go on while the file uploads
async function attachFiles(area, files) {
  if (!area || !files.length) return
  const bar = area.closest('.composer, [data-draft-box], #submit').querySelector('.attach')
  const marks = files.map(file => `![Uploading ${file.name.replace(/[[\]]/g, '')}…]()`)
  const { selectionStart: from, selectionEnd: to, value } = area
  const before = from && value[from - 1] !== '\n' ? '\n' : ''
  area.focus()
  area.setSelectionRange(from, to)
  document.execCommand('insertText', false, `${before}${marks.join('\n')}\n`)
  bar?.classList.remove('failed')
  if (bar) bar.textContent = `Uploading ${files.length === 1 ? files[0].name : `${files.length} files`}…`
  const errors = []
  await Promise.all(files.map(async (file, i) => {
    const result = await api(`/upload?name=${encodeURIComponent(file.name || 'image.png')}`, { method: 'POST', body: file }).catch(error => ({ error: `Could not upload ${file.name}: ${error.message}` }))
    if (result.error) errors.push(result.error)
    // the box may have been drawn again meanwhile, so the placeholder is looked up afresh
    const target = [...document.querySelectorAll('textarea')].find(a => a.value.includes(marks[i]))
    if (!target) return
    const at = target.selectionStart
    const grow = (result.markdown ?? '').length - marks[i].length - (result.markdown ? 0 : 1)
    target.value = target.value.replace(result.markdown ? marks[i] : `${marks[i]}\n`, result.markdown ?? '')
    if (document.activeElement === target) target.setSelectionRange(at + Math.max(grow, -at), at + Math.max(grow, -at))
    target.dispatchEvent(new Event('input', { bubbles: true }))
  }))
  if (!bar) return
  bar.classList.toggle('failed', !!errors.length)
  bar.textContent = errors.length ? errors.join(' · ') : 'Paste, drop or click to add images and videos'
}

const filePicker = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.png,.jpg,.jpeg,.gif,.svg,.mp4,.mov,.webm' })
let pickingFor = null
filePicker.addEventListener('change', () => {
  attachFiles(pickingFor, [...filePicker.files])
  filePicker.value = ''
})
document.addEventListener('click', event => {
  const bar = event.target.closest?.('[data-attach]')
  if (!bar) return
  pickingFor = commentArea(bar)
  filePicker.click()
})
document.addEventListener('paste', event => {
  const area = commentArea(event.target)
  const files = [...(event.clipboardData?.files ?? [])]
  if (!area || event.target !== area || !files.length) return
  event.preventDefault()
  attachFiles(area, files)
})
// a file dropped anywhere else must not replace the page with it
document.addEventListener('dragover', event => {
  if (!hasFiles(event)) return
  event.preventDefault()
  const box = commentArea(event.target)?.closest('.composer, [data-draft-box], #submit')
  document.querySelectorAll('.dropping').forEach(el => el !== box && el.classList.remove('dropping'))
  box?.classList.add('dropping')
  event.dataTransfer.dropEffect = box ? 'copy' : 'none'
})
document.addEventListener('dragleave', event => {
  if (!event.relatedTarget) document.querySelectorAll('.dropping').forEach(el => el.classList.remove('dropping'))
})
document.addEventListener('drop', event => {
  if (!hasFiles(event)) return
  event.preventDefault()
  document.querySelectorAll('.dropping').forEach(el => el.classList.remove('dropping'))
  attachFiles(commentArea(event.target), [...event.dataTransfer.files])
})

/* asking Claude Code about the PR: the server runs it read-only on the user's own subscription (server/ai.mjs) */

let chat = { version: -1, messages: [] }
let chatPolling = false

async function pollChat() {
  if (chatPolling) return
  chatPolling = true
  for (;;) {
    // the first load happens even while hidden, so the panel shows the conversation when it appears
    while (document.hidden && chat.version >= 0) await new Promise(resolve => document.addEventListener('visibilitychange', resolve, { once: true }))
    try {
      const next = await api(`/chat?v=${chat.version}`)
      if (next.version === chat.version) continue
      chat = { ...next, messages: next.messages ?? [] }
      renderChat()
      paintNotes()
    } catch {
      await new Promise(resolve => setTimeout(resolve, 3000))
    }
  }
}

function openChat(close = false) {
  $('#ai-panel').hidden = close
  if (close) return
  $('#comments-panel').hidden = true
  pollChat()
  pollSetup()
  renderChat()
  renderSetup()
  $('#ai-input').focus()
}

/* setting Claude Code up: the server installs it and runs its own sign-in (setUpClaude in server/server.mjs) */

let setup = { version: -1 }
let setupPolling = false

// checked each time the panel opens; follows the install or sign-in while the panel is open
async function pollSetup() {
  if (setupPolling) return
  setupPolling = true
  let force = true
  while (!$('#ai-panel').hidden) {
    while (document.hidden) await new Promise(resolve => document.addEventListener('visibilitychange', resolve, { once: true }))
    try {
      const next = await api(`/api/claude?v=${setup.version}${force ? '&force=1' : ''}`)
      force = false
      if (next.version === setup.version) continue
      setup = next
      renderSetup()
    } catch {
      await new Promise(resolve => setTimeout(resolve, 3000))
    }
  }
  setupPolling = false
}

const setupButton = (step, label, primary = true) => `<button class="btn${primary ? ' primary' : ' invisible'}" data-act="claude-setup" data-do="${step}">${label}</button>`

function setupStep() {
  const error = setup.error ? `<div class="ai-error">${esc(setup.error)}</div>` : ''
  if (setup.state === 'missing')
    return `<strong>Install Claude Code</strong><p>Ask Claude uses Claude Code on this Mac, with your Claude subscription rather than the API. It isn't installed yet.</p>${error}${setupButton('install', 'Install Claude Code')}<p class="muted">This runs <code>npm install -g @anthropic-ai/claude-code</code>.</p>`
  if (setup.state === 'installing') return '<strong>Install Claude Code</strong><div class="ai-activity">Installing Claude Code…</div>'
  if (setup.state === 'signed-out')
    return `<strong>Sign in to Claude Code</strong><p>Claude Code has its own sign-in, separate from the Claude app. Sign in once with the Claude account that has your subscription.</p>${error}${setupButton('sign-in', 'Sign in with Claude')}`
  if (setup.state === 'signing-in')
    return `<strong>Sign in to Claude Code</strong><div class="ai-activity">Finish signing in in your browser…</div>
      <p>${setup.url ? `Browser didn't open? <a href="${esc(setup.url)}" target="_blank" rel="noreferrer">Open the sign-in page</a>. ` : ''}If the page shows a code, paste it here:</p>
      <div class="ai-code"><input type="text" id="ai-code" placeholder="Code from the sign-in page" autocomplete="off" spellcheck="false">${setupButton('code', 'Continue', false)}</div>
      ${setupButton('cancel', 'Cancel', false)}`
  return ''
}

// until Claude Code is ready, the setup step takes the place of the question box
function renderSetup() {
  const step = setupStep()
  $('#ai-setup').innerHTML = step
  $('#ai-setup').hidden = !step
  $('#ai-panel .ai-ask').hidden = !!step
}

const claudeReady = () => !setup.state || setup.state === 'ready'

function setUp(button) {
  const code = button.dataset.do === 'code' ? $('#ai-code').value.trim() : ''
  if (button.dataset.do === 'code' && !code) return $('#ai-code').focus()
  button.disabled = true
  if (code) button.textContent = 'Checking…'
  api('/api/claude', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ do: button.dataset.do, code }) }).catch(() => {
    button.disabled = false
    showTip(button, 'The review server did not answer')
  })
}

const chatNote = text => {
  $('#ai-note').textContent = text
  $('#ai-note').hidden = !text
}

function chatItem(m, i) {
  if (m.role === 'you') {
    const pr = stackRows().length > 1 && m.pr ? `<span class="muted">#${m.pr}</span>` : ''
    const about = m.about ? `<button class="ai-about" data-ai-jump="${i}" title="Show these lines">${esc(m.about.path.split('/').pop())} · ${esc(rangeLabel(m.about))}</button>` : ''
    return `<div class="ai-msg you">${pr || about ? `<div class="ai-meta">${about}${pr}</div>` : ''}<div class="ai-text">${esc(m.text)}</div></div>`
  }
  const body = m.html ? `<div class="markdown">${cleanHtml(m.html)}</div>` : m.text ? `<div class="ai-text">${esc(m.text)}</div>` : ''
  const activity = m.running ? `<div class="ai-activity">${esc(m.activity || 'Writing…')}</div>` : ''
  const error = m.error ? `<div class="ai-error">${esc(m.error)}${m.fix ? `<code>${esc(m.fix)}</code>` : ''}</div>` : ''
  const notes = m.notes?.length
    ? `<div class="ai-meta ai-notes"><span class="muted">Notes on</span>${m.notes.map(n => `<button class="ai-about${n.dismissed ? ' dismissed' : ''}" data-claude-jump="${esc(n.id)}" title="${n.dismissed ? 'Dismissed: bring it back on its lines' : 'Show this note'}">${n.dismissed ? `<s>${esc(n.path.split('/').pop())} · ${esc(rangeLabel(n))}</s> <span class="note-restore">Restore</span>` : `${esc(n.path.split('/').pop())} · ${esc(rangeLabel(n))}`}</button>`).join('')}</div>`
    : ''
  const use = !m.running && !m.error && m.text ? `<div class="ai-actions"><button class="btn invisible" data-ai-use="${i}" title="Start a review comment with this answer">Use as comment</button></div>` : ''
  return `<div class="ai-msg claude">${body}${notes}${activity}${error}${use}</div>`
}

function renderChat() {
  const log = $('#ai-log')
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40
  const busy = chat.messages.some(m => m.running)
  log.innerHTML = chat.messages.length
    ? chat.messages.map(chatItem).join('')
    : `<div class="empty-note">Ask what a change does, whether something could break or where a function is used. Claude Code reads this PR's files on your Mac with your Claude subscription and can't change anything.<br><br>To ask about lines, select them in the diff and choose <strong>Ask Claude</strong>.</div>`
  if (atEnd) log.scrollTop = log.scrollHeight
  const button = $('#ai-panel [data-act="ai-send"], #ai-panel [data-act="ai-stop"]')
  button.dataset.act = busy ? 'ai-stop' : 'ai-send'
  button.textContent = busy ? 'Stop' : 'Ask'
  button.classList.toggle('primary', !busy)
  $('#ai-panel [data-act="ai-new"]').disabled = busy || !chat.messages.length
}

async function ask(question, about) {
  openChat()
  chatNote('')
  const result = await runAction({ type: 'ask', number: selectedRow()?.pr?.number, question, about }).catch(() => null)
  if (!result?.ok) chatNote(result?.message ?? 'The review server did not answer.')
  return !!result?.ok
}

// a reply to a note asks about its lines
let chatAbout = null
function renderChatAbout() {
  const box = $('#ai-lines')
  box.hidden = !chatAbout
  $('#ai-input').placeholder = chatAbout ? `Ask about ${rangeLabel(chatAbout)}…` : 'Ask about this PR…'
  box.innerHTML = chatAbout ? `<span class="muted">About</span><span class="ai-about">${esc(chatAbout.path.split('/').pop())} · ${esc(rangeLabel(chatAbout))}</span><button class="btn icon invisible" data-act="ai-lines-clear" title="Ask about the whole PR" aria-label="Ask about the whole PR">✕</button>` : ''
}

async function sendQuestion() {
  const input = $('#ai-input')
  const question = input.value.trim()
  if (!question) return input.focus()
  const about = chatAbout?.branch === selected ? chatAbout : undefined
  input.value = ''
  chatAbout = null
  renderChatAbout()
  // a whole file has no lines to send: its path goes into the question
  const asked = about && isFile(about) ? ask(`About \`${about.path}\`: ${question}`) : ask(question, about)
  if (await asked) return
  input.value = question
  chatAbout = about ?? null
  renderChatAbout()
}

function claudeNoteAct(button) {
  const n = noteById(button.dataset.claudeNote)
  if (!n) return
  const lines = { path: n.path, side: 'new', start: n.start, line: n.line }
  if (button.dataset.claudeAct === 'reply') {
    chatAbout = { ...lines, branch: n.branch, code: codeAt(lines) }
    openChat()
    renderChatAbout()
  }
  // the note becomes your own draft: it's posted only with your review
  if (button.dataset.claudeAct === 'use') openComposer({ ...lines, text: n.body })
  if (button.dataset.claudeAct === 'dismiss') {
    button.disabled = true
    runAction({ type: 'ask-note', id: n.id }).then(
      r => r.ok || ((button.disabled = false), showTip(button, r.message)),
      () => ((button.disabled = false), showTip(button, 'The review server did not answer')),
    )
  }
}

// the lines become the chat question's context: you write the question there, and what you had typed comes along
function askAboutLines(composer) {
  if (!composer) return
  // the comment box stays until Claude Code is set up
  if (!claudeReady()) return openChat()
  chatAbout = isFile(composer)
    ? { kind: 'file', path: composer.path, branch: selected }
    : { path: composer.path, side: composer.side, start: composer.start, line: composer.line, code: codeAt(composer), branch: selected }
  const typed = composer.text?.trim()
  closeComposer(composer)
  openChat()
  renderChatAbout()
  const input = $('#ai-input')
  if (typed) input.value = [input.value.trim(), typed].filter(Boolean).join('\n')
  input.focus()
  input.setSelectionRange(input.value.length, input.value.length)
}

// an answer about lines starts a comment on them, any other answer goes into the review's summary; nothing is posted
function useAnswer(index) {
  const answer = chat.messages[index]
  const about = chat.messages[index - 1]?.about
  if (!answer?.text) return
  if (about && about.branch === selected) {
    openComposer({ path: about.path, side: about.side, start: about.start, line: about.line, text: answer.text })
    jumpTo({ branch: about.branch, path: about.path, side: about.side, line: about.line })
    return
  }
  $('#summary').value = [$('#summary').value.trim(), answer.text].filter(Boolean).join('\n\n')
  saveDraft()
  if ($('#submit').hidden) document.querySelector('[data-act="review"]')?.click()
}

/* beyond the diff: conversation, editing comments and the PR, checks, merging */


const typingIn = el => el.contains(document.activeElement) && document.activeElement.matches('textarea, input')

function findComment(id) {
  const timeline = selectedRow()?.pr?.timeline?.find(c => c.id === id)
  if (timeline) return { comment: timeline }
  for (const thread of threadList()) {
    const comment = thread.comments.find(c => c.id === id)
    if (comment) return { comment, thread }
  }
  return {}
}

function draftField(key, placeholder, initial = '', tag = 'textarea') {
  if (!drafts.has(key)) drafts.set(key, initial)
  return tag === 'input'
    ? `<input type="text" data-draft="${esc(key)}" placeholder="${esc(placeholder)}" value="${esc(drafts.get(key))}">`
    : `<textarea data-draft="${esc(key)}" placeholder="${esc(placeholder)}">${esc(drafts.get(key))}</textarea>`
}

// GitHub's reactions, in GitHub's order
const REACTIONS = { THUMBS_UP: ['👍', '+1'], THUMBS_DOWN: ['👎', '-1'], LAUGH: ['😄', 'Laugh'], HOORAY: ['🎉', 'Hooray'], CONFUSED: ['😕', 'Confused'], HEART: ['❤️', 'Heart'], ROCKET: ['🚀', 'Rocket'], EYES: ['👀', 'Eyes'] }

const reactionsRow = c => {
  const pills = Object.entries(REACTIONS).map(([content, [emoji, label]]) => {
    const r = c.reactions?.find(x => x.content === content)
    return r?.count
      ? `<button class="reaction${r.mine ? ' mine' : ''}" data-pr-act="react" data-id="${esc(c.id)}" data-content="${content}" aria-pressed="${!!r.mine}" title="${label}: ${r.count}${r.mine ? ', including you' : ''}">${emoji}<span>${r.count}</span></button>`
      : ''
  })
  return pills.join('') ? `<div class="reactions">${pills.join('')}</div>` : ''
}

const focusReactButton = id => document.querySelector(`[data-pr-act="react-menu"][data-id="${CSS.escape(id)}"]`)?.focus()

function toggleReactionMenu(button) {
  const open = document.querySelector('.reaction-menu')
  open?.remove()
  const { comment } = findComment(button.dataset.id)
  if (!comment || open?.dataset.id === comment.id) return
  const menu = document.createElement('div')
  menu.className = 'reaction-menu'
  menu.dataset.id = comment.id
  menu.innerHTML = Object.entries(REACTIONS)
    .map(([content, [emoji, label]]) => {
      const mine = !!comment.reactions?.some(r => r.content === content && r.mine)
      return `<button class="${mine ? 'mine' : ''}" data-pr-act="react" data-id="${esc(comment.id)}" data-content="${content}" aria-pressed="${mine}" aria-label="${label}" title="${label}">${emoji}</button>`
    })
    .join('')
  document.body.append(menu)
  const rect = button.getBoundingClientRect()
  menu.style.left = `${Math.max(8, Math.min(rect.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`
  menu.style.top = `${rect.bottom + menu.offsetHeight + 4 > innerHeight ? rect.top - menu.offsetHeight - 4 : rect.bottom + 4}px`
  menu.querySelector('button').focus()
}

// shown at once, put back if GitHub refuses
async function toggleReaction(button) {
  document.querySelector('.reaction-menu')?.remove()
  const { id, content } = button.dataset
  const { comment, thread } = findComment(id)
  if (!comment) return
  const before = comment.reactions ?? []
  const had = before.find(r => r.content === content)
  const add = !had?.mine
  const paint = () => (thread ? refreshThread(thread) : renderTimeline())
  comment.reactions = had
    ? before.map(r => (r === had ? { ...r, count: r.count + (add ? 1 : -1), mine: add } : r)).filter(r => r.count)
    : [...before, { content, count: 1, mine: true }]
  paint()
  focusReactButton(id)
  const result = await runAction({ type: 'reaction', subjectId: id, content, add }).catch(() => null)
  if (result?.ok) return
  comment.reactions = before
  paint()
  $('#notice').textContent = `GitHub refused the reaction: ${result?.message ?? 'the review server did not answer'}`
}

const myAvatar = () => `https://avatars.githubusercontent.com/${encodeURIComponent(state.viewer ?? '')}?s=40`
// what shows for your comment until GitHub has it: plain text, no buttons, since it has no id on GitHub yet
const pendingComment = body => ({ id: `pending:${Date.now()}`, pending: true, author: state.viewer ?? 'you', avatar: myAvatar(), body, bodyHtml: plainHtml(body), createdAt: new Date().toISOString(), reactions: [] })
const plainHtml = text => (text.trim() ? `<p>${esc(text).replaceAll('\n', '<br>')}</p>` : '')

const commentButtons = (kind, c) =>
  c.pending ? '' :
  `<button class="btn invisible react-add" data-pr-act="react-menu" data-id="${esc(c.id)}" title="Add a reaction" aria-label="Add a reaction">${ICONS.smiley}</button>` +
  (c.canEdit && editing?.id !== c.id ? `<button class="btn invisible" data-pr-act="edit" data-id="${esc(c.id)}">Edit</button>` : '') +
  (c.canDelete ? `<button class="btn invisible" data-pr-act="delete" data-kind="${kind}" data-id="${esc(c.id)}" title="Delete this comment on GitHub">Delete</button>` : '')

const editBox = (kind, c) =>
  `<div class="edit-box" data-draft-box>${highlighted(draftField(`edit:${c.id}`, 'Comment', c.body), drafts.get(`edit:${c.id}`), findComment(c.id).thread)}${ATTACH}<div class="actions"><span class="error" role="alert"></span>
    <button class="btn" data-pr-act="edit-cancel" data-id="${esc(c.id)}">Cancel</button>
    <button class="btn primary" data-pr-act="edit-save" data-kind="${kind}" data-id="${esc(c.id)}">Save${SAVE_KEY}</button></div></div>`

function showError(button, result) {
  const message = result ? (result.message ?? 'GitHub refused the change') : 'The review server did not answer'
  const slot = button.closest('[data-draft-box], #merge, #checks-section')?.querySelector('.error')
  if (slot) slot.textContent = message
  else showTip(button, message)
}

async function prAction(button, body, busy) {
  const label = button.innerHTML
  button.disabled = true
  button.textContent = busy
  const result = await runAction(body).catch(() => null)
  button.disabled = false
  button.innerHTML = label
  if (!result?.ok) showError(button, result)
  return result?.ok ? result : null
}

/* conversation */

const REVIEW_BADGES = { APPROVED: ['sent', 'Approved'], CHANGES_REQUESTED: ['changes', 'Requested changes'], COMMENTED: ['', 'Reviewed'], DISMISSED: ['', 'Dismissed'] }

function timelineItem(c) {
  const [cls, label] = c.kind === 'review' ? (REVIEW_BADGES[c.state] ?? ['', 'Reviewed']) : ['', '']
  const body = editing?.id === c.id ? editBox(c.kind, c) : (c.bodyHtml?.trim() ? `<div class="markdown">${cleanHtml(c.bodyHtml)}</div>` : '') + reactionsRow(c)
  return `<div class="comment gh timeline-item">
    <div class="comment-head">${avatar({ avatarUrl: c.avatar })}<strong>${esc(c.author)}</strong>${label ? `<span class="badge ${cls}">${label}</span>` : ''}${ghBadge(c.url)}<span>${esc(
      timeAgo(Date.parse(c.createdAt)),
    )}</span><span class="spacer"></span><span class="head-actions">${commentButtons(c.kind, c)}</span></div>
    ${body ? `<div class="gh-thread"><div class="gh-comment">${body}</div></div>` : ''}</div>`
}

function renderTimeline() {
  const section = $('#timeline')
  const pr = selectedRow()?.pr
  section.hidden = !pr || !!pr.partial
  // re-rendering under the caret would lose it; the next render picks the change up
  if (!pr || typingIn(section)) return
  const items = pr.timeline ?? []
  const shown = timelineOpen ? items : items.slice(-3)
  const earlier = items.length - shown.length
  section.innerHTML = `<div class="timeline-head"><strong>Conversation</strong><span class="muted">${items.length || 'No comments yet'}</span></div>
    ${earlier ? `<button class="btn invisible timeline-more" data-pr-act="timeline-all">Show ${earlier} earlier</button>` : ''}
    ${shown.map(timelineItem).join('')}
    <div class="timeline-new" data-draft-box>${draftField(`new:${pr.number}`, 'Leave a comment on this PR')}${ATTACH}
      <div class="actions"><span class="error" role="alert"></span><button class="btn primary" data-pr-act="comment-add">Comment${SAVE_KEY}</button></div></div>`
}

async function addComment(button) {
  const pr = selectedRow()?.pr
  const key = `new:${pr.number}`
  const body = (drafts.get(key) ?? '').trim()
  if (!body) return button.closest('[data-draft-box]').querySelector('textarea').focus()
  const stand = pendingComment(body)
  ;(pr.timeline ??= []).push(stand)
  drafts.delete(key)
  document.activeElement?.blur()
  renderTimeline()
  const result = await runAction({ type: 'comment-add', number: pr.number, body }).catch(() => null)
  const at = pr.timeline.indexOf(stand)
  if (result?.ok) {
    if (at >= 0 && result.data?.comment) pr.timeline.splice(at, 1, result.data.comment)
  } else {
    if (at >= 0) pr.timeline.splice(at, 1)
    if (!drafts.get(key)) drafts.set(key, body)
    $('#notice').textContent = `Comment not posted, it is back in its box: ${result?.message ?? 'the review server did not answer'}`
  }
  renderTimeline()
}

function startEditing(id) {
  const { comment, thread } = findComment(id)
  if (!comment) return
  editing = { id }
  thread ? refreshThread(thread) : renderTimeline()
  document.querySelector(`[data-draft="edit:${CSS.escape(id)}"]`)?.focus()
}

function stopEditing(id, thread) {
  drafts.delete(`edit:${id}`)
  editing = null
  document.activeElement?.blur()
  thread ? refreshThread(thread) : renderTimeline()
}

async function saveEdit(button) {
  const { id, kind } = button.dataset
  const { comment, thread } = findComment(id)
  const body = (drafts.get(`edit:${id}`) ?? '').trim()
  if (!comment || !body) return
  const before = { body: comment.body, bodyHtml: comment.bodyHtml }
  // GitHub renders the Markdown; plain text stands in until it answers
  Object.assign(comment, { body, bodyHtml: plainHtml(body) })
  stopEditing(id, thread)
  const result = await runAction({ type: 'comment-edit', kind, commentId: id, body }).catch(() => null)
  if (result?.ok) {
    if (result.data?.bodyHtml && comment.body === body) comment.bodyHtml = result.data.bodyHtml
  } else {
    if (comment.body === body) Object.assign(comment, before)
    drafts.set(`edit:${id}`, body)
    $('#notice').textContent = `Edit not saved, it is back in the editor: ${result?.message ?? 'the review server did not answer'}`
    return startEditing(id)
  }
  thread ? refreshThread(thread) : renderTimeline()
}

async function deleteComment(button) {
  const { id, kind } = button.dataset
  if (!confirm('Delete this comment on GitHub? This cannot be undone.')) return
  const { comment, thread } = findComment(id)
  const pr = selectedRow()?.pr
  let restore = () => {}
  if (thread) {
    const at = thread.comments.indexOf(comment)
    thread.comments.splice(at, 1)
    // GitHub drops a thread with its last comment
    const list = threadList()
    const threadAt = thread.comments.length ? -1 : list.indexOf(thread)
    if (threadAt >= 0) list.splice(threadAt, 1)
    refreshThread(thread)
    restore = () => {
      thread.comments.splice(at, 0, comment)
      if (threadAt >= 0 && !list.includes(thread)) list.splice(threadAt, 0, thread)
      if (list === threadList()) refreshThread(thread)
    }
  } else if (pr && comment) {
    const at = pr.timeline.indexOf(comment)
    pr.timeline.splice(at, 1)
    renderTimeline()
    restore = () => {
      pr.timeline.splice(at, 0, comment)
      renderTimeline()
    }
  }
  const result = await runAction({ type: 'comment-delete', kind, commentId: id }).catch(() => null)
  if (result?.ok) return
  restore()
  $('#notice').textContent = `Not deleted: ${result?.message ?? 'the review server did not answer'}`
}

/* title and description */

const prEditor = pr =>
  `<div class="pr-editor" data-draft-box>${draftField(`title:${pr.number}`, 'Title', pr.title, 'input')}${draftField(`body:${pr.number}`, 'Description (Markdown)', pr.body ?? '')}${ATTACH}
    <div class="actions"><span class="error" role="alert"></span><button class="btn" data-pr-act="pr-edit-cancel">Cancel</button><button class="btn primary" data-pr-act="pr-edit-save">Save${SAVE_KEY}</button></div></div>`

function closePrEditor() {
  const pr = selectedRow()?.pr
  if (pr) for (const key of [`title:${pr.number}`, `body:${pr.number}`]) drafts.delete(key)
  editing = null
  document.activeElement?.blur()
  renderHeader()
}

async function savePrEdit() {
  const pr = selectedRow()?.pr
  const title = (drafts.get(`title:${pr.number}`) ?? '').trim()
  const body = drafts.get(`body:${pr.number}`) ?? ''
  const before = { title: pr.title, body: pr.body, bodyHtml: pr.bodyHtml }
  // GitHub renders the Markdown; plain text stands in until the refresh brings it
  Object.assign(pr, { title, body, bodyHtml: plainHtml(body) })
  closePrEditor()
  const result = await runAction({ type: 'pr-edit', number: pr.number, title, body }).catch(() => null)
  if (result?.ok) return
  if (pr.title === title && pr.body === body) Object.assign(pr, before)
  drafts.set(`title:${pr.number}`, title)
  drafts.set(`body:${pr.number}`, body)
  if (selectedRow()?.pr === pr) editing = { id: `pr:${pr.number}` }
  renderHeader()
  $('#notice').textContent = `Title and description not saved, they are back in the editor: ${result?.message ?? 'the review server did not answer'}`
}

/* checks */

const CHECK_MARKS = { pass: '✓', fail: '✗', pending: '●', skip: '–' }
const CHECK_ORDER = { fail: 0, pending: 1, pass: 2, skip: 3 }
const httpUrl = url => (/^https?:\/\//i.test(url ?? '') ? url : '')

function renderChecks() {
  const checks = selectedRow()?.pr?.checks ?? []
  $('#checks-section').hidden = !checks.length
  if (!checks.length) return
  const count = s => checks.filter(c => c.state === s).length
  $('#checks-summary').textContent = [count('fail') && `${count('fail')} failing`, count('pending') && `${count('pending')} running`, count('pass') && `${count('pass')} passed`]
    .filter(Boolean)
    .join(' · ')
  const rows = [...checks]
    .sort((a, b) => CHECK_ORDER[a.state] - CHECK_ORDER[b.state] || a.name.localeCompare(b.name))
    .map(c => {
      const url = httpUrl(c.url)
      const inner = `<span class="check-mark">${CHECK_MARKS[c.state]}</span><span class="check-name">${esc(c.name)}</span>${c.required ? '<span class="check-req">Required</span>' : ''}`
      const title = esc(c.description || c.name)
      return url ? `<a class="check-item ${c.state}" href="${esc(url)}" target="_blank" rel="noreferrer" title="${title}">${inner}</a>` : `<div class="check-item ${c.state}" title="${title}">${inner}</div>`
    })
  const rerun = checks.some(c => c.state === 'fail' && c.runId) ? '<div class="checks-foot"><button class="btn small" data-pr-act="rerun">Re-run failed</button><span class="error" role="alert"></span></div>' : ''
  $('#checks').innerHTML = rows.join('') + rerun
}

/* merging */

const MERGE_STATES = {
  CLEAN: ['pass', 'Ready to merge'],
  HAS_HOOKS: ['pass', 'Ready to merge'],
  UNSTABLE: ['pending', 'Mergeable, but some checks fail'],
  BEHIND: ['pending', 'Behind its base branch'],
  BLOCKED: ['fail', 'Blocked: needs approvals or passing required checks'],
  DIRTY: ['fail', 'Has merge conflicts'],
  DRAFT: ['skip', 'Draft: mark it ready for review to merge'],
  UNKNOWN: ['skip', 'GitHub is still checking whether it can merge'],
}
const METHOD_NAMES = { MERGE: 'Merge commit', SQUASH: 'Squash and merge', REBASE: 'Rebase and merge' }
const MERGE_BUSY = { merge: 'Merging…', auto: 'Turning on…', 'auto-off': 'Turning off…', queue: 'Queueing…', dequeue: 'Removing…', 'update-branch': 'Updating…', close: 'Closing…', reopen: 'Reopening…' }
const MERGE_DONE = { merge: 'Merged ✓', auto: 'Auto-merge on ✓', 'auto-off': 'Auto-merge off', queue: 'Added to the merge queue ✓', dequeue: 'Removed from the queue', 'update-branch': 'Branch updated ✓', close: 'Closed', reopen: 'Reopened ✓' }

const MERGE_SHOWN = {
  close: () => ({ state: 'CLOSED' }),
  reopen: () => ({ state: 'OPEN' }),
  auto: () => ({ autoMerge: { method: mergeMethod, by: state.viewer } }),
  'auto-off': () => ({ autoMerge: null }),
  queue: () => ({ inMergeQueue: true }),
  dequeue: () => ({ inMergeQueue: false }),
}

function mergeButton(pr) {
  if (pr.state === 'CLOSED') return pr.can?.reopen ? '<button class="btn" data-pr-act="merge" data-how="reopen">Reopen</button>' : ''
  if (pr.state !== 'OPEN') return ''
  const [cls] = MERGE_STATES[pr.mergeState] ?? MERGE_STATES.UNKNOWN
  const label = pr.inMergeQueue ? `Queued${pr.queuePosition ? ` #${pr.queuePosition}` : ''}` : pr.autoMerge ? 'Auto-merge on' : 'Merge'
  return `<button class="btn merge-open ${cls}" data-pr-act="merge-open" title="${esc((MERGE_STATES[pr.mergeState] ?? MERGE_STATES.UNKNOWN)[1])}"><i class="merge-dot"></i>${label} ▾</button>`
}

function renderMergeBox() {
  const box = $('#merge')
  const pr = selectedRow()?.pr
  if (box.hidden) return
  if (pr?.state !== 'OPEN') return void (box.hidden = true)
  const [cls, label] = MERGE_STATES[pr.mergeState] ?? MERGE_STATES.UNKNOWN
  const methods = state.merge?.methods ?? []
  if (!methods.includes(mergeMethod)) mergeMethod = state.merge?.preferred ?? methods[0] ?? ''
  const count = s => (pr.checks ?? []).filter(c => c.state === s).length
  const review = { APPROVED: 'Approved', CHANGES_REQUESTED: 'Changes requested', REVIEW_REQUIRED: 'Review required' }[pr.reviewDecision]
  const facts = [review, count('fail') && `${count('fail')} failing check${count('fail') === 1 ? '' : 's'}`, count('pending') && `${count('pending')} running`].filter(Boolean)
  const mergeable = pr.mergeable !== 'CONFLICTING' && !pr.isDraft
  const ready = ['CLEAN', 'HAS_HOOKS', 'UNSTABLE'].includes(pr.mergeState)
  const asAdmin = !ready && mergeable && pr.can?.mergeAsAdmin
  let actions
  if (pr.mergeQueue) {
    actions = pr.inMergeQueue
      ? '<button class="btn" data-pr-act="merge" data-how="dequeue">Remove from merge queue</button>'
      : `<button class="btn primary" data-pr-act="merge" data-how="queue" ${mergeable ? '' : 'disabled'}>Add to merge queue</button>`
  } else {
    const picker =
      methods.length > 1
        ? `<div class="merge-methods" role="radiogroup" aria-label="Merge method">${methods
            .map(m => `<label><input type="radio" name="merge-method" value="${m}" ${m === mergeMethod ? 'checked' : ''}>${METHOD_NAMES[m]}</label>`)
            .join('')}</div>`
        : `<div class="muted">${esc(METHOD_NAMES[mergeMethod] ?? '')}</div>`
    const auto = pr.autoMerge
      ? '<button class="btn" data-pr-act="merge" data-how="auto-off">Turn off auto-merge</button>'
      : pr.can?.enableAutoMerge
        ? `<button class="btn" data-pr-act="merge" data-how="auto">Merge when ready</button>${
            pr.nativeStack ? '<label class="switch"><input type="checkbox" data-merge-stack checked>With the PRs below it in the stack</label>' : ''
          }`
        : ''
    actions = `${picker}<div class="merge-buttons">${auto}<button class="btn${asAdmin ? ' danger' : ' primary'}" data-pr-act="merge" data-how="merge" ${ready || asAdmin ? '' : 'disabled'}>${
      asAdmin ? 'Merge as admin, bypassing rules' : 'Merge now'
    }</button></div>`
  }
  box.innerHTML = `<strong>Merge #${pr.number}</strong>
    <div class="merge-status ${cls}"><i class="merge-dot"></i>${esc(label)}</div>
    ${facts.length ? `<div class="muted">${esc(facts.join(' · '))}</div>` : ''}
    ${pr.autoMerge ? `<div class="muted">Auto-merge (${esc(METHOD_NAMES[pr.autoMerge.method] ?? pr.autoMerge.method)}) turned on by ${esc(pr.autoMerge.by ?? 'someone')}</div>` : ''}
    ${pr.mergeState === 'BEHIND' && pr.can?.updateBranch ? '<div><button class="btn" data-pr-act="merge" data-how="update-branch">Update branch</button></div>' : ''}
    ${actions}
    <div class="error" role="alert"></div>`
}

async function mergeAction(button) {
  const pr = selectedRow()?.pr
  const how = button.dataset.how
  if (!pr) return
  if (how === 'merge' && !confirm(`${METHOD_NAMES[mergeMethod] ?? 'Merge'}: #${pr.number} ${pr.title}?`)) return
  if (how === 'close' && !confirm(`Close #${pr.number} without merging?`)) return
  const includeStack = !!$('#merge [data-merge-stack]')?.checked
  const body = { type: 'pr-merge', number: pr.number, how, method: mergeMethod, includeStack }
  // merging and updating the branch can fail for many reasons, so those wait for GitHub; the rest show at once
  const shown = MERGE_SHOWN[how]?.()
  if (shown) {
    const before = { state: pr.state, autoMerge: pr.autoMerge, inMergeQueue: pr.inMergeQueue }
    Object.assign(pr, shown)
    $('#merge').hidden = true
    renderHeader()
    renderStack()
    showTip(document.querySelector('[data-pr-act="merge-open"]') ?? $('#header h1'), MERGE_DONE[how])
    const result = await runAction(body).catch(() => null)
    if (result?.ok) return
    if (Object.entries(shown).every(([k, v]) => pr[k] === v)) Object.assign(pr, before)
    renderHeader()
    renderStack()
    $('#notice').textContent = `GitHub refused it: ${result?.message ?? 'the review server did not answer'}`
    return
  }
  const result = await prAction(button, body, MERGE_BUSY[how])
  if (!result) return
  $('#merge').hidden = true
  showTip(document.querySelector('[data-pr-act="merge-open"]') ?? $('#header h1'), MERGE_DONE[how])
}

// the failed checks show as running at once; they go back to failed if GitHub refuses
async function rerunChecks() {
  const pr = selectedRow()?.pr
  if (!pr) return
  const before = pr.checks
  pr.checks = (pr.checks ?? []).map(c => (c.state === 'fail' && c.runId ? { ...c, state: 'pending' } : c))
  renderChecks()
  const result = await runAction({ type: 'checks-rerun', number: pr.number }).catch(() => null)
  if (result?.ok) return
  pr.checks = before
  if (selectedRow()?.pr === pr) renderChecks()
  $('#notice').textContent = `Not re-run: ${result?.message ?? 'the review server did not answer'}`
}

function syncViewed(path, viewed) {
  const pr = selectedRow()?.pr
  if (!pr || !ownDiff()) return
  pr.viewed = viewed ? [...new Set([...(pr.viewed ?? []), path])] : (pr.viewed ?? []).filter(p => p !== path)
  // the mark stays here either way (it is stored locally too); say when GitHub didn't take it
  runAction({ type: 'file-viewed', number: pr.number, path, viewed })
    .catch(() => null)
    .then(r => r?.ok || ($('#notice').textContent = `GitHub didn't save the viewed mark on ${path}: ${r?.message ?? 'the review server did not answer'}`))
}

document.addEventListener('click', event => {
  const t = event.target
  if (!t.closest('#merge') && !t.closest('[data-pr-act="merge-open"]')) $('#merge').hidden = true
  if (!t.closest('.reaction-menu, [data-pr-act="react-menu"]')) document.querySelector('.reaction-menu')?.remove()
  const el = t.closest('[data-pr-act]')
  if (!el || el.disabled) return
  const act = el.dataset.prAct
  if (act === 'react-menu') return toggleReactionMenu(el)
  if (act === 'react') return toggleReaction(el)
  if (act === 'merge-open') {
    $('#merge').hidden = !$('#merge').hidden
    renderMergeBox()
    if (!$('#merge').hidden) $('#merge').querySelector('input:checked, button:not([disabled]), input')?.focus()
    return
  }
  if (act === 'merge') return mergeAction(el)
  if (act === 'timeline-all') {
    timelineOpen = true
    return renderTimeline()
  }
  if (act === 'comment-add') return addComment(el)
  if (act === 'edit') return startEditing(el.dataset.id)
  if (act === 'edit-cancel') return stopEditing(el.dataset.id, findComment(el.dataset.id).thread)
  if (act === 'edit-save') return saveEdit(el)
  if (act === 'delete') return deleteComment(el)
  if (act === 'pr-edit') {
    editing = { id: `pr:${selectedRow()?.pr?.number}` }
    renderHeader()
    return document.querySelector('.pr-editor input')?.focus()
  }
  if (act === 'pr-edit-cancel') return closePrEditor()
  if (act === 'pr-edit-save') return savePrEdit(el)
  if (act === 'rerun') rerunChecks()
})
document.addEventListener('change', event => {
  if (event.target.name === 'merge-method') mergeMethod = event.target.value
})
document.addEventListener('input', event => {
  if (event.target.dataset?.draft) drafts.set(event.target.dataset.draft, event.target.value)
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('#merge').hidden) {
    $('#merge').hidden = true
    document.querySelector('[data-pr-act="merge-open"]')?.focus()
  }
})

// Claude's notes show on the diff without opening the panel
pollChat()
