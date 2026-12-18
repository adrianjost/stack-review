// What no page used for 7 days leaves the disk: its saved state, its PR refs (and the commits only they held), a clone no PR uses anymore
// and the images and videos no page showed (media.mjs touches a file each time it is shown).
import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { git } from './git.mjs'
import { CACHE } from './github.mjs'

export const UNUSED = 7 * 24 * 3600_000

const age = async (file, now) => now - ((await stat(file).catch(() => null))?.mtimeMs ?? 0)

export async function cleanUp(cache = CACHE, now = Date.now()) {
  const removed = { states: 0, refs: 0, repos: [], media: 0 }
  const media = join(cache, 'media')
  for (const name of await readdir(media).catch(() => [])) {
    if (name.endsWith('.type')) continue
    if ((await age(join(media, name), now)) <= UNUSED) continue
    await rm(join(media, name), { force: true })
    await rm(join(media, `${name}.type`), { force: true })
    removed.media++
  }
  // refs each repository still shows, from the states that stay
  const used = new Map()
  const states = join(cache, 'state')
  for (const name of await readdir(states).catch(() => [])) {
    const file = join(states, name)
    if ((await age(file, now)) > UNUSED) {
      await rm(file, { force: true })
      removed.states++
      continue
    }
    if (!name.startsWith('stack_')) continue
    const data = await readFile(file, 'utf8').then(JSON.parse, () => null)
    if (!data?.repo) continue
    if (!used.has(data.repo)) used.set(data.repo, new Set())
    for (const row of data.rows ?? []) used.get(data.repo).add(row.ref)
  }
  const repos = join(cache, 'repos')
  for (const owner of await readdir(repos).catch(() => [])) {
    // a clone still being made ends in .partial
    for (const name of (await readdir(join(repos, owner)).catch(() => [])).filter(n => n.endsWith('.git'))) {
      const repo = `${owner}/${name.slice(0, -4)}`
      const dir = join(repos, owner, name)
      const refs = used.get(repo)
      // a clone younger than that may belong to a first visit still loading
      if (!refs && (await age(join(dir, 'HEAD'), now)) > UNUSED) {
        await rm(dir, { recursive: true, force: true })
        removed.repos.push(repo)
        continue
      }
      const listed = (await git(dir, ['for-each-ref', '--format=%(refname)', 'refs/pull/'])).stdout.split('\n').filter(Boolean)
      // a ref also stays until it sat still that long: one moved just now may belong to a stack still loading
      const unused = []
      for (const ref of listed) if (!refs?.has(ref) && (await age(join(dir, 'logs', ref), now)) > UNUSED) unused.push(ref)
      if (unused.length) await git(dir, ['update-ref', '--stdin'], unused.map(ref => `delete ${ref}\n`).join(''))
      removed.refs += unused.length
      // many small fetches leave many packs: --auto repacks them once there are too many, a removed ref makes a full pass worth it
      await git(dir, ['gc', '--quiet', '--prune=1.day.ago', ...(unused.length ? [] : ['--auto'])])
    }
  }
  return removed
}
