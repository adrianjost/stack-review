// Images and videos from PR descriptions and comments, kept on disk. GitHub signs private-user-images links for a few
// minutes only, so a file is stored under its link without the signature: it shows even from a saved page whose links
// expired. Files unused for 7 days are removed by cleanup.mjs.
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, stat, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { CACHE } from './github.mjs'

export const MEDIA_HOST = /^https:\/\/([a-z0-9-]+\.)*(github\.com|githubusercontent\.com)\//i
export const MEDIA_DIR = join(CACHE, 'media')
const MAX_BYTES = 200 * 1024 * 1024
const MEDIA_TYPE = /^(image|video)\/[\w.+-]+$/

// the same file whatever signature its link carries
export const mediaKey = url => {
  const u = new URL(url)
  return `${u.host}${u.pathname}`
}

const loading = new Map()

// the file on disk and its type, downloaded first if it is not there yet
export async function media(url, dir = MEDIA_DIR) {
  if (!MEDIA_HOST.test(url)) throw new Error('not a GitHub media link')
  const name = createHash('sha256').update(mediaKey(url)).digest('hex')
  const file = join(dir, name)
  const saved = await readFile(`${file}.type`, 'utf8').catch(() => '')
  if (saved) {
    const now = new Date()
    // kept while it is still shown
    await utimes(file, now, now).catch(() => {})
    return { file, type: saved, size: (await stat(file)).size }
  }
  if (!loading.has(name)) loading.set(name, download(url, file, dir).finally(() => loading.delete(name)))
  return loading.get(name)
}

async function download(url, file, dir) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim()
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  if (!MEDIA_TYPE.test(type)) throw new Error(`not an image or video: ${type}`)
  if (Number(res.headers.get('content-length')) > MAX_BYTES) throw new Error('too large')
  const body = Buffer.from(await res.arrayBuffer())
  if (body.length > MAX_BYTES) throw new Error('too large')
  await mkdir(dir, { recursive: true })
  // written whole before it is named, so a half download is never served
  await writeFile(`${file}.partial`, body)
  await rename(`${file}.partial`, file)
  await writeFile(`${file}.type`, type)
  return { file, type, size: body.length }
}

// a Range header as [start, end] (inclusive), null without one, 'invalid' when it cannot be served
export function byteRange(header, size) {
  if (!header) return null
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m || (m[1] === '' && m[2] === '')) return 'invalid'
  const [start, end] = m[1] === '' ? [Math.max(0, size - Number(m[2])), size - 1] : [Number(m[1]), m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)]
  return start > end || start >= size ? 'invalid' : [start, end]
}
