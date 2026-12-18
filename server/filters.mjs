// Filters GitHub's search can't express, written in a section's query as app:<name> and applied to its results.

const decided = item => new Map(item.reviews.filter(r => r.login && r.login !== item.author && r.state !== 'PENDING').map(r => [r.login, r.state]))
// from the reviews, not GitHub's reviewDecision: that stays empty where the base branch requires no approvals
const approved = item => [...decided(item).values()].includes('APPROVED')
const changesRequested = item => item.reviewDecision === 'CHANGES_REQUESTED' || [...decided(item).values()].includes('CHANGES_REQUESTED')

/** Everyone asked has approved: no review is still pending, and only reviewers nobody asked may have merely commented. */
const everyoneApproved = item =>
  !item.requested.length && approved(item) && [...decided(item)].every(([who, state]) => state === 'APPROVED' || (state === 'COMMENTED' && !item.asked?.includes(who)))

// ready for review, but nobody was asked and nobody reviewed: still the author's to move on, like a draft
const unasked = item => !item.isDraft && !item.requested.length && !decided(item).size

export const FILTERS = {
  // sent back to you: changes requested, or approved with comments still open
  returned: item => changesRequested(item) || (approved(item) && item.openThreads > 0),
  // asked for a review, no approval and no changes requested yet
  waiting: item => !approved(item) && !changesRequested(item) && !unasked(item),
  // drafts, and ready PRs nobody was asked to review
  drafts: item => item.isDraft || unasked(item),
  // on its way in: every required check passed and no thread is open (the section's query names the label that queues it)
  merging: item => item.requiredChecks === 'pass' && item.openThreads === 0,
  // open comments still need you, so those PRs wait in Returned to you instead
  'fully-approved': item => everyoneApproved(item) && item.openThreads === 0,
  'partially-approved': item => approved(item) && !everyoneApproved(item),
}

const APP = /(^|\s)app:([\w-]+)/g

/** PRs a merging section shows leave every other section, so each PR has one place. */
export function claimMerging(sections) {
  const claimed = new Set(sections.filter(s => /(^|\s)app:merging(\s|$)/.test(s.query)).flatMap(s => s.items.map(i => `${i.repo}#${i.number}`)))
  if (!claimed.size) return sections
  return sections.map(s => {
    if (/(^|\s)app:merging(\s|$)/.test(s.query)) return s
    const items = s.items.filter(i => !claimed.has(`${i.repo}#${i.number}`))
    return items.length === s.items.length ? s : { ...s, items, count: Math.max(0, (s.count ?? 0) - (s.items.length - items.length)) }
  })
}

/** The query to send to GitHub, and the app filters it named. */
export function splitQuery(query) {
  const names = [...query.matchAll(APP)].map(m => m[2])
  const unknown = names.filter(n => !FILTERS[n])
  if (unknown.length) throw new Error(`Unknown filter app:${unknown[0]}; known: ${Object.keys(FILTERS).map(n => `app:${n}`).join(', ')}`)
  return { search: query.replace(APP, ' ').replace(/\s+/g, ' ').trim(), filters: names.map(n => FILTERS[n]) }
}
