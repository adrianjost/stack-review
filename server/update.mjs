// Updates come from the GitHub releases of the app's own repo, fetched with the user's `gh`, so a private repo works too.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CACHE, rest, run } from './github.mjs'

export const REPO = 'adrianjost/stack-review'
export const ASSET = 'Stack-Review.zip'
export const VERSION = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).version

// set by the macOS app when it starts the server; without them (CLI use) updates are only reported
const APP_PATH = process.env.STACK_REVIEW_APP
const APP_PID = Number(process.env.STACK_REVIEW_APP_PID)

/** -1, 0 or 1 for dotted version numbers like 1.10.2 */
export function compareVersions(a, b) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return Math.sign(d)
  }
  return 0
}

let latest = null // { version, tag, url, notes, at }
let installing = false

export async function checkForUpdate(force = false) {
  if (force || !latest || Date.now() - latest.at > 6 * 3600_000) {
    const release = await rest(`repos/${REPO}/releases/latest`)
    latest = {
      version: String(release.tag_name).replace(/^v/, ''),
      tag: release.tag_name,
      url: release.html_url,
      notes: release.body ?? '',
      hasAsset: release.assets?.some(a => a.name === ASSET) ?? false,
      at: Date.now(),
    }
  }
  return {
    current: VERSION,
    latest: latest.version,
    available: latest.hasAsset && compareVersions(latest.version, VERSION) > 0,
    url: latest.url,
    notes: latest.notes,
    canInstall: !!APP_PATH && APP_PID > 0,
    installing,
  }
}

/** Downloads the release, checks it, then a detached script swaps the app once it has quit and opens the new one. */
export async function installUpdate() {
  const status = await checkForUpdate(true)
  if (!status.available) return { ok: false, message: `Version ${VERSION} is already the latest.` }
  if (!status.canInstall) return { ok: false, message: 'Updates install from the Stack Review app only.' }
  if (installing) return { ok: false, message: 'Already installing.' }
  installing = true
  try {
    const dir = await mkdtemp(join(CACHE, 'update-'))
    const steps = [
      ['gh', ['release', 'download', latest.tag, '-R', REPO, '-p', ASSET, '-D', dir]],
      ['/usr/bin/ditto', ['-x', '-k', join(dir, ASSET), join(dir, 'app')]],
    ]
    for (const [cmd, args] of steps) {
      const result = await run(cmd, args)
      if (!result.ok) throw new Error(`${cmd.split('/').pop()} failed: ${result.stderr.trim().split('\n')[0]}`)
    }
    const fresh = join(dir, 'app', 'Stack Review.app')
    if (!existsSync(join(fresh, 'Contents', 'Info.plist'))) throw new Error('The download has no Stack Review.app.')
    const version = await run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', join(fresh, 'Contents', 'Info.plist')])
    if (version.stdout.trim() !== latest.version) throw new Error(`The download is version ${version.stdout.trim()}, not ${latest.version}.`)
    const signed = await run('/usr/bin/codesign', ['--verify', '--deep', fresh])
    if (!signed.ok) throw new Error('The download is damaged: its signature does not verify.')
    // waits for the app to quit, keeps the old bundle until the new one is in place, then opens it
    const script = `while kill -0 "$1" 2>/dev/null; do sleep 0.2; done
rm -rf "$2.old"
if mv "$2" "$2.old" && mv "$3" "$2"; then rm -rf "$2.old"; elif [ ! -e "$2" ]; then mv "$2.old" "$2"; fi
rm -rf "$4"
open "$2"`
    spawn('/bin/sh', ['-c', script, 'update', String(APP_PID), APP_PATH, fresh, dir], { detached: true, stdio: 'ignore' }).unref()
    // the app quits on SIGTERM, which also stops this server
    setTimeout(() => {
      try {
        process.kill(APP_PID, 'SIGTERM')
      } catch {} // the app is gone already: the script goes ahead
    }, 300)
    return { ok: true, data: { version: latest.version } }
  } catch (error) {
    installing = false
    return { ok: false, message: String(error.message ?? error) }
  }
}

