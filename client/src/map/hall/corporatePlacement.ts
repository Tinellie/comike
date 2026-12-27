import { featureLevels, hallCodes } from '../basemap/osm'
import type { OsmFeature, OsmMapData } from '../basemap/osm'
import type { Bounds, Point } from '../basemap/viewport'
import { groupAndMergeCorporateBooths } from '../../pages/corporatePreview/boothDetection'

export interface CorporateManifestInput {
  booths?: Array<{
    id: string
    label: string
    x: number
    y: number
    width: number
    height: number
  }>
}

export interface CorporateWorldBooth {
  id: string
  label: string
  blockId: string
  color: string
  corners: [Point, Point, Point, Point]
  center: Point
  minSideWorld: number
}

export interface CorporateWorldEdge {
  start: Point
  end: Point
  blockId: string
}

export interface CorporateWorldMap {
  booths: CorporateWorldBooth[]
  outline: CorporateWorldEdge[]
  dividers: CorporateWorldEdge[]
  bounds: Bounds
  worldAngleRad: number
  zoneCount: number
}

interface LocalBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

function featurePoints(features: readonly OsmFeature[]): Point[] {
  const pts: Point[] = []
  for (const f of features) {
    for (const ring of f.paths) {
      for (const p of ring) pts.push(p)
    }
  }
  return pts
}

function longestEdgeAngle(features: readonly OsmFeature[]): number {
  let bestLen = 0
  let bestAngle = 0
  for (const f of features) {
    for (const ring of f.paths) {
      for (let i = 0; i < ring.length - 1; i++) {
        const a = ring[i]!
        const b = ring[i + 1]!
        const len = Math.hypot(b.x - a.x, b.y - a.y)
        if (len > bestLen) {
          bestLen = len
          bestAngle = Math.atan2(b.y - a.y, b.x - a.x)
        }
      }
    }
  }
  return bestAngle
}

function computeLocalBounds(points: readonly Point[]): LocalBounds {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }
  return { minX, maxX, minY, maxY }
}

function meanY(points: readonly Point[]): number {
  if (!points.length) return 0
  return points.reduce((sum, p) => sum + p.y, 0) / points.length
}

function insetBounds(bounds: LocalBounds, pad: number): LocalBounds {
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  const px = Math.min(pad, width * 0.05)
  const py = Math.min(pad, height * 0.05)
  return {
    minX: bounds.minX + px,
    maxX: bounds.maxX - px,
    minY: bounds.minY + py,
    maxY: bounds.maxY - py,
  }
}

function pointInRing(p: Point, ring: readonly Point[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!
    const b = ring[j]!
    if (((a.y > p.y) !== (b.y > p.y))
      && (p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x)) {
      inside = !inside
    }
  }
  return inside
}

function pointInFeatures(p: Point, features: readonly OsmFeature[]): boolean {
  return features.some(f => f.paths.some(ring => pointInRing(p, ring)))
}

type CorporateZone = 'south' | 'west'

function classifyZone(label: string): CorporateZone {
  const num = Number.parseInt(label, 10)
  if (Number.isFinite(num) && num >= 1000 && num < 2000) return 'west'
  return 'south'
}

