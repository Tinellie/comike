import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseHalls, parseHallTransforms, hallMatrix, hallWorldBounds, hallTextRotation } from '../../client/src/map/hall/halls.ts'
import { hallBoothAspectRatio, correctHallAspectRatios } from '../../client/src/map/hall/hallPreparation.ts'
import { projectCoordinate, worldToScreen, fitViewport } from '../../client/src/map/basemap/viewport.ts'
import { validHallTransforms } from '../src/hallTransforms.ts'
import { inverseTransform, transformPoint } from '../../client/src/preview/pdfPreview.ts'

function finalData() {
  return { halls: [{
    name: 'East', textRotation: 0,
    boundary: [{ x: 10, y: 20 }, { x: 110, y: 20 }, { x: 110, y: 100 }, { x: 10, y: 100 }],
    labels: [{ id: 'label1', text: '東1/E1', code: 'E1', pos: { x: 40, y: 30 } }],
    islands: [{
      id: 'i1', code: 'A', markers: [{ id: 'm1', pos: { x: 20, y: 30 } }],
      blocks: [{
        id: 'block1', bbox: { x: 20, y: 40, width: 41, height: 21 }, grid: { rows: 1, columns: 2 },
        booths: [
          { id: 'b1', number: '01', bbox: { x: 20, y: 40, width: 21, height: 21 }, split: { a: 'r', b: 'l' } },
          { id: 'b2', number: '02', bbox: { x: 40, y: 40, width: 21, height: 21 }, split: { a: 't', b: 'b' } },
        ],
      }],
    }],
  }] }
}

function transforms() {
  return {
    schemaVersion: 1,
    placements: [{
      hallIndex: 0, name: 'East', anchor: { latitude: 35.63, longitude: 139.79 },
      offset: { x: 20, y: -30 }, rotation: 90, scale: 0.1, aspectRatio: 1,
    }],
  }
}

test('final adapter retains all geometry, matrix borders, half letters, centers, and no diagnostic layers', () => {
  const source = finalData(), before = structuredClone(source)
  const [hall] = parseHalls(source), page = hall.page
  assert.deepEqual(source, before)
  assert.deepEqual(hall.pivot, { x: 60, y: 60 })
  assert.equal(page.blocks?.[0].outline.length, 4)
  assert.equal(page.blocks?.[0].dividers.length, 1)
  assert.deepEqual(page.halfBooths?.map(h => h.suffix), ['b', 'a', 'a', 'b'])
  assert.deepEqual(page.halfBooths?.[0].bbox, { x: 20, y: 40, width: 10.5, height: 21 })
  assert.deepEqual(page.islandMarkers?.[0].center, { x: 20, y: 30 })
  assert.equal(page.islandMarkers?.[0].label, 'A')
  assert.deepEqual(hall.labels[0].center, { x: 40, y: 30 })
  assert.equal(page.islandAssignment, null)
  assert.equal(page.pdfPreview, undefined)
})

test('Hall PDF metadata uses the original source page and expands only display bounds, never Booth geometry', () => {
  const source = finalData()
  const pdf = { image: 'page-007-pdf.png', width: 400, height: 320, transform: [0, 2, -2, 0, 280, 30] }
  Reflect.set(source.halls[0], 'sourcePage', 7)
  Reflect.set(source.halls[0], 'pdfPreview', pdf)
  const [hall] = parseHalls(source)
  assert.equal(hall.page.page, 7)
  assert.deepEqual(hall.page.pdfPreview, pdf)
  const [legacy] = parseHalls(finalData())
  const placement = parseHallTransforms(transforms(), [hall]).placements[0]
  assert.deepEqual(hall.bounds, legacy.bounds)
  assert.deepEqual(hall.pivot, legacy.pivot)
  assert.deepEqual(hall.page.booths, legacy.page.booths)
  assert.deepEqual(hallWorldBounds(hall, placement), hallWorldBounds(legacy, placement))
  const bounds = hallWorldBounds(hall, placement, true)
  const matrix = hallMatrix(hall, placement), inverse = inverseTransform(hall.page.pdfPreview!.transform)
  for (const [x, y] of [[0, 0], [400, 0], [400, 320], [0, 320]]) {
    const p = transformPoint(inverse, x, y), world = transformPoint(matrix, p.x, p.y)
    assert.ok(world.x >= bounds.minX - 1e-8 && world.x <= bounds.maxX + 1e-8)
    assert.ok(world.y >= bounds.minY - 1e-8 && world.y <= bounds.maxY + 1e-8)
  }
  Reflect.set(source.halls[0], 'sourcePage', 1)
  assert.throws(() => parseHalls(source), /PDF/)
})

