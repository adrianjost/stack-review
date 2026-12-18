// Otto the otter, the app's mascot. The poses are cut out of their white background by scripts/cutout.swift.
export const ottoImg = (pose, cls = '') => `<img class="otto ${cls}" src="otto/${pose}.png" alt="" draggable="false" />`

// every review sent today puts a stone on Otto's pile; it starts again each day
const KEY = 'otto-stones'
const day = now => now.toLocaleDateString('en-CA')

export function stonesToday(store = localStorage, now = new Date()) {
  try {
    const saved = JSON.parse(store.getItem(KEY))
    return saved?.day === day(now) ? saved.n : 0
  } catch {
    return 0
  }
}

export function addStone(store = localStorage, now = new Date()) {
  const n = stonesToday(store, now) + 1
  store.setItem(KEY, JSON.stringify({ day: day(now), n }))
  return n
}

// Otto cheers in the corner for a moment, over whatever is on screen
export function celebrate() {
  if (document.querySelector('.otto-pop')) return
  const pop = document.createElement('div')
  pop.className = 'otto-pop'
  pop.setAttribute('aria-hidden', 'true')
  pop.innerHTML = ottoImg('celebrate')
  document.body.append(pop)
  setTimeout(() => pop.remove(), 2600)
}
