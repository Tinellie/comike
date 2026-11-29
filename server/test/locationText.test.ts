import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { register } from 'tsx/esm/api'
import { islandSegments } from '../../client/src/locations/romanization.ts'
import { drawIslandAnnotations } from '../../client/src/locations/canvas.ts'

const loader = register({ namespace: 'location-text-tests',
  tsconfig: fileURLToPath(new URL('../../client/tsconfig.json', import.meta.url)) })
after(() => loader.unregister())
const { default: LocationText }: typeof import('../../client/src/locations/LocationText.tsx') =
  await loader.import('../../client/src/locations/LocationText.tsx', import.meta.url)
const { LocationContext }: typeof import('../../client/src/locations/context.ts') =
  await loader.import('../../client/src/locations/context.ts', import.meta.url)

test('Island Code readings handle hiragana, katakana and half-width voiced kana without changing the original', () => {
  for (const [text, reading] of [['あ', 'a'], ['シ', 'Shi'], ['チ', 'Chi'], ['ツ', 'Tsu'],
    ['フ', 'Fu'], ['ｶﾞ', 'Ga'], ['ヴ', 'Vu'], ['きゃ', 'kya'], ['キャ', 'Kya']] as const) {
    assert.deepEqual(islandSegments(text), [{ text, reading }])
  }
  assert.deepEqual(islandSegments('Aア-12'), [
    { text: 'A', reading: null }, { text: 'ア', reading: 'A' }, { text: '-12', reading: null },
  ])
  assert.deepEqual(islandSegments('あア'), [{ text: 'あ', reading: 'a' }, { text: 'ア', reading: 'A' }])
})

test('locations annotate only kana in the Island Code, preserve hall and booth text, and respect the disabled option', () => {
  const render = (annotateKana: boolean, island_code: string) => renderToStaticMarkup(createElement(
    LocationContext.Provider, { value: { annotateKana, setAnnotateKana: () => {}, error: null } },
    createElement(LocationText, { location: { hall: 'ひがし', island_code, booth_number: '01', booth_suffix: 'a' } }),
  ))
  const annotated = render(true, 'ｶﾞ')
  assert.match(annotated, /aria-label="ひがしｶﾞ01a"/)
  assert.match(annotated, /<ruby[^>]*>ｶﾞ<rp[^>]*>\(<\/rp><rt[^>]*>Ga<\/rt>/)
  assert.equal((annotated.match(/<ruby\b/g) ?? []).length, 1)
  assert.doesNotMatch(render(false, 'ｶﾞ'), /<ruby|<rt/)
  assert.doesNotMatch(render(true, 'A'), /<ruby|<rt/)
})

test('canvas readings follow script casing, center above each segment and restore the original text style', () => {
  const calls: { text: string; x: number; y: number; font: string; baseline: string }[] = []
  const context = {
    font: 'bold 28px sans-serif', textAlign: 'center' as CanvasTextAlign, textBaseline: 'middle' as CanvasTextBaseline,
    measureText: (text: string) => ({ width: Array.from(text).length * 28 }),
    save() { this.saved = { font: this.font, textAlign: this.textAlign, textBaseline: this.textBaseline } },
    restore() { Object.assign(this, this.saved) },
    saved: {},
    fillText(text: string, x: number, y: number) { calls.push({ text, x, y, font: this.font, baseline: this.textBaseline }) },
  }
  drawIslandAnnotations(context, 'あア', 100, 50, 28)
  assert.deepEqual(calls.map(({ text, x, y }) => [text, x, y]), [['a', 86, 35], ['A', 114, 35]])
  assert.ok(calls.every(call => call.baseline === 'bottom' && parseFloat(call.font) < 28))
  assert.equal(context.font, 'bold 28px sans-serif')
  assert.equal(context.textAlign, 'center')
  assert.equal(context.textBaseline, 'middle')
  drawIslandAnnotations(context, 'ABC', 100, 50, 28)
  assert.equal(calls.length, 2)
})
