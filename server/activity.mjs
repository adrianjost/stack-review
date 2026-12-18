// What happened on a PR since its notification was last read: GitHub's notification only says why
// (a comment, a mention), so the PR's recent timeline says who did what.

// strongest first: one actor who approved and also commented shows as "approved"
const VERBS = ['merged', 'closed', 'reopened', 'requested changes', 'approved', 'reviewed', 'commented', 'marked it ready']

const verbOf = event => {
  switch (event.__typename) {
    case 'PullRequestReview':
      return { APPROVED: 'approved', CHANGES_REQUESTED: 'requested changes', COMMENTED: 'reviewed' }[event.state]
    case 'IssueComment':
      return 'commented'
    case 'MergedEvent':
      return 'merged'
    case 'ClosedEvent':
      return 'closed'
    case 'ReopenedEvent':
      return 'reopened'
    case 'ReadyForReviewEvent':
      return 'marked it ready'
  }
}

const isBot = who => who?.__typename === 'Bot'
const words = text => (text ?? '').replace(/\s+/g, ' ').trim()

/**
 * Who did what since `since` (an ISO date, or null for everything shown), leaving out the viewer's own doings
 * and bots' comments (stack and merge-queue chatter); a bot's merge shows without its name:
 * `{ actors: [{ login, avatarUrl }], summary: 'ana approved · bo and cy commented', quote: 'latest words' }`.
 */
export function whatHappened(events, viewer, since) {
  const fresh = events
    .map(e => ({ ...e, at: e.submittedAt ?? e.createdAt, who: e.author ?? e.actor, verb: verbOf(e) }))
    .filter(e => e.verb && e.who?.login && e.who.login !== viewer && (!since || e.at > since) && !(isBot(e.who) && e.verb === 'commented'))
  if (!fresh.length) return undefined
  const strongest = new Map()
  for (const e of fresh) {
    const was = strongest.get(e.who.login)
    if (!was || VERBS.indexOf(e.verb) < VERBS.indexOf(was.verb)) strongest.set(e.who.login, { who: e.who, verb: e.verb })
  }
  const people = [...strongest.values()]
  const byVerb = VERBS.map(verb => [verb, people.filter(s => s.verb === verb)]).filter(([, who]) => who.length)
  const names = who => (who.length <= 2 ? who.join(' and ') : `${who[0]} and ${who.length - 1} others`)
  const phrase = (verb, who) => {
    const named = who.filter(s => !isBot(s.who)).map(s => s.who.login)
    return named.length ? `${names(named)} ${verb}` : verb[0].toUpperCase() + verb.slice(1)
  }
  const said = fresh.filter(e => words(e.body) || words(e.comments?.nodes?.[0]?.body)).at(-1)
  return {
    actors: people.filter(s => !isBot(s.who)).map(s => ({ login: s.who.login, avatarUrl: s.who.avatarUrl })),
    summary: byVerb.map(([verb, who]) => phrase(verb, who)).join(' · '),
    quote: said ? (words(said.body) || words(said.comments.nodes[0].body)).slice(0, 200) : '',
  }
}
