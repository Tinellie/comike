import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildVirtualCircleId, isVirtualCircleId } from '../src/circles/virtualId.js'

test('buildVirtualCircleId prefixes 000 and disambiguates collisions with one character', () => {
  assert.equal(buildVirtualCircleId('24036096'), '00024036096')
  assert.equal(isVirtualCircleId('00024036096'), true)
  assert.equal(isVirtualCircleId('12345678'), false)

  const taken = new Set(['00024036096', '000240360960', '000240360961'])
  assert.equal(buildVirtualCircleId('24036096', id => taken.has(id)), '000240360962')
  assert.equal(isVirtualCircleId('000240360962'), true)
})
