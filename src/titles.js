const SEPARATORS = [': ', ' - ', ' – ', ' — ', ' | ', ' / ']

// the start every title shares, cut after its last separator: "Topic: A" and "Topic: B" share "Topic: "
export function sharedPrefix(titles) {
  if (titles.length < 2) return ''
  const common = titles.reduce((p, t) => {
    let i = 0
    while (i < p.length && p[i] === t[i]) i++
    return p.slice(0, i)
  })
  const cut = Math.max(0, ...SEPARATORS.map(sep => (common.lastIndexOf(sep) < 0 ? 0 : common.lastIndexOf(sep) + sep.length)))
  // never trim a title down to nothing
  return cut && titles.every(t => t.slice(cut).trim()) ? common.slice(0, cut) : ''
}
