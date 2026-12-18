import assert from 'node:assert/strict'
import { test } from 'node:test'
import { declarationLine, findDefinition, importsOf, scopedLine } from '../server/definition.mjs'

const repo = {
  'src/a.ts': 'import { helper as h, type Opts } from "./lib"\nimport Thing from "#frontend/thing"\nimport * as ns from "./lib"\nimport { ref } from "vue"\nconst local = 1\nh(local)',
  'src/lib/index.ts': 'export * from "./util"\nexport { other } from "./other"',
  'src/lib/util.ts': '// util\n\nexport async function helper() {}\nexport interface Opts {}',
  'src/frontend/thing.vue': '<script setup lang="ts">\n</script>',
  'src/frontend/thing.ts': 'const x = 1\nexport default class Thing {}',
}
const find = name => findDefinition(async p => repo[p], p => p in repo, 'src/a.ts', name, { '#*': './src/*.ts' })

test('follows imports, aliases and re-exports to the declaration', async () => {
  assert.deepEqual(await find('h'), { path: 'src/lib/util.ts', line: 3 })
  assert.deepEqual(await find('Opts'), { path: 'src/lib/util.ts', line: 4 })
  assert.deepEqual(await find('Thing'), { path: 'src/frontend/thing.ts', line: 2 })
  assert.deepEqual(await find('ns'), { path: 'src/lib/index.ts', line: 1 })
  assert.deepEqual(await find('local'), { path: 'src/a.ts', line: 5 })
  assert.deepEqual(await find('ref'), { path: 'src/a.ts', line: 4, external: 'vue' })
  assert.equal(await find('missing'), undefined)
})

test('reads multi-line imports and declarations in other languages', () => {
  assert.deepEqual(importsOf('import {\n  a,\n  b as c,\n} from "./x"')[0].names, [['a', 'a'], ['b', 'c']])
  assert.equal(declarationLine('x = 1\ndef helper(a):\n', 'helper'), 2)
  assert.equal(declarationLine('const helperX = 1', 'helper'), 0)
})

test('a type named inside an import list is not its declaration', () => {
  assert.equal(declarationLine('import {\n  type Ref,\n} from "vue"', 'Ref'), 0)
  assert.equal(declarationLine('export type Ref<T> = T', 'Ref'), 1)
})

test('a name resolves to the declaration in scope where it is used, parameters included', async () => {
  const text = [
    'import { path } from "node:path"', // 1
    'const check = (', // 2
    '  type: string,', // 3
    '  path: string,', // 4
    '): boolean => {', // 5
    '  if (type === "x" && (path === "a" || path === "b")) return true', // 6
    '  return false', // 7
    '}', // 8
    'function* walk({ path: from, after }) {', // 9
    '  for (const item of from) {', // 10
    '    const path = item.path.join(".")', // 11
    '    yield check(item.type, path, after)', // 12
    '  }', // 13
    '  items.map(path => path.x)', // 14
    '  return path', // 15
    '}', // 16
  ].join('\n')
  const at = (line, name = 'path', nth = 0) => ({ line, col: [...text.split('\n')[line - 1].matchAll(new RegExp(`(?<![\\w$.])${name}(?![\\w$])`, 'g'))][nth].index })
  assert.equal(scopedLine(text, 'path', at(6)), 4)
  assert.equal(scopedLine(text, 'path', at(6, 'path', 1)), 4)
  assert.equal(scopedLine(text, 'type', at(6, 'type')), 3)
  assert.equal(scopedLine(text, 'path', at(12)), 11)
  assert.equal(scopedLine(text, 'after', at(12, 'after')), 9)
  assert.equal(scopedLine(text, 'item', at(12, 'item')), 10)
  assert.equal(scopedLine(text, 'path', at(14, 'path', 1)), 14)
  assert.equal(scopedLine(text, 'path', at(15)), 0) // the import's, which findDefinition follows
  assert.deepEqual(await findDefinition(async () => text, () => false, 'a.ts', 'path', {}, 0, at(15)), { path: 'a.ts', line: 1, external: 'node:path' })
})
