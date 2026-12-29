import assert from 'node:assert/strict'
import { test } from 'node:test'
import { favoriteHighlights, updateMapFavorite } from '../../client/src/map/booth/favoriteHighlights.ts'
import { parseHalls } from '../../client/src/map/hall/halls.ts'
import type { MapFavorite } from '../../client/src/booths/api.ts'
import { genreFocusTarget } from '../../client/src/map/booth/genreFocus.ts'
import { boothImageMinCssPx, boothImageRotation, imageCellSize, mapBoothImageCells } from '../../client/src/map/booth/boothImages.ts'
import { rotatePoint } from '../../client/src/map/basemap/viewport.ts'
import type { HallTransforms } from '../../client/src/map/hall/halls.ts'

function fixture() {
  return parseHalls({ halls: [
    { name: '東123', textRotation: 0,
      boundary: [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 60 }, { x: 0, y: 60 }],
      islands: [{ id: 'i1', code: 'A', markers: [], blocks: [
        { id: 'block1', bbox: { x: 0, y: 0, width: 20, height: 20 }, booths: [
          { id: 'b1', number: '01', bbox: { x: 0, y: 0, width: 20, height: 20 }, split: { a: 'r', b: 'l' } },
        ] },
        { id: 'block2', bbox: { x: 20, y: 0, width: 20, height: 20 }, booths: [
          { id: 'b2', number: '02', bbox: { x: 20, y: 0, width: 20, height: 20 }, split: { a: 't', b: 'b' } },
        ] },
        { id: 'block3', bbox: { x: 40, y: 0, width: 20, height: 20 }, booths: [
          { id: 'b3', number: '03', bbox: { x: 40, y: 0, width: 20, height: 20 }, split: null },
        ] },
      ] }] },
    { name: '南12', textRotation: 90,
      boundary: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }],
      islands: [{ id: 'i2', code: 'a', markers: [], blocks: [
        { id: 'block4', bbox: { x: 0, y: 0, width: 20, height: 20 }, booths: [
          { id: 'b4', number: '01', bbox: { x: 0, y: 0, width: 20, height: 20 }, split: { a: 'l', b: 'r' } },
        ] },
      ] }] },
  ] })
}

function favorite(patch: Partial<MapFavorite> = {}): MapFavorite {
  return { boothId: '24001', hallGroup: '東123', island: 'A', number: '01', suffix: 'a', colour: '#FF0000',
    genre: null, genreCode: null, ...patch }
}

test('map favorite changes add, recolour without reordering, and remove only the selected booth', () => {
  const booth = { id: '24002', hallGroup: '東123', island_code: 'A', booth_number: '01',
    booth_suffix: 'b', genre: 'game', genre_code: '1' }
  const first = favorite()
  const added = updateMapFavorite([first], booth, '#0000FF')
  assert.deepEqual(added, [first, favorite({ boothId: '24002', suffix: 'b', colour: '#0000FF', genre: 'game', genreCode: '1' })])
  const after = favorite({ boothId: '24003', number: '02' })
  const recoloured = updateMapFavorite([...added, after], booth, '#00B54A')
  assert.deepEqual(recoloured.map(item => item.boothId), ['24001', '24002', '24003'])
  assert.equal(recoloured[1]!.colour, '#00B54A')
  assert.deepEqual(updateMapFavorite(recoloured, booth, null), [first, after])
  assert.equal(favoriteHighlights(fixture(), added).stops.length, 2)
  assert.equal(favoriteHighlights(fixture(), updateMapFavorite(added, booth, null)).stops.length, 1)
})

