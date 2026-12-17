// Who an inbox row waits on or heard from: requested reviewers and those who already reviewed, most decisive first.

const ORDER = ['CHANGES_REQUESTED', 'APPROVED', 'COMMENTED', 'DISMISSED', 'REQUESTED']

/**
 * The PR's reviewers as `{ name, state, earlier }`, without its author or a pending draft review. A reviewer asked
 * again is REQUESTED, with what they said before as `earlier`.
 */
export function reviewerList(item) {
  const said = new Map(item.reviews.filter(r => r.login && r.login !== item.author && r.state !== 'PENDING').map(r => [r.login, r.state]))
  const list = [
    ...item.requested.map(name => ({ name, state: 'REQUESTED', earlier: said.get(name) ?? '' })),
    ...[...said].filter(([name]) => !item.requested.includes(name)).map(([name, state]) => ({ name, state, earlier: '' })),
  ]
  return list.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))
}
