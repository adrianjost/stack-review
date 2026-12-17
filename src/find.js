// ⌘F find bar: the app's WKWebView has no native one. Highlights every visible match; Enter / ⌘G step through them.
const bar = document.createElement('div')
bar.id = 'find-bar'
bar.hidden = true
bar.innerHTML = `<input type="search" placeholder="Find on page" aria-label="Find on page" spellcheck="false" autocomplete="off">
  <span class="find-count" aria-live="polite"></span>
  <button class="btn icon invisible" data-find-step="-1" title="Previous match (⇧⌘G)" aria-label="Previous match">↑</button>
  <button class="btn icon invisible" data-find-step="1" title="Next match (⌘G)" aria-label="Next match">↓</button>
  <button class="btn icon invisible" data-find-close title="Close (Esc)" aria-label="Close find">✕</button>`
document.body.append(bar)
const input = bar.querySelector('input')
const count = bar.querySelector('.find-count')
const MAX = 2000
let matches = []
let current = -1

// matches may span several text nodes (syntax highlighting splits code into spans), so search the page's joined text
function findRanges(root, query, skip) {
  const nodes = []
  let text = ''
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.data || skip?.contains(node)) continue
    const lower = node.data.toLowerCase()
    nodes.push([text.length, node])
    text += lower.length === node.data.length ? lower : node.data
  }
  const nodeAt = offset => {
    let lo = 0
    let hi = nodes.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (nodes[mid][0] <= offset) lo = mid
      else hi = mid - 1
    }
    return nodes[lo]
  }
  const found = []
  query = query.toLowerCase()
  // shortcut: stops at MAX matches, enough to step through by hand; raise it if a count of more is ever needed
  for (let i = query ? text.indexOf(query) : -1; i >= 0 && found.length < MAX; i = text.indexOf(query, i + query.length)) {
    const [startAt, start] = nodeAt(i)
    const [endAt, end] = nodeAt(i + query.length - 1)
    const range = new Range()
    range.setStart(start, i - startAt)
    range.setEnd(end, i + query.length - endAt)
    // collapsed files, closed popovers and other hidden text have no boxes
    if (range.getClientRects().length) found.push(range)
  }
  return found
}

function paint() {
  count.textContent = !input.value ? '' : matches.length ? `${current + 1}/${matches.length}${matches.length === MAX ? '+' : ''}` : 'No results'
  if (!window.Highlight) return
  CSS.highlights.set('find', new Highlight(...matches))
  CSS.highlights.set('find-current', new Highlight(...(matches[current] ? [matches[current]] : [])))
}

function reveal() {
  paint()
  const range = matches[current]
  if (!range) return
  const rect = range.getBoundingClientRect()
  const hit = document.elementFromPoint(rect.left + 1, rect.top + rect.height / 2)
  const at = range.startContainer.parentElement
  // scroll only when the match is off screen or under a sticky header (the pinned sidebar never needs it)
  if (!hit || !(at.contains(hit) || hit.contains(at))) at.scrollIntoView({ block: 'center' })
}

function find() {
  matches = findRanges(document.body, input.value, bar)
  // start at the first match on or below the screen, like a browser does
  current = matches.findIndex(range => range.getBoundingClientRect().bottom >= 0)
  if (current < 0) current = matches.length ? 0 : -1
  reveal()
}

// live updates re-render the page, which empties the old ranges: search again so the highlights stay, without moving the view
let refreshTimer
const observer = new MutationObserver(records => {
  if (records.every(record => bar.contains(record.target))) return
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => {
    matches = findRanges(document.body, input.value, bar)
    current = matches.length ? Math.min(Math.max(current, 0), matches.length - 1) : -1
    paint()
  }, 150)
})

function step(by) {
  if (matches.some(range => range.collapsed)) matches = findRanges(document.body, input.value, bar)
  if (!matches.length) return paint()
  current = (((current + by) % matches.length) + matches.length) % matches.length
  reveal()
}

function open() {
  const selection = getSelection()
  const selected = selection.toString().trim()
  if (selected && !selected.includes('\n') && !bar.contains(selection.anchorNode)) input.value = selected
  bar.hidden = false
  observer.observe(document.body, { childList: true, subtree: true, characterData: true })
  input.focus()
  input.select()
  find()
}

function close() {
  bar.hidden = true
  observer.disconnect()
  clearTimeout(refreshTimer)
  CSS.highlights?.delete('find')
  CSS.highlights?.delete('find-current')
}

input.addEventListener('input', find)
// typing here is not a page shortcut
bar.addEventListener('keydown', event => event.stopPropagation())
bar.addEventListener('click', event => {
  const button = event.target.closest('button')
  if (!button) return
  if (button.dataset.findStep) step(Number(button.dataset.findStep))
  else close()
})
document.addEventListener(
  'keydown',
  event => {
    const cmd = event.metaKey && !event.ctrlKey && !event.altKey
    const key = event.key.toLowerCase()
    if (cmd && key === 'f') open()
    else if (cmd && key === 'g' && !bar.hidden) step(event.shiftKey ? -1 : 1)
    else if (event.target === input && event.key === 'Enter' && !event.isComposing) step(event.shiftKey ? -1 : 1)
    else if (event.target === input && event.key === 'Escape') close()
    else return
    event.preventDefault()
    event.stopPropagation()
  },
  true,
)
