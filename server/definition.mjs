// Jump to definition without a language server: follow the clicked file's imports (and re-exports) to where a name is declared.
// shortcut: JS/TS/Vue imports only (relative paths and package.json "imports" like #frontend/*), no tsconfig paths or members like a.b;
// a name declared in the same file is found in any language, the one in scope where it was clicked for brace languages. Use a language server if this misses too often.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, posix } from 'node:path'
import { git } from './git.mjs'
import { run } from './github.mjs'

export const NAME = /^[A-Za-z_$][\w$]*$/
const EXTS = ['', '.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '/index.ts', '/index.tsx', '/index.js', '/index.mjs']

/** The 1-based line `name` is declared on in `text`, or 0. */
export function declarationLine(text, name) {
  const declared = new RegExp(
    `^[\\t ]*(?:export\\s+)?(?:default\\s+)?(?:declare\\s+)?(?:abstract\\s+)?(?:async\\s+)?(?:(?:function\\*?|class|const|let|var|interface|enum|namespace|def|func|fn|struct|trait)\\s+${name}\\b|type\\s+${name}\\s*[<=])`,
    'm',
  )
  const m = declared.exec(text)
  return m ? text.slice(0, m.index).split('\n').length : 0
}

/** Where `name` used at `at` ({ line, col }, 1-based line) is declared, by brace scope: the innermost declaration or parameter whose scope holds it. Its 1-based line, or 0. */
// shortcut: brace languages (JS/TS/Vue and alike) by pattern, no parser: misses nested destructuring and unusual parameter lists; a language server would be exact
export function scopedLine(text, name, at) {
  // comments and one-line strings become spaces, so their braces and words don't count and positions stay
  const code = text.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, m => m.replace(/[^\n]/g, ' '))
  const lines = code.split('\n')
  if (!lines[at.line - 1]) return 0
  const here = lines.slice(0, at.line - 1).reduce((n, l) => n + l.length + 1, 0) + (at.col ?? 0)
  const pairs = []
  const open = []
  for (let i = 0; i < code.length; i++) {
    const c = code[i]
    if ('{(['.includes(c)) open.push(pairs.push({ ch: c, open: i, close: code.length, parent: open.at(-1) }) - 1)
    else if ('})]'.includes(c) && open.length) pairs[open.pop()].close = i
  }
  const inside = p => pairs.reduce((best, b, i) => (b.open < p && p < b.close && (best < 0 || b.open > pairs[best].open) ? i : best), -1)
  const end = i => (i < 0 ? code.length : pairs[i].close)
  const blockAfter = (from, holder) => {
    const i = pairs.findIndex(b => b.ch === '{' && b.open >= from && (b.parent ?? -1) === holder)
    return i >= 0 && /^\s*(=>)?\s*$/.test(code.slice(from, pairs[i].open).replace(/^\s*:[^{;=]*?(?==>|\s*$)/, '')) ? i : -1
  }
  // a parameter list: (…) followed by an optional return type and => or {, and not after if/while/…
  const params = i => {
    const b = pairs[i]
    if (b.ch !== '(' || /\b(?:if|while|for|switch|return|typeof|await)\s*$/.test(code.slice(0, b.open))) return false
    return /^\s*(?::[^;{}=]*?)?\s*(?:=>|\{)/.test(code.slice(b.close + 1)) || /\bdef\s+[\w$]+\s*$/.test(code.slice(0, b.open))
  }
  // a parameter's scope: its list and the body after it; an expression body ends with what holds the function
  const fnScope = (start, holder, from) => {
    const body = blockAfter(from, holder)
    return [start, body >= 0 ? pairs[body].close : end(holder)]
  }
  const outer = i => (i < 0 ? -1 : (pairs[i].parent ?? -1))
  const found = []
  const word = new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}(?![\\w$])`, 'g')
  for (const m of code.matchAll(word)) {
    const p = m.index
    const before = code.slice(Math.max(0, p - 60), p)
    const after = code.slice(p + name.length)
    let c = inside(p)
    let scope
    if (/\b(?:const|let|var|function\*?|class|interface|enum|namespace|def|func|fn|struct|trait)\s+$/.test(before) || (/\btype\s+$/.test(before) && /^\s*[<=]/.test(after))) {
      scope = c >= 0 && pairs[c].ch === '(' ? fnScope(pairs[c].open, outer(c), pairs[c].close + 1) : [c < 0 ? 0 : pairs[c].open, end(c)]
    } else if (/^\s*=>/.test(after) && /(?:^|[^\w$.)\]])\s*(?:async\s+)?$/.test(before)) {
      scope = fnScope(p, c, p + name.length)
    } else {
      // destructured: const { name } = …, or ({ name }) => …
      while (c >= 0 && '{['.includes(pairs[c].ch) && /^\s*[,}\]=]/.test(after) && /[{[,]\s*(?:\.\.\.)?$/.test(before)) {
        const parent = pairs[c].parent ?? -1
        if (/\b(?:const|let|var)\s*$/.test(code.slice(0, pairs[c].open))) {
          scope = [pairs[c].open, end(parent)]
          break
        }
        if (parent < 0 || pairs[parent].ch !== '(') break
        c = parent
      }
      if (!scope && c >= 0 && params(c) && /[(,{[]\s*(?:\.\.\.)?$/.test(before) && /^\s*(?:[?:,)}\]]|=(?![=>]))/.test(after)) scope = fnScope(pairs[c].open, outer(c), pairs[c].close + 1)
    }
    if (scope && scope[0] <= here && here <= scope[1]) found.push({ p, size: scope[1] - scope[0] })
  }
  // innermost scope first; of equals, the nearest declared before the use
  found.sort((a, b) => a.size - b.size || (b.p <= here) - (a.p <= here) || (b.p <= here ? b.p - a.p : a.p - b.p))
  return found.length ? code.slice(0, found[0].p).split('\n').length : 0
}

/** Each import and re-export of `text`: its module, and the names it binds as [imported, local]. */
export function importsOf(text) {
  const found = []
  for (const m of text.matchAll(/\b(import|export)\s+(?:type\s+)?([\w$\s{},*]*?)\s*from\s*["']([^"']+)["']/g)) {
    const [, kind, clause, spec] = m
    const names = []
    const braces = clause.match(/\{([^}]*)\}/)?.[1]
    for (const part of braces?.split(',') ?? []) {
      const [imported, local = imported] = part.replace(/^\s*type\s+/, '').trim().split(/\s+as\s+/)
      if (imported) names.push([imported, local])
    }
    const rest = clause.replace(/\{[^}]*\}/, '')
    const star = rest.match(/\*(?:\s+as\s+([\w$]+))?/)
    if (star) names.push(['*', star[1] ?? '*'])
    const fallback = kind === 'import' && rest.match(/^\s*([\w$]+)/)?.[1]
    if (fallback) names.push(['default', fallback])
    found.push({ spec, names, line: text.slice(0, m.index).split('\n').length })
  }
  return found
}

/** The repository file an import of `spec` from `from` loads, or undefined for packages and missing files. */
export function resolveImport(spec, from, has, aliases = {}) {
  let base
  if (spec.startsWith('.')) base = posix.join(posix.dirname(from), spec)
  else {
    const key = Object.keys(aliases)
      .filter(k => (k.includes('*') ? spec.startsWith(k.split('*')[0]) && spec.endsWith(k.split('*')[1]) : k === spec))
      .sort((a, b) => b.length - a.length)[0]
    const target = typeof aliases[key] === 'string' ? aliases[key] : undefined
    if (!target) return undefined
    const [pre, post] = key.split('*')
    base = posix.normalize(target.replace('*', spec.slice(pre.length, spec.length - (post?.length ?? 0))))
  }
  const stems = [base, base.replace(/\.(m?js|jsx|ts)$/, '')]
  for (const stem of stems) for (const ext of EXTS) if (has(stem + ext)) return stem + ext
  return undefined
}

/** Where `name`, as seen in file `path`, is declared: { path, line } (line 1 for a whole module), or undefined. */
// `at` ({ line, col }) is where the name was clicked in `path`: a declaration in scope there wins, then imports, then any declaration in the file.
export async function findDefinition(read, has, path, name, aliases, depth = 0, at) {
  const text = await read(path)
  if (text === undefined || depth > 6) return undefined
  const line = at ? scopedLine(text, name, at) : declarationLine(text, name)
  if (line) return { path, line }
  const imports = importsOf(text)
  for (const { spec, names, line } of imports)
    for (const [imported, local] of names) {
      if (local !== name && !(local === '*' && imported === '*' && depth)) continue
      const target = resolveImport(spec, path, has, aliases)
      if (!target) {
        if (local === name) return { path, line, external: spec }
        continue
      }
      if (imported === '*' && local === name) return { path: target, line: 1 }
      if (imported === 'default') {
        const t = await read(target)
        const at = t?.split('\n').findIndex(l => /^\s*export\s+default\b/.test(l)) ?? -1
        return { path: target, line: at + 1 || 1 }
      }
      const found = await findDefinition(read, has, target, imported === '*' ? name : imported, aliases, depth + 1)
      if (found) return found
    }
  const anywhere = at && declarationLine(text, name)
  return anywhere ? { path, line: anywhere } : undefined
}

const trees = new Map()

/** The lookup behind ⌘-click in the diff: `name` as used in `path` of the PR on `branch`, at that PR's head. */
export async function definitionFor(ctx, repo, query) {
  const row = ctx.rows.find(r => r.branch === query.get('branch'))
  const from = query.get('path') ?? ''
  const name = query.get('name') ?? ''
  if (!row || !from || from.startsWith('/') || from.split('/').includes('..') || !NAME.test(name)) return { error: 'Nothing to look up there.' }
  const sha = (await git(ctx.dir, ['rev-parse', '--verify', `${row.ref}^{commit}`])).stdout.trim()
  if (!sha) return { error: "This PR's commits aren't here yet." }
  if (!trees.has(sha)) {
    const listed = await git(ctx.dir, ['ls-tree', '-r', '--name-only', sha])
    if (trees.size > 20) trees.delete(trees.keys().next().value)
    trees.set(sha, new Set(listed.stdout.split('\n')))
  }
  const files = trees.get(sha)
  const texts = new Map()
  const read = async p => {
    if (!files.has(p)) return undefined
    if (!texts.has(p)) texts.set(p, git(ctx.dir, ['show', `${sha}:${p}`]).then(r => (r.code === 0 ? r.stdout : undefined)))
    return texts.get(p)
  }
  let aliases = {}
  try {
    aliases = JSON.parse((await read('package.json')) ?? '{}').imports ?? {}
  } catch {}
  const line = Number(query.get('line'))
  const at = line > 0 ? { line, col: Number(query.get('col')) || 0 } : undefined
  const found = await findDefinition(read, p => files.has(p), from, name, aliases, 0, at)
  if (!found) return { error: `No declaration of ${name} found in this file or its imports.` }
  return { ...found, name, sha, text: await read(found.path), local: !!checkoutOf(repo) }
}

// shortcut: looks two levels deep in the usual code folders only; add a setting when someone keeps code elsewhere
const ROOTS = ['Documents/code', 'Documents/GitHub', 'code', 'dev', 'Developer', 'Projects', 'projects', 'src', 'repos', 'git', 'GitHub', 'work', 'workspace']
const checkouts = new Map()

/** The user's own clone of `repo` (its folder), found by its GitHub remote, or undefined. */
export function checkoutOf(repo, home = homedir()) {
  if (checkouts.has(repo)) return checkouts.get(repo)
  const remote = new RegExp(`github\\.com[:/]${repo.replace(/[.]/g, '\\.')}(?:\\.git)?\\s*$`, 'im')
  const isIt = dir => {
    try {
      return remote.test(readFileSync(join(dir, '.git', 'config'), 'utf8'))
    } catch {
      return false
    }
  }
  const subdirs = dir => {
    try {
      return readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => join(dir, e.name))
    } catch {
      return []
    }
  }
  let found
  for (const root of ROOTS.map(r => join(home, r)).filter(existsSync)) {
    found = subdirs(root).find(isIt) ?? subdirs(root).flatMap(subdirs).find(isIt)
    if (found) break
  }
  checkouts.set(repo, found)
  return found
}

/** Opens `path` in VS Code from the user's own clone, at the line `name` is declared on there (it may be on another branch). */
export async function openInEditor(repo, path, line, name) {
  const dir = checkoutOf(repo)
  if (!dir) return { ok: false, message: `No local clone of ${repo} found in your code folders.` }
  const file = join(dir, path)
  if (!file.startsWith(dir + '/') || !existsSync(file)) return { ok: false, message: `${path} isn't in your clone at ${dir}; it may be on another branch.` }
  const there = NAME.test(name ?? '') ? declarationLine(readFileSync(file, 'utf8'), name) : 0
  // shortcut: VS Code only; other editors take the same file URL under their own scheme (cursor://, windsurf://), make it a setting when asked
  const opened = await run('open', [`vscode://file${encodeURI(file)}:${there || line}:1`])
  return opened.ok ? { ok: true } : { ok: false, message: "Couldn't open VS Code." }
}
