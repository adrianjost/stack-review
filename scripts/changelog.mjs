// The app's changes per release, from the gitmoji commit subjects between version tags.
// Built into dist/changelog.json for "What's new", and printed as release notes by the release workflow.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// version bumps, CI, tests, docs and dependency bumps mean nothing to someone using the app
const HIDDEN = /^(🔖|👷|✅|💚|📝|🔨|🙈|⬆️|⬇️|Bump )/u

/** One release's visible changes from its commit subjects, oldest first. */
export const changesFrom = subjects => subjects.filter(s => s.trim() && !HIDDEN.test(s)).reverse()

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

/** Every tagged release, newest first: { version, date, changes }. Empty without git or tags. */
export function changelog() {
  try {
    const tags = git('tag', '--list', 'v*', '--sort=v:refname').split('\n').filter(Boolean)
    return tags
      .map((tag, i) => ({
        version: tag.slice(1),
        date: git('log', '-1', '--format=%cI', tag),
        changes: changesFrom(git('log', '--format=%s', i ? `${tags[i - 1]}..${tag}` : tag).split('\n')),
      }))
      .reverse()
  } catch {
    return []
  }
}

// node scripts/changelog.mjs v1.2.3 → that release's notes as markdown
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const release = changelog().find(r => `v${r.version}` === process.argv[2])
  console.log(release?.changes.map(c => `- ${c}`).join('\n') || 'Small fixes.')
}