test('favorites map to exact reversed, vertical and full ab geometry without modifying map cells', () => {
  const halls = fixture()
  const before = structuredClone(halls)
  const result = favoriteHighlights(halls, [
    favorite(),
    favorite({ boothId: '24002', suffix: 'b', colour: '#0000FF' }),
    favorite({ boothId: '24003', number: '02', suffix: 'b' }),
    favorite({ boothId: '24004', number: '02', suffix: 'ab', colour: '#00B54A' }),
    favorite({ boothId: '24005', number: '03', suffix: 'ab', colour: '#FFFFFF' }),
  ])
  assert.equal(result.unmatched, 0)
  assert.deepEqual(result.stops.map(({ booth, bbox }) => [booth.id, bbox.x, bbox.y]), [
    ['b1', 10, 0], ['b1', 0, 0], ['b2', 20, 10], ['b2', 20, 0], ['b3', 40, 0],
  ])
  assert.deepEqual(result.byHall.get(0), [
    { colour: '#FF0000', rectangles: [{ x: 10, y: 0, width: 10, height: 20 }, { x: 20, y: 10, width: 20, height: 10 }] },
    { colour: '#0000FF', rectangles: [{ x: 0, y: 0, width: 10, height: 20 }] },
    { colour: '#00B54A', rectangles: [{ x: 20, y: 0, width: 20, height: 20 }] },
    { colour: '#FFFFFF', rectangles: [{ x: 40, y: 0, width: 20, height: 20 }] },
  ])
  assert.deepEqual(halls, before)
})

test('favorite locations preserve hall, Latin case and kana; normalize width/numbers and report unmappable halves', () => {
  const halls = fixture()
  const result = favoriteHighlights(halls, [
    favorite({ island: 'Ａ', number: '1' }),
    favorite({ hallGroup: '南12', island: 'a', number: '1', colour: '#00B54A' }),
    favorite({ island: 'a' }), favorite({ island: 'ア' }), favorite({ island: 'あ' }),
    favorite({ hallGroup: '東7' }), favorite({ number: '99' }), favorite({ suffix: null }),
    favorite({ suffix: '' }), favorite({ suffix: 'c' }), favorite({ number: '03' }),
  ])
  assert.equal(result.unmatched, 9)
  assert.deepEqual(result.byHall.get(0), [{ colour: '#FF0000', rectangles: [{ x: 10, y: 0, width: 10, height: 20 }] }])
  assert.deepEqual(result.byHall.get(1), [{ colour: '#00B54A', rectangles: [{ x: 0, y: 0, width: 10, height: 20 }] }])
  assert.equal(favoriteHighlights(halls, []).byHall.size, 0)
  assert.equal(favoriteHighlights([], [favorite()]).unmatched, 0)
  const next = favoriteHighlights(halls, [favorite({ colour: '#0000FF' })])
  assert.deepEqual(next.byHall.get(0)?.map(group => group.colour), ['#0000FF'])
  assert.equal(next.byHall.has(1), false)
})

test('ambiguous duplicate map locations are reported instead of painting an arbitrary cell', () => {
  const halls = fixture()
  halls[0]!.page.booths.push({ ...halls[0]!.page.booths[0]!, id: 'duplicate-location' })
  const result = favoriteHighlights(halls, [favorite()])
  assert.equal(result.unmatched, 1)
  assert.equal(result.byHall.size, 0)
})

test('genre center averages booth centers, not merged areas, and preserves source order for the first reversed half', () => {
  const halls = fixture()
  const transforms: HallTransforms = { schemaVersion: 1, placements: [
    { hallIndex: 0, name: '東123', anchor: { latitude: 0, longitude: 0 },
      offset: halls[0]!.pivot, scale: 1, rotation: 0, aspectRatio: 1 },
    { hallIndex: 1, name: '南12', anchor: { latitude: 0, longitude: 0 },
      offset: { x: 100, y: 0 }, scale: 2, rotation: 90, aspectRatio: 1 },
  ] }
  const locations = [favorite(), favorite({ suffix: 'b' }), favorite({ number: '02', suffix: 'ab' }),
    favorite({ hallGroup: '南12', island: 'a' }), favorite()]
  const target = genreFocusTarget(halls, transforms, locations)
  assert.ok(Math.abs(target.center.x - 37.5) < 1e-8)
  assert.ok(Math.abs(target.center.y - 5) < 1e-8)
  assert.ok(Math.abs(target.first[0].x - 10) < 1e-8)
  assert.ok(Math.abs(target.first[2].x - 20) < 1e-8)
  const visible = genreFocusTarget(halls.slice(0, 1), transforms, locations)
  assert.ok(Math.abs(visible.center.x - 50 / 3) < 1e-8)
  assert.ok(Math.abs(visible.center.y - 10) < 1e-8)
  assert.equal(visible.unmatched, 0)
  const partial = genreFocusTarget(halls, transforms, [...locations, favorite({ number: '99' })])
  assert.equal(partial.unmatched, 1)
  assert.deepEqual(partial.center, target.center)
  assert.throws(() => genreFocusTarget(halls, transforms, []), /没有可定位/)
  assert.throws(() => genreFocusTarget(halls.slice(1), transforms, [favorite()]), /没有可定位/)
})

