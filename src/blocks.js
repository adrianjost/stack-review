const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/** What a stack sorts by: its total (sizes), else its most extreme value in the sort's direction, e.g. its oldest review request when sorting by the longest wait. */
export function blockValue(block, value, dir, total = false) {
  const values = block.map(value).filter(v => v != null)
  if (!values.length) return null
  if (total) return values.reduce((a, b) => a + b)
  values.sort(compare)
  return dir > 0 ? values[0] : values.at(-1)
}

/**
 * A section's PRs as blocks: a stack's PRs together bottom-up (a tree branch by branch), a PR outside a stack alone.
 * Blocks sort by blockValue; without a value each stays where its first PR was.
 */
export function stackBlocks(items, value, dir, total = false) {
  const groups = new Map()
  for (const item of items) {
    const key = item.stack?.root ? `${item.repo}#${item.stack.root}` : `${item.repo}#${item.number}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  const blocks = [...groups.values()].map(block => block.sort((a, b) => (a.stack?.order ?? a.stack?.layer ?? 0) - (b.stack?.order ?? b.stack?.layer ?? 0)))
  if (!value) return blocks
  // blocks without a value (no pending review request) go last whichever way
  return blocks
    .map((block, i) => [block, blockValue(block, value, dir, total), i])
    .sort(([, a, i], [, b, j]) => (a == null) - (b == null) || compare(a, b) * dir || i - j)
    .map(([block]) => block)
}
