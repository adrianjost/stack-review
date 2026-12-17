// Questions about a PR go to the user's own Claude Code: its subscription, not the API.
// It runs restricted to reading and searching a checkout of the PR, so it can't run commands, go online or change anything.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { git } from './git.mjs'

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

/** Runs one question; onUpdate gets { session, text, activity } as they change. */
export function askClaude({ cwd, prompt, session, onUpdate }) {
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages']
  // only reading and searching the checkout: no commands, web, MCP servers or the user's settings and permissions
  args.push('--restricted', '--strict-mcp-config', '--tools', 'Read,Grep,Glob', '--permission-mode', 'dontAsk')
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
          ? { error: 'Claude Code is not installed on this Mac.', fix: 'npm install -g @anthropic-ai/claude-code' }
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
        return resolve({ error: 'Claude Code is not signed in on this Mac (its own sign-in, separate from the Claude app). Sign in once in Terminal, then ask again:', fix: 'claude auth login' })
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
