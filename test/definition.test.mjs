import assert from 'node:assert/strict'
import { test } from 'node:test'
import { declarationLine, findDefinition, importsOf } from '../server/definition.mjs'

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
