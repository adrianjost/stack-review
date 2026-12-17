// Stacks come from base branches alone: PR B sits on PR A when B's base branch is A's head branch.
// That covers Graphite, GitHub stacks and hand-made stacks without asking any of those tools.
// `prs` are one repo's PRs: { number, headRefName, baseRefName, isCrossRepository }.

// only branches of the repo itself can be a base, so fork PRs never parent another PR
const parents = prs => new Map(prs.filter(pr => !pr.isCrossRepository).map(pr => [pr.headRefName, pr]))
const childrenOf = (prs, pr) => (pr.isCrossRepository ? [] : prs.filter(c => c.baseRefName === pr.headRefName && c !== pr))

function rootOf(prs, pr) {
  const byHead = parents(prs)
  const seen = new Set([pr.number])
  let root = pr
  for (let up = byHead.get(root.baseRefName); up && !seen.has(up.number); up = byHead.get(root.baseRefName)) {
    seen.add(up.number)
    root = up
  }
  return root
}

function members(prs, root) {
  const out = []
  const walk = pr => {
    if (out.includes(pr)) return
    out.push(pr)
    childrenOf(prs, pr).forEach(walk)
  }
  walk(root)
  return out
}

/** Where a PR sits in its stack: layer counted from trunk, and how many PRs the stack has. */
export function stackPosition(prs, number) {
  const pr = prs.find(p => p.number === number)
  if (!pr) return undefined
  const root = rootOf(prs, pr)
  const size = members(prs, root).length
  if (size < 2) return undefined
  const byHead = parents(prs)
  let layer = 1
  for (let at = pr, seen = new Set(); at !== root && !seen.has(at.number); at = byHead.get(at.baseRefName)) {
    seen.add(at.number)
    layer++
  }
  // root: the stack's lowest PR, which the inbox groups by; order: bottom-up as the review sidebar draws it, each branch of a tree in one run
  const rows = layoutStack(prs, number).rows.filter(r => r.pr)
  return { layer, size, root: root.number, order: rows.length - 1 - rows.findIndex(r => r.pr === pr) }
}

/**
 * The whole stack around a PR as rows top to bottom, trunk last, each with the lane to draw.
 * The longest chain continues its parent's lane; side branches move one column right.
 */
export function layoutStack(prs, number) {
  const target = prs.find(p => p.number === number)
  if (!target) return undefined
  const root = rootOf(prs, target)
  const depths = new Map()
  const depthOf = (pr, seen = new Set()) => {
    if (seen.has(pr.number)) return 0
    if (!depths.has(pr.number)) depths.set(pr.number, 1 + Math.max(0, ...childrenOf(prs, pr).map(c => depthOf(c, new Set(seen).add(pr.number)))))
    return depths.get(pr.number)
  }
  const rows = []
  const placed = new Set()
  let columns = 1
  const layout = (pr, col, open, parent) => {
    placed.add(pr.number)
    const children = childrenOf(prs, pr)
      .filter(c => !placed.has(c.number))
      .sort((a, b) => depthOf(b) - depthOf(a))
    children.forEach((child, i) => layout(child, col + i, [...open, ...children.slice(0, i).map((_, k) => col + k)], pr.headRefName))
    const corners = children.slice(1).map((_, i) => col + i + 1)
    columns = Math.max(columns, col + 1, ...corners.map(c => c + 1))
    rows.push({ pr, parent, lane: { col, up: children.length > 0, down: true, pipes: open, corners } })
  }
  layout(root, 0, [], root.baseRefName)
  rows.push({ trunk: root.baseRefName, lane: { col: 0, up: true, down: false, pipes: [], corners: [] } })
  return { rows, columns, trunk: root.baseRefName }
}

const DOT = { draft: '#8b949e', open: '#2da44e', merged: '#8250df', closed: '#cf222e' }
const LINE = '#8b949e'
const COL = 14
// rows have two lines: the title, then number, marks and size; the dot sits on the title line
const ROW = 44
const DOT_Y = 14
const R = 4.5
const GAP = 2
const HALO_R = 6.25
const HALO_STROKE = 1.25
const CURVE = 5
const STROKE = 1.5

export const prColor = pr => (pr.state === 'MERGED' ? DOT.merged : pr.state === 'CLOSED' ? DOT.closed : pr.isDraft ? DOT.draft : DOT.open)

/** The graph cell of one row, the same drawing as the graphite-stack band. `ring` marks the PR that was opened. */
export function laneSvg(lane, columns, color, ring = false) {
  const x = c => COL / 2 + c * COL
  const cy = DOT_Y
  const clear = ring ? HALO_R + HALO_STROKE / 2 + 1.5 : R + GAP
  const solid = `stroke="${LINE}" stroke-width="${STROKE}" fill="none" stroke-linecap="round"`
  const vertical = (vx, y1, y2) => `<line x1="${vx}" y1="${y1}" x2="${vx}" y2="${y2}" ${solid}/>`
  const parts = lane.pipes.map(c => vertical(x(c), 0, ROW))
  if (lane.up) parts.push(vertical(x(lane.col), 0, cy - clear))
  if (lane.down) parts.push(vertical(x(lane.col), cy + clear, ROW))
  const ends = [x(lane.col) + clear, ...lane.corners.map(c => x(c) - CURVE)]
  lane.corners.forEach((c, i) => {
    if (ends[i + 1] > ends[i]) parts.push(`<line x1="${ends[i]}" y1="${cy}" x2="${ends[i + 1]}" y2="${cy}" ${solid}/>`)
    parts.push(`<path d="M${x(c)} 0 V${cy - CURVE} Q${x(c)} ${cy} ${x(c) - CURVE} ${cy}" ${solid}/>`)
  })
  parts.push(
    color
      ? `<circle cx="${x(lane.col)}" cy="${cy}" r="${R}" fill="${color}"/>`
      : `<circle cx="${x(lane.col)}" cy="${cy}" r="${R - STROKE / 2}" fill="none" stroke="${LINE}" stroke-width="${STROKE}"/>`,
  )
  if (ring) parts.push(`<circle cx="${x(lane.col)}" cy="${cy}" r="${HALO_R}" fill="none" stroke="${color ?? LINE}" stroke-width="${HALO_STROKE}"/>`)
  const width = columns * COL
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${ROW}" viewBox="0 0 ${width} ${ROW}">${parts.join('')}</svg>`
}
