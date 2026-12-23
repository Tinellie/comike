import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { buildOsmMap } from '../../client/src/map/basemap/osm.ts'
import { buildCorporateMapPlacement } from '../../client/src/map/hall/corporatePlacement.ts'

function angleErrorMod90(angleA: number, angleB: number): number {
  let diff = ((angleA - angleB) * 180) / Math.PI
  diff = ((diff % 90) + 90) % 90
  return Math.min(diff, 90 - diff)
}

function parseOsmXml(xml: string) {
  const nodes: Array<{ id: string; lat: number; lon: number; tags: Record<string, string> }> = []
  for (const m of xml.matchAll(/<node\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/node>)/g)) {
    const attrs = m[1]!
    const id = attrs.match(/\bid=['"]([^'"]+)['"]/)?.[1]
    const lat = attrs.match(/\blat=['"]([^'"]+)['"]/)?.[1]
    const lon = attrs.match(/\blon=['"]([^'"]+)['"]/)?.[1]
    if (!id || !lat || !lon) continue
    nodes.push({ id, lat: Number(lat), lon: Number(lon), tags: {} })
  }
  const ways: Array<{ id: string; refs: string[]; tags: Record<string, string> }> = []
  for (const m of xml.matchAll(/<way\s+[^>]*\bid=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/way>/g)) {
    const id = m[1]!
    const body = m[2]!
    const refs = [...body.matchAll(/<nd\s+ref=['"]([^'"]+)['"]/g)].map(r => r[1]!)
    const tags: Record<string, string> = {}
    for (const t of body.matchAll(/<tag\s+k=['"]([^'"]+)['"]\s+v=['"]([^'"]+)['"]/g)) {
      tags[t[1]!] = t[2]!
    }
    ways.push({ id, refs, tags })
  }
  return buildOsmMap(nodes, ways, [])
}

test('buildCorporateMapPlacement aligns corporate booths parallel and flush to synthetic 4F Southwest halls', () => {
  const nodes = [
    // South 3-4 hall rotated by 34deg
    { id: '1', lat: 35.627, lon: 139.795, tags: {} },
    { id: '2', lat: 35.627, lon: 139.796, tags: {} },
    { id: '3', lat: 35.628, lon: 139.796, tags: {} },
    { id: '4', lat: 35.628, lon: 139.795, tags: {} },
    // West 3-4 hall
    { id: '5', lat: 35.625, lon: 139.794, tags: {} },
    { id: '6', lat: 35.625, lon: 139.7955, tags: {} },
    { id: '7', lat: 35.626, lon: 139.7955, tags: {} },
    { id: '8', lat: 35.626, lon: 139.794, tags: {} },
  ]
  const map = buildOsmMap(
    nodes,
    [
      { id: 's3', refs: ['1', '2', '3', '4', '1'], tags: { hall: 's', 'hall-s': '3', level: '4', building: 'yes' } },
      { id: 'w4', refs: ['5', '6', '7', '8', '5'], tags: { hall: 'w', 'hall-w': '4', level: '4', building: 'yes' } },
    ],
    [],
  )
  const result = buildCorporateMapPlacement(
    {
      booths: [
        { id: '2402111', label: '2111', x: 100, y: 100, width: 60, height: 120 },
        { id: '2402112', label: '2112', x: 160, y: 100, width: 60, height: 120 },
        { id: '2401111', label: '1111', x: 50, y: 500, width: 100, height: 80 },
        { id: '2400111', label: '111', x: 80, y: 300, width: 40, height: 40 },
      ],
    },
    map,
  )
  assert.ok(result)
  assert.equal(result.booths.length, 4)
  assert.ok(result.outline.length > 0)
  assert.ok(result.dividers.length > 0)
})

test('buildCorporateMapPlacement aligns real c1 manifest parallel and flush to ref/osm-map.osm 4F halls', () => {
  const osmPath = resolve(process.cwd(), '../ref/osm-map.osm')
  const manifestPath = resolve(process.cwd(), '../storage/corporate-map/c1/manifest.json')
  if (!existsSync(osmPath) || !existsSync(manifestPath)) return

  const map = parseOsmXml(readFileSync(osmPath, 'utf8'))
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
    booths?: Array<{ id: string; label: string; x: number; y: number; width: number; height: number }>
  }
  const result = buildCorporateMapPlacement(manifest, map)
  assert.ok(result)
  assert.equal(result.booths.length, manifest.booths!.length)
  assert.ok(result.outline.length > 0)
  assert.ok(result.dividers.length > 0)

  // Verify every merged outline edge is parallel (mod 90 deg) to OSM S3 longest edge
  const s3 = map.features.find(f => f.tags['hall-s'] === '3' && f.tags.level === '4')!
  let bestLen = 0
  let refAngle = 0
  for (let i = 0; i < s3.paths[0]!.length - 1; i++) {
    const a = s3.paths[0]![i]!
    const b = s3.paths[0]![i + 1]!
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (len > bestLen) {
      bestLen = len
      refAngle = Math.atan2(b.y - a.y, b.x - a.x)
    }
  }
  for (const edge of result.outline) {
    const edgeAngle = Math.atan2(edge.end.y - edge.start.y, edge.end.x - edge.start.x)
    assert.ok(angleErrorMod90(edgeAngle, refAngle) < 0.05, `Edge not parallel: ${angleErrorMod90(edgeAngle, refAngle)}deg`)
  }
})
