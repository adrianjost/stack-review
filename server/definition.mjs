// Jump to definition without a language server: follow the clicked file's imports (and re-exports) to where a name is declared.
// shortcut: JS/TS/Vue imports only (relative paths and package.json "imports" like #frontend/*), no tsconfig paths or members like a.b;
// a name declared in the same file is found in any language. Use a language server if this misses too often.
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
export async function findDefinition(read, has, path, name, aliases, depth = 0) {
  const text = await read(path)
  if (text === undefined || depth > 6) return undefined
  const line = declarationLine(text, name)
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
  return undefined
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
  const found = await findDefinition(read, p => files.has(p), from, name, aliases)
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
