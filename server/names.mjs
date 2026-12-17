// Names for stacks whose titles share no topic, from Apple's on-device model (macos/stack-namer.swift), kept on disk by their titles.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { CACHE, run } from './github.mjs'

const FILE = join(CACHE, 'stack-names.json')
const HELPER = join(process.env.STACK_REVIEW_APP ?? '/Applications/Stack Review.app', 'Contents/MacOS/stack-namer')
let names
let unavailable = !existsSync(HELPER)
const asked = new Map()
const failed = new Set()
// one question at a time: the on-device model answers them in turn anyway
let queue = Promise.resolve()

/** The first line of the model's answer, without quotes, emoji or end punctuation; '' when it is no usable name. */
export function cleanName(text) {
  const line = (text ?? '').split('\n').map(l => l.trim()).find(Boolean) ?? ''
  const name = line
    .replace(/^["'“„«]+|["'”“»]+$/g, '')
    .replace(/\p{Extended_Pictographic}|️/gu, '')
    .replace(/[\s.:;,!]+$/, '')
    .trim()
  return name.length >= 2 && name.length <= 48 ? name : ''
}

/** A title as the model gets it: emoji like a leading gitmoji say nothing about the topic. */
export const plainTitle = title => title.replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\uFE0F|\u200D/gu, '').replace(/\s+/g, ' ').trim()

/** The stack's name, or '' when there is none (no Apple Intelligence here, or the model had no answer). */
export async function stackName(withEmoji) {
  const titles = withEmoji.map(plainTitle).filter(Boolean)
  if (titles.length < 2) return ''
  if (unavailable) return ''
  names ??= (() => {
    try {
      return JSON.parse(readFileSync(FILE, 'utf8'))
    } catch {
      return {}
    }
  })()
  // the version asks again when the helper's prompt changes
  const key = createHash('sha1').update(`v2\n${titles.join('\n')}`).digest('hex')
  if (key in names) return names[key]
  if (failed.has(key)) return ''
  if (!asked.has(key)) {
    queue = queue.then(() => run(HELPER, [], { input: titles.join('\n'), okCodes: [0, 1, 2] }))
    asked.set(
      key,
      queue.then(async result => {
        asked.delete(key)
        if (result.code === 2) return (unavailable = true), ''
        // a failed answer is asked again after a restart, a usable or empty one is kept
        if (result.code !== 0) return failed.add(key), ''
        names[key] = cleanName(result.stdout)
        await writeFile(FILE, JSON.stringify(names)).catch(() => {})
        return names[key]
      }),
    )
  }
  return asked.get(key)
}
