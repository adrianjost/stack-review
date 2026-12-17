// Filters GitHub's search can't express, written in a section's query as app:<name> and applied to its results.

const decided = item => new Map(item.reviews.filter(r => r.login && r.login !== item.author && r.state !== 'PENDING').map(r => [r.login, r.state]))
const approved = item => [...decided(item).values()].includes('APPROVED')

/** Everyone asked has approved: no review is still pending, and only reviewers nobody asked may have merely commented. */
const fullyApproved = item =>
  !item.requested.length && approved(item) && [...decided(item)].every(([who, state]) => state === 'APPROVED' || (state === 'COMMENTED' && !item.asked?.includes(who)))

export const FILTERS = {
  // sent back to you: changes requested, or approved with comments still open
  returned: item => item.reviewDecision === 'CHANGES_REQUESTED' || (approved(item) && item.openThreads > 0),
  'fully-approved': fullyApproved,
  'partially-approved': item => approved(item) && !fullyApproved(item),
}

const APP = /(^|\s)app:([\w-]+)/g

/** The query to send to GitHub, and the app filters it named. */
export function splitQuery(query) {
  const names = [...query.matchAll(APP)].map(m => m[2])
  const unknown = names.filter(n => !FILTERS[n])
  if (unknown.length) throw new Error(`Unknown filter app:${unknown[0]}; known: ${Object.keys(FILTERS).map(n => `app:${n}`).join(', ')}`)
  return { search: query.replace(APP, ' ').replace(/\s+/g, ' ').trim(), filters: names.map(n => FILTERS[n]) }
}
