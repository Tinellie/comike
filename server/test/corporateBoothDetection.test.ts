import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import {
  detectBoothRectanglesFromMask,
  groupAndMergeCorporateBooths,
} from '../../client/src/pages/corporatePreview/boothDetection.ts'

function drawRectBorder(
  mask: Uint8Array,
  width: number,
  x: number,
  y: number,
  w: number,
  h: number,
  thickness = 2,
) {
  for (let t = 0; t < thickness; t++) {
    for (let xx = x; xx <= x + w; xx++) {
      mask[(y + t) * width + xx] = 1
      mask[(y + h - t) * width + xx] = 1
    }
    for (let yy = y; yy <= y + h; yy++) {
      mask[yy * width + (x + t)] = 1
      mask[yy * width + (x + w - t)] = 1
    }
  }
}

test('detectBoothRectanglesFromMask extracts enclosed booth rectangles and ignores stray lines and tiny loops', () => {
  const width = 400
  const height = 260
  const mask = new Uint8Array(width * height)

  // Left isolated booth (2511) across an aisle from the composite block
  drawRectBorder(mask, width, 30, 40, 60, 150, 2)

  // Right composite block: 1 wide top booth (2522) + 2 vertical bottom booths (2521, 2523)
  drawRectBorder(mask, width, 180, 40, 60, 60, 2)
  drawRectBorder(mask, width, 180, 100, 30, 90, 2)
  drawRectBorder(mask, width, 210, 100, 30, 90, 2)

  // Tiny loop (like a printed '0') inside 2511 — should be ignored by minSize
  drawRectBorder(mask, width, 55, 100, 6, 8, 1)

  // Open unclosed line (aisle divider / wall) — should be ignored
  for (let x = 20; x < 380; x++) {
    mask[230 * width + x] = 1
  }

  const ref = [
    { id: '2402511', label: '2511', x: 30, y: 40, width: 60, height: 150 },
    { id: '2402522', label: '2522', x: 180, y: 40, width: 60, height: 60 },
    { id: '2402521', label: '2521', x: 180, y: 100, width: 30, height: 90 },
    { id: '2402523', label: '2523', x: 210, y: 100, width: 30, height: 90 },
  ]

  const detected = detectBoothRectanglesFromMask(mask, width, height, {
    scale: 1,
    minSize: 10,
    referenceBooths: ref,
  })
  assert.equal(detected.length, 4)
  assert.deepEqual(
    detected.map(d => d.label).sort(),
    ['2511', '2521', '2522', '2523'],
  )
})

test('groupAndMergeCorporateBooths aligns jittered edges, merges composite outer borders, and colors neighbors distinctly', () => {
  const input = [
    // Isolated booth across aisle
    { boothId: '2402511', label: '2511', rect: { x: 30, y: 40, width: 60, height: 150 } },
    // Composite 3-booth block with 1-2px jitter on shared edges
    { boothId: '2402522', label: '2522', rect: { x: 180, y: 40, width: 60, height: 60 } },
    { boothId: '2402521', label: '2521', rect: { x: 181, y: 101, width: 29, height: 89 } },
    { boothId: '2402523', label: '2523', rect: { x: 210, y: 100, width: 31, height: 91 } },
  ]

  const result = groupAndMergeCorporateBooths(input, { gapTolerance: 4, snapTolerance: 3 })
  assert.equal(result.blocks.length, 2)
  assert.equal(result.booths.length, 4)

  const composite = result.blocks.find(b => b.boothIds.length === 3)
  assert.ok(composite)
  // 3 booths (12 raw edges) merge into 4 outer rectangle edges + 2 internal divider edges (50% savings)
  assert.equal(composite.outline.length, 4)
  assert.equal(composite.dividers.length, 2)

  // No two booths inside the composite block share the same color
  const compositeColors = result.booths
    .filter(b => b.blockId === composite.id)
    .map(b => b.colorIndex)
  assert.equal(new Set(compositeColors).size, 3)

  // Total stats: 4 booths * 4 = 16 raw edges -> 8 outer + 2 dividers = 10 merged edges
  assert.equal(result.stats.rawEdgeCount, 16)
  assert.equal(result.stats.outerEdgeCount, 8)
  assert.equal(result.stats.dividerEdgeCount, 2)
  assert.equal(result.stats.totalMergedEdges, 10)
  assert.equal(result.stats.savedPercent, 38)
})

test('groupAndMergeCorporateBooths processes crawled c1 manifest cleanly when present', () => {
  const manifestPath = resolve(process.cwd(), '../storage/corporate-map/c1/manifest.json')
  if (!existsSync(manifestPath)) return
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    booths?: Array<{ id: string; label: string; x: number; y: number; width: number; height: number }>
  }
  if (!manifest.booths?.length) return

  const result = groupAndMergeCorporateBooths(
    manifest.booths.map(b => ({
      boothId: b.id,
      label: b.label,
      rect: { x: b.x, y: b.y, width: b.width, height: b.height },
    })),
  )
  assert.equal(result.stats.boothCount, manifest.booths.length)
  assert.ok(result.stats.blockCount > 0)
  assert.ok(result.stats.blockCount < result.stats.boothCount)
  assert.ok(result.stats.totalMergedEdges < result.stats.rawEdgeCount)
})
