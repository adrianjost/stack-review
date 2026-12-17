import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sharedPrefix, withoutPrefix } from '../src/titles.js'

test('sharedPrefix keeps whole words up to the last separator', () => {
  assert.equal(sharedPrefix(['Patientenverfügung: Wertvorstellungen', 'Patientenverfügung: Reanimation überarbeiten']), 'Patientenverfügung: ')
  assert.equal(sharedPrefix(['feat(hausnotruf): show it', 'feat(hausnotruf): track it']), 'feat(hausnotruf): ')
  assert.equal(sharedPrefix(['Billing - Invoices: a', 'Billing - Invoices: b']), 'Billing - Invoices: ')
})

test('sharedPrefix trims nothing without a shared separator, a second title or text left over', () => {
  assert.equal(sharedPrefix(['feat(hausnotruf): a', 'fix(hausnotruf): b']), '')
  assert.equal(sharedPrefix(['Pat: a', 'Patient: b']), '')
  assert.equal(sharedPrefix(['Topic: only']), '')
  assert.equal(sharedPrefix(['Topic: a', 'Topic: ']), '')
})

test('sharedPrefix looks past a leading gitmoji, and withoutPrefix keeps it', () => {
  const titles = ['🚨 Login: Use the new form', '✨Login: Add passkeys', '♻️ Login: Share state']
  assert.equal(sharedPrefix(titles), 'Login: ')
  assert.deepEqual(titles.map(t => withoutPrefix(t, 'Login: ')), ['🚨 Use the new form', '✨Add passkeys', '♻️ Share state'])
  assert.equal(withoutPrefix('Plain title', ''), 'Plain title')
  assert.equal(sharedPrefix(['#12: a', '#12: b']), '#12: ')
})
