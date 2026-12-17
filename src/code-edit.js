// writing code in comment boxes: fenced blocks (```suggestion, ```js) are code, the rest is prose

const FENCE = /^```(\S*)/

/** The comment's lines in runs: prose (info null) and the code of each fenced block (info: what follows ```), fences counted as prose. */
export function codeRuns(text) {
  const runs = []
  let code = null
  const add = (info, line) => {
    const last = runs.at(-1)
    if (last && last.info === info) last.lines.push(line)
    else runs.push({ info, lines: [line] })
  }
  for (const line of text.split('\n')) {
    const fence = line.match(FENCE)
    if (code !== null && fence && !fence[1]) {
      code = null
      add(null, line)
    } else if (code === null && fence) {
      code = fence[1]
      add(null, line)
    } else add(code, line)
  }
  return runs
}

/** Whether the line the caret is on lies inside a fenced block. */
export const inCode = (text, caret) =>
  text
    .slice(0, text.lastIndexOf('\n', caret - 1) + 1)
    .split('\n')
    .filter(line => FENCE.test(line)).length %
    2 ===
  1

/** The file's indent: a tab if any line starts with one, else 2 or 4 spaces; 2 spaces when nothing is indented. */
export function indentUnit(texts) {
  if (texts.some(t => t.startsWith('\t'))) return '\t'
  const widths = texts.map(t => t.match(/^ +/)?.[0].length ?? 0).filter(Boolean)
  return !widths.length || widths.some(w => w % 4 === 2) ? '  ' : '    '
}

/** Indents (or outdents) every line the selection touches; returns the lines' range and their new text. */
export function shiftLines(value, from, to, unit, outdent) {
  const start = value.lastIndexOf('\n', from - 1) + 1
  // a selection ending at a line's start leaves that line alone
  const last = to > from && value[to - 1] === '\n' ? to - 1 : to
  const end = value.indexOf('\n', last) < 0 ? value.length : value.indexOf('\n', last)
  const strip = new RegExp(`^(\\t| {1,${unit === '\t' ? 4 : unit.length}})`)
  const text = value
    .slice(start, end)
    .split('\n')
    .map(line => (outdent ? line.replace(strip, '') : unit + line))
    .join('\n')
  return { start, end, text }
}