test('booth images use exact reversed and vertical halves, repeat single ab images and split unresolved ab tables', () => {
  const halls = fixture(), before = structuredClone(halls)
  const mapped = mapBoothImageCells(halls, [
    { ...favorite(), imageUrls: ['first'] },
    { ...favorite({ suffix: 'b' }), imageUrls: ['second'] },
    { ...favorite({ number: '02', suffix: 'ab' }), imageUrls: ['third', 'fourth'] },
    { ...favorite({ number: '03', suffix: 'ab' }), imageUrls: ['single'] },
    { ...favorite({ hallGroup: '南12', island: 'a', suffix: 'ab' }), imageUrls: [] },
    { ...favorite({ hallGroup: '東7' }), imageUrls: ['hidden-hall'] },
  ])
  assert.equal(mapped.unmatched, 0)
  const first = mapped.cells.get(0)!.get('b1')!
  assert.deepEqual(first.map(cell => [cell.suffix, cell.bbox.x, cell.url]), [['b', 0, 'second'], ['a', 10, 'first']])
  assert.deepEqual(mapped.cells.get(0)!.get('b2')!.map(cell => [cell.bbox.y, cell.url]), [[0, 'third'], [10, 'fourth']])
  assert.deepEqual(mapped.cells.get(0)!.get('b3')!.map(cell => [cell.bbox.x, cell.bbox.width, cell.url]),
    [[40, 10, 'single'], [50, 10, 'single']])
  assert.ok(mapped.cells.get(1)!.get('b4')!.every(cell => cell.url === null))
  assert.deepEqual(halls, before)
  assert.equal(mapBoothImageCells(halls, [{ ...favorite({ number: '03' }), imageUrls: ['unknown-half'] }]).unmatched, 1)
  assert.throws(() => mapBoothImageCells(halls, [
    { ...favorite(), imageUrls: ['first'] }, { ...favorite(), imageUrls: ['duplicate'] },
  ]), /位置重复/)
})

test('image threshold uses CSS pixels across rotation, anisotropy and canvas transform rounding', () => {
  const bbox = { x: 0, y: 0, width: 10, height: 20 }
  const angle = 34 * Math.PI / 180
  const matrix = { a: 4.799999995994247 * Math.cos(angle), b: 4.799999995994247 * Math.sin(angle),
    c: -4.799999995994247 * Math.sin(angle), d: 4.799999995994247 * Math.cos(angle) }
  assert.equal(imageCellSize(matrix, bbox, 2).eligible, true)
  const smaller = { a: 4.78, b: 0, c: 0, d: 4.78 }
  assert.equal(imageCellSize(smaller, bbox, 2).eligible, false)
  assert.equal(imageCellSize({ a: 4.8, b: 0, c: 0, d: 2 }, bbox, 2).eligible, false)
  assert.equal(imageCellSize({ a: 2.4, b: 0, c: 0, d: 2.4 }, bbox, 1).eligible, true)
  assert.equal(boothImageMinCssPx(undefined), 24)
  assert.equal(boothImageMinCssPx(1080), 24)
  assert.equal(boothImageMinCssPx(720), 24)
  assert.equal(boothImageMinCssPx(540), 18)
  assert.equal(boothImageMinCssPx(360), 12)
  assert.equal(boothImageMinCssPx(300), 12)
  assert.equal(imageCellSize({ a: 1.2, b: 0, c: 0, d: 1.2 }, bbox, 1, boothImageMinCssPx(360)).eligible, true)
})

test('booth images point their top edge toward the booth front and retain orientation for unknown facings', () => {
  for (const direction of [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }]) {
    const top = rotatePoint({ x: 0, y: -1 }, boothImageRotation(direction))
    assert.ok(Math.hypot(top.x - direction.x, top.y - direction.y) < 1e-9)
  }
  assert.deepEqual(rotatePoint({ x: 0, y: -1 }, boothImageRotation(null)), { x: 0, y: -1 })
})