test('irregular block geometry and unknown split/labels are kept without inventing half letters', () => {
  const data = finalData()
  Reflect.deleteProperty(data.halls[0].islands[0].blocks[0], 'grid')
  Reflect.set(data.halls[0].islands[0].blocks[0].booths[0], 'split', null)
  Reflect.set(data.halls[0].islands[0], 'code', null)
  const [hall] = parseHalls(data)
  assert.equal(hall.page.halfBooths?.length, 2)
  assert.equal(hall.page.islandMarkers?.[0].label, null)
  assert.ok((hall.page.blocks?.[0].outline.length ?? 0) > 0)
})

test('all page text follows the source OCR direction regardless of Booth shape, with only half-turn flips', () => {
  for (const base of [0, 90, 180, 270]) {
    const data = finalData()
    data.halls[0].textRotation = base
    data.halls[0].islands[0].blocks[0].booths[0].bbox.width = 15
    data.halls[0].islands[0].blocks[0].booths[1].bbox.height = 15
    const [hall] = parseHalls(data)
    assert.ok(hall.page.booths.every(booth => booth.rotation === base))
    for (const screen of [-540, -179, -90, -35, 0, 35, 90, 179, 540]) {
      const rotation = hallTextRotation(hall, screen)
      assert.equal(Math.abs((rotation - base) % 180), 0)
      assert.ok(Math.abs(screen + rotation) <= 90)
    }
  }
  for (const bad of [undefined, null, 45, -90, 360, '90', NaN]) {
    const data = finalData()
    Reflect.set(data.halls[0], 'textRotation', bad)
    assert.throws(() => parseHalls(data), /Hall/)
  }
})

test('invalid final structures and invalid/missing/duplicate/mismatched placements fail explicitly', () => {
  for (const bad of [null, {}, { halls: [] }, { halls: [{ name: 'Hall', boundary: [], islands: [] }] }]) {
    assert.throws(() => parseHalls(bad), /Hall/)
  }
  const halls = parseHalls(finalData())
  for (const change of [
    (v: ReturnType<typeof transforms>) => { v.placements = [] },
    (v: ReturnType<typeof transforms>) => { v.placements.push(v.placements[0]) },
    (v: ReturnType<typeof transforms>) => { v.placements[0].name = 'Wrong' },
    (v: ReturnType<typeof transforms>) => { v.placements[0].scale = 0 },
    (v: ReturnType<typeof transforms>) => { v.placements[0].anchor.latitude = 86 },
    (v: ReturnType<typeof transforms>) => { v.placements[0].offset.x = NaN },
    (v: ReturnType<typeof transforms>) => { v.placements[0].hallIndex = 0.5 },
    ...[0, -1, 0.009, 101, NaN, Infinity, null, '1'].map(aspectRatio =>
      (v: ReturnType<typeof transforms>) => { Reflect.set(v.placements[0], 'aspectRatio', aspectRatio) }),
  ]) {
    const config = transforms()
    change(config)
    assert.throws(() => parseHallTransforms(config, halls), /Hall/)
    assert.equal(validHallTransforms(config, ['East']), false)
  }
  assert.equal(validHallTransforms(transforms(), ['East']), true)
})

test('legacy placements default to isotropic scaling; explicit ratio limits are inclusive', () => {
  const halls = parseHalls(finalData()), legacy = transforms()
  Reflect.deleteProperty(legacy.placements[0], 'aspectRatio')
  assert.equal(parseHallTransforms(legacy, halls).placements[0].aspectRatio, 1)
  assert.equal(validHallTransforms(legacy, ['East']), true)
  for (const aspectRatio of [0.01, 100]) {
    const config = transforms()
    config.placements[0].aspectRatio = aspectRatio
    assert.equal(parseHallTransforms(config, halls).placements[0].aspectRatio, aspectRatio)
    assert.equal(validHallTransforms(config, ['East']), true)
  }
})

