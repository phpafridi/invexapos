import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseLook, THEMES, DEFAULT_LOOK } from '../src/lib/appearance'

test('saved look: valid values kept, anything else falls back', () => {
  assert.deepEqual(parseLook('{"theme":"ocean","nav":"sidebar"}'), { theme: 'ocean', nav: 'sidebar' })
  assert.deepEqual(parseLook('{"theme":"neon","nav":"top"}'), DEFAULT_LOOK)
  assert.deepEqual(parseLook('not json'), DEFAULT_LOOK)
  assert.deepEqual(parseLook(null), DEFAULT_LOOK)
  assert.deepEqual(parseLook('{"nav":"autohide"}'), { theme: 'aurora', nav: 'autohide' })
})

test('every theme has three valid colours', () => {
  for (const [k, t] of Object.entries(THEMES)) for (const c of [t.a, t.b, t.c]) assert.match(c, /^#[0-9A-F]{6}$/i, k)
})
