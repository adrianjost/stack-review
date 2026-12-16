#!/usr/bin/env node
// Opens the review inbox in the browser, starting the local server first if it isn't running.
//   stack-review                     the inbox
//   stack-review <PR url | o/r#123>  that PR's review page
//   stack-review restart             restart the server (after an update)
//   stack-review stop                stop the server
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.STACK_REVIEW_PORT) || 7783
const base = `http://127.0.0.1:${PORT}`
const arg = process.argv[2] ?? ''

const health = () =>
  fetch(`${base}/health`)
    .then(r => r.json())
    .then(h => (h.app === 'stack-review' ? h : undefined))
    .catch(() => undefined)
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const running = await health()
if (running && (arg === 'restart' || arg === 'stop')) {
  process.kill(running.pid)
  for (let i = 0; i < 50 && (await health()); i++) await sleep(100)
}
if (arg === 'stop') process.exit(0)

if (!(await health())) {
  if (!existsSync(join(root, 'dist', 'app.js'))) execFileSync(process.execPath, [join(root, 'scripts', 'build.mjs')], { cwd: root, stdio: 'inherit' })
  const logDir = join(homedir(), 'Library', 'Logs')
  mkdirSync(logDir, { recursive: true })
  const log = openSync(join(logDir, 'stack-review.log'), 'a')
  spawn(process.execPath, [join(root, 'server', 'server.mjs')], { detached: true, stdio: ['ignore', log, log], env: process.env }).unref()
  for (let i = 0; i < 100 && !(await health()); i++) await sleep(100)
  if (!(await health())) {
    console.error(`The server didn't start; see ~/Library/Logs/stack-review.log`)
    process.exit(1)
  }
}

const token = readFileSync(join(homedir(), 'Library', 'Application Support', 'stack-review', 'token'), 'utf8').trim()
const pr = arg.match(/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/) ?? arg.match(/^([\w.-]+\/[\w.-]+)#(\d+)$/)
if (arg && !pr && arg !== 'restart') {
  console.error('usage: stack-review [<PR url> | owner/repo#123 | restart | stop]')
  process.exit(1)
}
const path = pr ? `/review?repo=${encodeURIComponent(pr[1])}&pr=${pr[2]}&t=${token}` : `/?t=${token}`
spawn('open', [`${base}${path}`], { stdio: 'ignore' })