test('automatic ratio uses the most common full Booth dimensions, not halves or an outlier', () => {
  const [hall] = parseHalls(finalData())
  const first = hall.page.booths[0]
  hall.page.booths = [
    { ...first, bbox: { x: 20, y: 40, width: 7, height: 31 } },
    ...[0, 1, 2].map(() => ({ ...first, bbox: { x: 20, y: 40, width: 40, height: 20 } })),
  ]
  const sample = hallBoothAspectRatio(hall)
  assert.deepEqual(sample, { width: 40, height: 20, aspectRatio: 0.5 })
  assert.ok(sample)
  const placement = parseHallTransforms(transforms(), [hall]).placements[0]
  placement.aspectRatio = sample.aspectRatio
  for (const rotation of [0, 33, 90, -17]) {
    placement.rotation = rotation
    const [a, b, c, d, e, f] = hallMatrix(hall, placement)
    const meters = Math.cos(placement.anchor.latitude * Math.PI / 180)
    assert.ok(Math.abs(Math.hypot(a * 40, b * 40) * meters - 2) < 1e-10)
    assert.ok(Math.abs(Math.hypot(c * 20, d * 20) * meters - 2) < 1e-10)
    assert.ok(Math.abs(a * c + b * d) < 1e-10)
    const anchor = projectCoordinate(placement.anchor.latitude, placement.anchor.longitude)
    assert.ok(Math.abs(a * hall.pivot.x + c * hall.pivot.y + e - anchor.x - 20 / meters) < 1e-8)
    assert.ok(Math.abs(b * hall.pivot.x + d * hall.pivot.y + f - anchor.y + 30 / meters) < 1e-8)
    const bounds = hallWorldBounds(hall, placement)
    for (const x of [hall.bounds.minX, hall.bounds.maxX]) for (const y of [hall.bounds.minY, hall.bounds.maxY]) {
      const px = a * x + c * y + e, py = b * x + d * y + f
      assert.ok(px >= bounds.minX && px <= bounds.maxX && py >= bounds.minY && py <= bounds.maxY)
    }
  }
  hall.page.booths = []
  assert.equal(hallBoothAspectRatio(hall), null)
})

test('data preparation recalculates every Hall by index without mutating unrelated settings or inputs', () => {
  const [first] = parseHalls(finalData())
  const second = structuredClone(first)
  second.index = 1
  first.page.booths.forEach(booth => { booth.bbox.width = 42; booth.bbox.height = 21 })
  second.page.booths.forEach(booth => { booth.bbox.width = 21; booth.bbox.height = 42 })
  const halls = [second, first]
  const config = parseHallTransforms(transforms(), [first])
  config.placements.push({ ...structuredClone(config.placements[0]), hallIndex: 1, rotation: -17, scale: 0.2 })
  config.placements.reverse()
  const before = structuredClone({ halls, config })
  const result = correctHallAspectRatios(halls, config)
  assert.deepEqual(result.placements.map(p => [p.hallIndex, p.aspectRatio]), [[1, 2], [0, 0.5]])
  assert.deepEqual(result, {
    ...config, placements: config.placements.map(p => ({ ...p, aspectRatio: p.hallIndex === 0 ? 0.5 : 2 })),
  })
  assert.deepEqual({ halls, config }, before)
  assert.deepEqual(correctHallAspectRatios(halls, result), result)
})

test('data preparation fails the whole batch explicitly if any Hall cannot be calculated', () => {
  const [first] = parseHalls(finalData())
  const second = structuredClone(first)
  second.index = 1
  second.name = 'Second'
  const config = parseHallTransforms(transforms(), [first])
  config.placements.push({ ...structuredClone(config.placements[0]), hallIndex: 1, name: second.name })
  first.page.booths.forEach(booth => { booth.bbox.width = 42 })
  for (const invalid of ['empty', 'out-of-range'] as const) {
    const hall = structuredClone(second)
    if (invalid === 'empty') hall.page.booths = []
    else hall.page.booths.forEach(booth => { booth.bbox.height = 100000 })
    const before = structuredClone(config)
    assert.throws(() => correctHallAspectRatios([first, hall], config), /Second.*没有 Booth|Second.*超出支持范围/)
    assert.deepEqual(config, before)
  }
  assert.throws(() => correctHallAspectRatios([first, second], { ...config, placements: [] }), /缺少场馆/)
})

test('Hall transform rotates clockwise about center, uses ground meters, and fits transformed extents', () => {
  const [hall] = parseHalls(finalData())
  const placement = parseHallTransforms(transforms(), [hall]).placements[0]
  const [a, b, c, d, e, f] = hallMatrix(hall, placement)
  const transform = (x: number, y: number) => ({ x: a * x + c * y + e, y: b * x + d * y + f })
  const anchor = projectCoordinate(placement.anchor.latitude, placement.anchor.longitude)
  const meters = Math.cos(placement.anchor.latitude * Math.PI / 180)
  const center = transform(hall.pivot.x, hall.pivot.y)
  assert.ok(Math.abs(center.x - anchor.x - 20 / meters) < 1e-8)
  assert.ok(Math.abs(center.y - anchor.y + 30 / meters) < 1e-8)
  const right = transform(hall.pivot.x + 100, hall.pivot.y)
  assert.ok(Math.abs(right.x - center.x) < 1e-8)
  assert.ok(Math.abs((right.y - center.y) * meters - 10) < 1e-8)
  const bounds = hallWorldBounds(hall, placement)
  const size = { width: 900, height: 600 }, view = fitViewport(bounds, size)
  const pixel = worldToScreen(center, view, size)
  assert.ok(Math.abs(pixel.x - 450) < 1e-6 && Math.abs(pixel.y - 300) < 1e-6)
})
