// Images and videos for comments, uploaded the way `gh … --attach` does it: GitHub's user-attachments
// endpoint with the user's own gh sign-in. gh only exposes --attach on commands that post a new comment,
// so the app calls the same endpoint through `gh api` and puts the returned link into the comment itself.
import { randomUUID } from 'node:crypto'
import { createWriteStream, mkdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { CACHE, run } from './github.mjs'

const MB = 1024 * 1024
// what GitHub (and gh) accept in comments; videos up to 100 MB on paid plans, GitHub refuses the rest
const KINDS = {
  png: ['image/png', 10 * MB],
  jpg: ['image/jpeg', 10 * MB],
  jpeg: ['image/jpeg', 10 * MB],
  gif: ['image/gif', 10 * MB],
  svg: ['image/svg+xml', 10 * MB],
  mp4: ['video/mp4', 100 * MB],
  mov: ['video/quicktime', 100 * MB],
  webm: ['video/webm', 100 * MB],
}
export const ACCEPT = Object.keys(KINDS).map(ext => `.${ext}`).join(',')

/** The content type and size limit for a file name, or an error to show. */
export function kindOf(name, size) {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()
  const kind = KINDS[ext]
  if (!kind) return { error: `${name}: only images (PNG, JPEG, GIF, SVG) and videos (MP4, MOV, WebM) can be attached` }
  if (size > kind[1]) return { error: `${name} is larger than ${kind[1] / MB} MB` }
  return { type: kind[0], limit: kind[1], video: kind[0].startsWith('video/') }
}

/** Markdown for an uploaded file: an image, or a bare link on its own line, which GitHub turns into a player. */
export const markdownFor = (name, url, video) => (video ? url : `![${name.replace(/[[\]\\]/g, '')}](${url})`)

const repoIds = new Map()

/** Streams the request body to GitHub and answers with the markdown to put into the comment. */
export async function upload(req, repo, rawName) {
  const name = String(rawName ?? '').split('/').pop().replace(/[\u0000-\u001f]/g, '').slice(-120) || 'file'
  const kind = kindOf(name, Number(req.headers['content-length'] ?? 0))
  if (kind.error) return kind
  const dir = join(CACHE, 'uploads')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, randomUUID())
  try {
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > kind.limit) req.destroy(new Error(`${name} is larger than ${kind.limit / MB} MB`))
    })
    await pipeline(req, createWriteStream(file))
    if (!repoIds.has(repo)) {
      const id = await run('gh', ['api', `repos/${repo}`, '--jq', '.id'])
      if (!id.ok) return { error: `Could not look up ${repo}: ${id.stderr.trim().split('\n')[0]}` }
      repoIds.set(repo, id.stdout.trim())
    }
    const url = new URL('https://uploads.github.com/user-attachments/assets')
    url.search = new URLSearchParams({ name, content_type: kind.type, repository_id: repoIds.get(repo) })
    const result = await run('gh', ['api', '--method', 'POST', url.href, '--input', file, '-H', 'Content-Type: application/octet-stream', '-H', 'Accept: application/vnd.github+json'])
    let asset
    try {
      asset = JSON.parse(result.stdout)
    } catch {}
    if (!result.ok || !asset?.url) {
      const why = result.stderr.trim().split('\n')[0] || 'GitHub returned no link'
      // the endpoint answers 404 when the account cannot push to the repository
      return { error: `Could not upload ${name}: ${/404/.test(why) ? 'attaching files needs write access to the repository' : why}` }
    }
    return { markdown: markdownFor(name, asset.url, kind.video) }
  } catch (error) {
    return { error: String(error.message ?? error) }
  } finally {
    await rm(file, { force: true })
  }
}