export function buildCorporateMapPlacement(
  manifest: CorporateManifestInput | null | undefined,
  map: OsmMapData,
): CorporateWorldMap | null {
  const rawBooths = manifest?.booths
  if (!rawBooths?.length) return null

  const fourFFeatures = map.features.filter(
    f => f.area && !f.polygonMember && featureLevels(f.tags).includes(4),
  )
  const southFeatures = fourFFeatures.filter(f => {
    const codes = hallCodes(f.tags)
    return codes.includes('S3') || codes.includes('S4')
  })
  const westHallFeatures = fourFFeatures.filter(f => {
    const codes = hallCodes(f.tags)
    return codes.includes('W3') || codes.includes('W4')
  })
  const westFeatures = westHallFeatures.length
    ? westHallFeatures
    : fourFFeatures.filter(f => f.tags.hall === 'w' && typeof f.tags.name === 'string' && f.tags.name.includes('アトリウム'))

  if (!southFeatures.length && !westFeatures.length) return null

  const refFeatures = southFeatures.length ? southFeatures : westFeatures
  const refPoints = featurePoints(refFeatures)
  if (refPoints.length < 3) return null

  const origin = refPoints[0]!
  const edgeAngle = longestEdgeAngle(refFeatures)

  // Rotate world coords so the South 3-4 longest edge is vertical
  let rotToLocal = -(edgeAngle + Math.PI / 2) + Math.PI
  const makeTransform = (angle: number) => {
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const worldToLocal = (p: Point): Point => {
      const dx = p.x - origin.x
      const dy = p.y - origin.y
      return { x: dx * cos - dy * sin, y: dx * sin + dy * cos }
    }
    const localToWorld = (p: Point): Point => ({
      x: origin.x + p.x * cos + p.y * sin,
      y: origin.y - p.x * sin + p.y * cos,
    })
    return { worldToLocal, localToWorld }
  }

  let transform = makeTransform(rotToLocal)
  if (southFeatures.length && westFeatures.length) {
    const sMeanY = meanY(featurePoints(southFeatures).map(transform.worldToLocal))
    const wMeanY = meanY(featurePoints(westFeatures).map(transform.worldToLocal))
    // Keep South 3-4 at smaller local Y (top) and West 3-4 at larger local Y (bottom)
    if (sMeanY > wMeanY) {
      rotToLocal += Math.PI
      transform = makeTransform(rotToLocal)
    }
  }

  const southBounds = southFeatures.length
    ? insetBounds(computeLocalBounds(featurePoints(southFeatures).map(transform.worldToLocal)), 0.5)
    : null
  const westBounds = westFeatures.length
    ? insetBounds(computeLocalBounds(featurePoints(westFeatures).map(transform.worldToLocal)), 0.5)
    : null

  const detected = groupAndMergeCorporateBooths(
    rawBooths.map(b => ({
      boothId: b.id,
      label: b.label,
      rect: { x: b.x, y: b.y, width: b.width, height: b.height },
    })),
  )

  const zoneTargets: Record<CorporateZone, LocalBounds | null> = {
    south: southBounds ?? westBounds,
    west: westBounds ?? southBounds,
  }
  const zoneFeatures: Record<CorporateZone, OsmFeature[]> = {
    south: southFeatures.length ? southFeatures : westFeatures,
    west: westFeatures.length ? westFeatures : southFeatures,
  }

  // Group booths into the two rigid macro-regions (South and West)
  const zoneBooths = new Map<CorporateZone, typeof detected.booths>()
  const blockZone = new Map<string, CorporateZone>()

  for (const booth of detected.booths) {
    const zone = classifyZone(booth.label)
    let list = zoneBooths.get(zone)
    if (!list) {
      list = []
      zoneBooths.set(zone, list)
    }
    list.push(booth)
    if (!blockZone.has(booth.blockId)) blockZone.set(booth.blockId, zone)
  }

  const anchors: ReadonlyArray<readonly [number, number]> = [
    [0.5, 0.5],
    [0, 0], [0, 0.5], [0.5, 0],
    [1, 0], [0, 1],
    [1, 0.5], [0.5, 1],
    [1, 1],
  ]

  const mapZonePoint = new Map<CorporateZone, (x: number, y: number) => Point>()
  const worldScaleByZone = new Map<CorporateZone, number>()

  for (const [zone, list] of zoneBooths) {
    const target = zoneTargets[zone]
    const features = zoneFeatures[zone]
    if (!target || !list.length) continue
    const srcMinX = Math.min(...list.map(b => b.rect.x))
    const srcMaxX = Math.max(...list.map(b => b.rect.x + b.rect.width))
    const srcMinY = Math.min(...list.map(b => b.rect.y))
    const srcMaxY = Math.max(...list.map(b => b.rect.y + b.rect.height))
    const srcW = Math.max(1, srcMaxX - srcMinX)
    const srcH = Math.max(1, srcMaxY - srcMinY)
    const tgtW = Math.max(1, target.maxX - target.minX)
    const tgtH = Math.max(1, target.maxY - target.minY)
    const sMax = Math.min(tgtW / srcW, tgtH / srcH)

    const fitsAt = (s: number, ax: number, ay: number): boolean => {
      const ox = target.minX + (tgtW - srcW * s) * ax
      const oy = target.minY + (tgtH - srcH * s) * ay
      for (const b of list) {
        const { x, y, width, height } = b.rect
        const corners = [
          { x: ox + (x - srcMinX) * s, y: oy + (y - srcMinY) * s },
          { x: ox + (x + width - srcMinX) * s, y: oy + (y - srcMinY) * s },
          { x: ox + (x + width - srcMinX) * s, y: oy + (y + height - srcMinY) * s },
          { x: ox + (x - srcMinX) * s, y: oy + (y + height - srcMinY) * s },
        ]
        for (const c of corners) {
          if (!pointInFeatures(transform.localToWorld(c), features)) return false
        }
      }
      return true
    }

    const findAnchor = (s: number): { ax: number; ay: number } | null => {
      for (const [ax, ay] of anchors) {
        if (fitsAt(s, ax, ay)) return { ax, ay }
      }
      return null
    }

    let bestS = sMax
    let bestAnchor = findAnchor(sMax)
    if (!bestAnchor) {
      let lo = sMax * 0.1
      let hi = sMax
      for (let iter = 0; iter < 16; iter++) {
        const mid = (lo + hi) / 2
        const found = findAnchor(mid)
        if (found) {
          bestS = mid
          bestAnchor = found
          lo = mid
        } else {
          hi = mid
        }
      }
    }
    const finalAnchor = bestAnchor ?? { ax: 0.5, ay: 0.5 }
    const s = bestS
    const offsetX = target.minX + (tgtW - srcW * s) * finalAnchor.ax
    const offsetY = target.minY + (tgtH - srcH * s) * finalAnchor.ay
    worldScaleByZone.set(zone, s)
    mapZonePoint.set(zone, (x: number, y: number) =>
      transform.localToWorld({
        x: offsetX + (x - srcMinX) * s,
        y: offsetY + (y - srcMinY) * s,
      }),
    )
  }

  const worldBooths: CorporateWorldBooth[] = []
  let bMinX = Infinity
  let bMaxX = -Infinity
  let bMinY = Infinity
  let bMaxY = -Infinity

  const expandBounds = (p: Point) => {
    if (p.x < bMinX) bMinX = p.x
    if (p.x > bMaxX) bMaxX = p.x
    if (p.y < bMinY) bMinY = p.y
    if (p.y > bMaxY) bMaxY = p.y
  }

  for (const booth of detected.booths) {
    const zone = classifyZone(booth.label)
    const mapper = mapZonePoint.get(zone)
    const s = worldScaleByZone.get(zone)
    if (!mapper || s === undefined) continue
    const { x, y, width, height } = booth.rect
    const c0 = mapper(x, y)
    const c1 = mapper(x + width, y)
    const c2 = mapper(x + width, y + height)
    const c3 = mapper(x, y + height)
    expandBounds(c0)
    expandBounds(c1)
    expandBounds(c2)
    expandBounds(c3)
    worldBooths.push({
      id: booth.id,
      label: booth.label,
      blockId: booth.blockId,
      color: booth.color,
      corners: [c0, c1, c2, c3],
      center: mapper(x + width / 2, y + height / 2),
      minSideWorld: Math.min(width, height) * s,
    })
  }

  const mapEdges = (edges: typeof detected.outline): CorporateWorldEdge[] => {
    const result: CorporateWorldEdge[] = []
    for (const edge of edges) {
      const zone = blockZone.get(edge.blockId) ?? 'south'
      const mapper = mapZonePoint.get(zone)
      if (!mapper) continue
      const start = mapper(edge.x1, edge.y1)
      const end = mapper(edge.x2, edge.y2)
      result.push({ start, end, blockId: edge.blockId })
    }
    return result
  }

  if (!worldBooths.length) return null

  return {
    booths: worldBooths,
    outline: mapEdges(detected.outline),
    dividers: mapEdges(detected.dividers),
    bounds: { minX: bMinX, maxX: bMaxX, minY: bMinY, maxY: bMaxY },
    worldAngleRad: -rotToLocal,
    zoneCount: zoneBooths.size,
  }
}
