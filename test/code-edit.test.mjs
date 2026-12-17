import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeRuns, inCode, indentUnit, shiftLines } from '../src/code-edit.js'

const comment = 'Better:\n```suggestion\n  a()\n  b()\n```\nAnd\n```js\nc()'

test('a comment splits into prose and the code of its blocks, an unclosed one running to the end', () => {
  assert.deepEqual(codeRuns(comment), [
    { info: null, lines: ['Better:', '```suggestion'] },
    { info: 'suggestion', lines: ['  a()', '  b()'] },
    { info: null, lines: ['```', 'And', '```js'] },
    { info: 'js', lines: ['c()'] },
  ])
  assert.deepEqual(codeRuns('```suggestion\n```'), [{ info: null, lines: ['```suggestion', '```'] }])
})

test('Tab indents only on lines inside a block', () => {
  assert.equal(inCode(comment, comment.indexOf('a()')), true)
  assert.equal(inCode(comment, comment.indexOf('And')), false)
  assert.equal(inCode(comment, comment.indexOf('```suggestion') + 5), false)
  assert.equal(inCode(comment, comment.length), true)
})

test("the indent follows the file's", () => {
  assert.equal(indentUnit(['a', '\tb']), '\t')
  assert.equal(indentUnit(['a', '    b', '      c']), '  ')
  assert.equal(indentUnit(['a', '    b', '     * doc']), '    ')
  assert.equal(indentUnit(['a']), '  ')
})

test('selected lines indent and outdent together', () => {
  const value = 'x\n  a()\n  b()\ny'
  assert.deepEqual(shiftLines(value, 4, 12, '  ', false), { start: 2, end: 13, text: '    a()\n    b()' })
  assert.deepEqual(shiftLines(value, 4, 4, '  ', true), { start: 2, end: 7, text: 'a()' })
  // a selection that ends where the next line starts leaves that line alone
  assert.deepEqual(shiftLines(value, 2, 8, '\t', false), { start: 2, end: 7, text: '\t  a()' })
})
