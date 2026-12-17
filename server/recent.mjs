// What you just did in the app, shown in the inbox at once: GitHub's search takes a while to reflect a review or a merge.

/** How long an action of yours outweighs what GitHub's search says. */
export const KEEP_FOR = 3 * 60_000

const REVIEW_STATES = { APPROVE: 'APPROVED', REQUEST_CHANGES: 'CHANGES_REQUESTED', COMMENT: 'COMMENTED' }

/**
 * The inbox with your recent actions applied. `recent` maps `${repo}#${number}` to { reviewed, review, closed } times and
 * the review's event; entries older than KEEP_FOR are dropped. A PR you reviewed leaves review-requested:@me sections and
 * no longer waits on you, unless your review was asked for again since; a merged or closed one leaves is:open sections.
 */
export function applyRecent(data, recent, now = Date.now()) {
  const fresh = at => !!at && now - at <= KEEP_FOR
  for (const [key, did] of recent) if (!fresh(did.reviewed) && !fresh(did.closed)) recent.delete(key)
  if (!recent.size || !data?.sections) return data
  const viewer = data.viewer?.login
  const reviewed = (did, item) => fresh(did?.reviewed) && !(Date.parse(item.requestedAt?.[viewer]) > did.reviewed)
  const gone = (query, item) => {
    const did = recent.get(`${item.repo}#${item.number}`)
    return (fresh(did?.closed) && /(^|\s)is:open\b/.test(query)) || (reviewed(did, item) && /(^|\s)(user-)?review-requested:@me\b/.test(query))
  }
  const patch = item => {
    const did = recent.get(`${item.repo}#${item.number}`)
    if (!reviewed(did, item)) return item
    const { [viewer]: _, ...requestedAt } = item.requestedAt ?? {}
    const before = item.reviews.find(r => r.login === viewer)?.state
    // a comment after your approval or change request leaves that decision standing, as GitHub's latest opinionated review does
    const sent = REVIEW_STATES[did.review] ?? 'COMMENTED'
    const state = sent === 'COMMENTED' && ['APPROVED', 'CHANGES_REQUESTED'].includes(before) ? before : sent
    return {
      ...item,
      requested: item.requested.filter(login => login !== viewer),
      requestedAt,
      reviews: [...item.reviews.filter(r => r.login !== viewer), { login: viewer, state }],
    }
  }
  return {
    ...data,
    sections: data.sections.map(s => {
      const items = s.items.filter(item => !gone(s.query, item))
      return { ...s, items: items.map(patch), count: Math.max(0, s.count - (s.items.length - items.length)) }
    }),
  }
}
