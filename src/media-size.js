// The size each description image or video had when it last loaded, so its space is held before it loads again.
// Keyed by the link without its expiring signature (as server/media.mjs keys its files).
const KEY = 'media-sizes'
// shortcut: keeps the newest 2000 sizes in one localStorage entry (~100 kB); move to the server if that ever runs out
const KEEP = 2000

export const linkKey = url => {
  const u = new URL(url)
  return `${u.host}${u.pathname}`
}

const read = store => {
  try {
    return JSON.parse(store.getItem(KEY)) ?? {}
  } catch {
    return {}
  }
}

export const sizeOf = (key, store = localStorage) => read(store)[key] ?? null

export function rememberSize(key, width, height, store = localStorage) {
  if (!width || !height) return
  const sizes = read(store)
  if (sizes[key]?.[0] === width && sizes[key]?.[1] === height) return
  delete sizes[key]
  sizes[key] = [width, height]
  const keys = Object.keys(sizes)
  for (const old of keys.slice(0, Math.max(0, keys.length - KEEP))) delete sizes[old]
  store.setItem(KEY, JSON.stringify(sizes))
}
