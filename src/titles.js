const SEPARATORS = [': ', ' - ', ' – ', ' — ', ' | ', ' / ']
// a leading gitmoji ("✨ ", "🚨") differs per PR, so it is set aside while comparing titles
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|️|‍|\s)+/u
const lead = title => title.match(EMOJI)?.[0] ?? ''

// the start every title shares after its emoji, cut after its last separator: "✨ Topic: A" and "🐛 Topic: B" share "Topic: "
export function sharedPrefix(titles) {
  if (titles.length < 2) return ''
  const bare = titles.map(t => t.slice(lead(t).length))
  const common = bare.reduce((p, t) => {
    let i = 0
    while (i < p.length && p[i] === t[i]) i++
    return p.slice(0, i)
  })
  const cut = Math.max(0, ...SEPARATORS.map(sep => (common.lastIndexOf(sep) < 0 ? 0 : common.lastIndexOf(sep) + sep.length)))
  // never trim a title down to nothing
  return cut && bare.every(t => t.slice(cut).trim()) ? common.slice(0, cut) : ''
}

/** The title without the shared prefix, keeping its own emoji: "✨ Topic: A" → "✨ A". */
export function withoutPrefix(title, prefix) {
  const emoji = lead(title)
  return prefix && title.startsWith(prefix, emoji.length) ? emoji + title.slice(emoji.length + prefix.length) : title
}
