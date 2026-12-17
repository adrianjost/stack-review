// Questions about a PR go to the user's own Claude Code: its subscription, not the API.
// It runs restricted to reading and searching a checkout of the PR, so it can't run commands, go online or change anything.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { git } from './git.mjs'
import { run } from './github.mjs'

// one checkout per repository, at the head of the PR being asked about; questions in one repository take turns
const lanes = new Map()
export function inLane(repo, task) {
  const next = (lanes.get(repo) ?? Promise.resolve()).then(task)
  lanes.set(
    repo,
    next.catch(() => {}),
  )
  return next
}

export async function checkout(dir, head) {
  const tree = join(dir, 'review-tree')
  const done = existsSync(join(tree, '.git'))
    ? await git(tree, ['checkout', '--quiet', '--detach', '--force', head])
    : (await git(dir, ['worktree', 'prune']), await git(dir, ['worktree', 'add', '--quiet', '--detach', '--force', tree, head]))
  if (done.code !== 0) throw new Error(`Couldn't check out the PR's files: ${done.stderr.trim().split('\n').at(-1)}`)
  return tree
}

// shortcut: the diff is cut at 300 KB, generated files listed by name only; hand it over as a file if bigger PRs need all of it
export function diffForPrompt(diff, isGenerated) {
  const parts = diff.split(/^(?=diff --git )/m)
  const kept = parts.filter(p => !isGenerated(p.match(/^diff --git a\/.* b\/(.*)$/m)?.[1] ?? ''))
  const skipped = parts.length - kept.length
  let text = kept.join('')
  if (text.length > 300_000) text = `${text.slice(0, 300_000)}\n… (the diff is cut here; read the files for the rest)`
  return skipped ? `${text}\n(${skipped} generated files such as lockfiles are left out)` : text
}

const REVIEW_STATES = { APPROVED: 'approved', CHANGES_REQUESTED: 'requested changes', COMMENTED: 'commented', DISMISSED: 'had a review dismissed' }
const quote = body => (body ?? '').trim().slice(0, 4000).replace(/\n/g, '\n    ')

/** The PR's conversation and line comments that Claude hasn't seen yet (ids in `seen`), as text, and the ids of all it sends. */
// shortcut: edited comments aren't sent again, and the text stops at 60 KB; send edits and page older comments if reviews get that long
export function commentsForPrompt(pr, seen) {
  const ids = []
  const out = []
  const take = (c, line) => {
    if (seen.has(c.id)) return
    ids.push(c.id)
    out.push(line)
  }
  for (const c of pr.timeline ?? []) {
    const what = c.kind === 'review' ? ` ${REVIEW_STATES[c.state] ?? 'reviewed'}` : ''
    take(c, `- @${c.author}${what}, ${c.createdAt}${c.body?.trim() ? `: ${quote(c.body)}` : ''}`)
  }
  for (const t of pr.threads ?? []) {
    const where = t.file ? `\`${t.path}\`` : `\`${t.path}\` ${t.start ? `lines ${t.start}–${t.line}` : `line ${t.line ?? t.originalLine}`}${t.side === 'old' ? ' (old version)' : ''}`
    const state = [t.resolved && 'resolved', t.outdated && 'outdated'].filter(Boolean).join(', ')
    for (const c of t.comments) take(c, `- On ${where}${state ? ` (${state})` : ''}, @${c.author}, ${c.createdAt}: ${quote(c.body)}`)
  }
  if (!out.length) return { text: '', ids }
  const before = [...(pr.timeline ?? []), ...(pr.threads ?? []).flatMap(t => t.comments)].some(c => seen.has(c.id))
  const text = `${before ? 'New comments on the PR since your last answer' : 'The comments on the PR so far, oldest first'}:\n${out.join('\n')}`.slice(0, 60_000)
  return { text: `${text}\n\n`, ids }
}

const where = (cwd, path) => (path ? relative(cwd, path) || path : '')
function activityOf(tool, cwd) {
  const input = tool.input ?? {}
  if (tool.name === 'Read') return `Reading ${where(cwd, input.file_path)}`
  if (tool.name === 'Grep') return `Searching for “${input.pattern ?? ''}”`
  if (tool.name === 'Glob') return `Looking for ${input.pattern ?? 'files'}`
  return `Using ${tool.name}`
}

const SIGNED_OUT = /authenticat|log ?in|oauth|credential/i

// only the user's own sign-in (keychain, or a `claude setup-token` token): an API key in the environment would bill the API, and the variables of a Claude Code
// session the app was started from (CLAUDECODE, CLAUDE_CODE_*) change how the CLI signs in
const env = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => key === 'CLAUDE_CODE_OAUTH_TOKEN' || !/^(ANTHROPIC_|CLAUDE_CODE_|CLAUDECODE$|CLAUDE_AGENT_SDK)/.test(key)))

// Claude's notes on lines stay in the app: nothing here or in the app posts them
const NOTES_PROMPT = `You can leave notes on lines of the pull request for the reviewer, like review comments. They stay in the reviewer's review app and are never posted to GitHub.
Write each note as its own block in your answer, with the file's path from the repository root and line numbers of the file as it is at the head commit:
~~~note path/to/file.ext:12-14
What to say about these lines, in Markdown.
~~~
Use one number for a single line. Prefer lines the diff changes. Leave notes when the reviewer asks for a review or for comments on lines, or when something on specific lines needs attention; say in your answer what they are about.`

const NOTE = /^~~~note[ \t]+(.+?):(\d+)(?:[-–](\d+))?[ \t]*\n([\s\S]*?)\n~~~[ \t]*$/gm

