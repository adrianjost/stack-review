// how old the shown data is, so a change just made on GitHub that isn't here yet makes sense

/** "just now", "4 min ago", "2 h ago", "on Dec 17". */
export function since(at, now = Date.now()) {
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return `on ${new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}

/** Puts the stamp into its text element and turns the refresh button while GitHub is being asked again. */
export function showFreshness(text, button, { at, refreshing, note }) {
  text.textContent = note ?? (at ? `Updated ${since(at)}` : 'Loading…')
  text.title = at ? `Fetched from GitHub ${new Date(at).toLocaleString()}` : ''
  button.classList.toggle('spinning', !!refreshing)
  button.title = refreshing ? 'Checking GitHub for changes…' : 'Refresh now from GitHub'
}