/** Takes Claude's note blocks out of an answer; an unfinished block at the end of a streamed answer is cut off. */
export function parseNotes(text) {
  const notes = []
  let rest = text.replace(NOTE, (_, path, from, to, body) => {
    const [start, line] = [Number(from), Number(to ?? from)].sort((a, b) => a - b)
    if (body.trim()) notes.push({ path: path.replace(/^\.?\//, ''), start, line, body: body.trim() })
    return ''
  })
  const open = rest.search(/^~~~note\b/m)
  if (open >= 0) rest = rest.slice(0, open)
  // the start of a marker, not yet streamed in full
  rest = rest.replace(/(?:^|\n)~{1,3}(?:n(?:o(?:t)?)?)?$/, '')
  return { text: rest.replace(/\n{3,}/g, '\n\n').trim(), notes }
}

/** Runs one question; onUpdate gets { session, text, activity } as they change. */
export function askClaude({ cwd, prompt, session, onUpdate }) {
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages']
  // only reading and searching the checkout: no commands, web, MCP servers or the user's settings and permissions
  args.push('--restricted', '--strict-mcp-config', '--tools', 'Read,Grep,Glob', '--permission-mode', 'dontAsk', '--append-system-prompt', NOTES_PROMPT)
  if (session) args.push('--resume', session)
  const child = spawn('claude', args, { cwd, env: env(), stdio: ['pipe', 'pipe', 'pipe'] })
  let stopped = false
  const done = new Promise(resolve => {
    let text = ''
    let result
    let buffer = ''
    let stderr = ''
    child.on('error', error =>
      resolve(
        error.code === 'ENOENT'
          ? { error: 'Claude Code is not installed on this Mac.', setup: 'missing' }
          : { error: String(error.message ?? error) },
      ),
    )
    child.stderr.on('data', chunk => (stderr = (stderr + chunk).slice(-2000)))
    child.stdout.on('data', chunk => {
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        let e
        try {
          e = JSON.parse(line)
        } catch {
          continue
        }
        if (e.type === 'system' && e.subtype === 'init') onUpdate({ session: e.session_id })
        // a new message starts a new step: the answer shown is the latest one
        if (e.type === 'stream_event' && e.event?.type === 'message_start') text = ''
        if (e.type === 'stream_event' && e.event?.delta?.type === 'text_delta') onUpdate({ text: (text += e.event.delta.text), activity: '' })
        if (e.type === 'assistant') for (const c of e.message?.content ?? []) if (c.type === 'tool_use') onUpdate({ activity: activityOf(c, cwd) })
        if (e.type === 'result') result = e
      }
    })
    child.on('close', code => {
      if (stopped) return resolve({ text, error: 'Stopped.' })
      if (!result) return resolve({ text, error: stderr.trim().split('\n').at(-1) || `Claude Code ended without an answer (exit ${code}).` })
      if (!result.is_error) return resolve({ text: result.result ?? text })
      if (SIGNED_OUT.test(result.result ?? ''))
        return resolve({ error: 'Claude Code is not signed in on this Mac.', setup: 'signed-out' })
      resolve({ text, error: result.result || 'Claude Code stopped with an error.' })
    })
  })
  // a missing binary also fails the write: that error is reported above
  child.stdin.on('error', () => {})
  child.stdin.end(prompt)
  return {
    done,
    stop: () => {
      stopped = true
      child.kill('SIGTERM')
    },
  }
}

/* setting Claude Code up: the panel installs it and runs its own sign-in, so nobody needs Terminal */

/** Whether Claude Code can answer: 'missing', 'signed-out' or 'ready'. */
export async function claudeState() {
  const result = await run('claude', ['auth', 'status', '--json'], { env: env(), okCodes: [0, 1] })
  if (result.missing) return 'missing'
  try {
    return JSON.parse(result.stdout).loggedIn ? 'ready' : 'signed-out'
  } catch {
    return 'signed-out'
  }
}

// the lines that explain a failure, without the sign-in links and prompts around them
const reason = text =>
  text
    .split('\n')
    .map(line => line.replace(/^.*paste code here if prompted >/i, '').trim())
    .filter(line => line && !line.includes('https://') && !/^opening browser/i.test(line))
    .slice(-2)
    .join(' ')

// shortcut: installs with npm, which comes with the node this app runs on; switch to Anthropic's installer if npm's global folder needs sudo for people
export async function installClaude() {
  const result = await run('npm', ['install', '-g', '@anthropic-ai/claude-code'])
  return result.ok ? {} : { error: reason(result.stderr) || 'npm could not install Claude Code.' }
}

/** Claude Code's own sign-in with the Claude subscription: it opens the browser and waits for its redirect, or for the code the page shows. */
export function signIn(onUrl) {
  const child = spawn('claude', ['auth', 'login', '--claudeai'], { env: env(), stdio: ['pipe', 'pipe', 'pipe'] })
  let out = ''
  let url = ''
  let stopped = false
  const done = new Promise(resolve => {
    child.on('error', error => resolve({ error: String(error.message ?? error) }))
    const read = chunk => {
      out = (out + chunk).slice(-8000)
      const found = out.match(/https:\/\/\S+(?=\s)/)?.[0]
      if (found && found !== url) onUrl((url = found))
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
    child.on('close', code => resolve(stopped || code === 0 ? {} : { error: reason(out) || `The sign-in ended (exit ${code}).` }))
  })
  child.stdin.on('error', () => {})
  return {
    done,
    code: text => child.stdin.write(`${text}\n`),
    stop: () => {
      stopped = true
      child.kill('SIGTERM')
    },
  }
}
