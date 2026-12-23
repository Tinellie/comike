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

function classifyZone(label: string): 'south' | 'west' | 'concourse' {
  const num = Number.parseInt(label, 10)
  if (Number.isFinite(num) && num >= 2000) return 'south'
  if (Number.isFinite(num) && num >= 1000) return 'west'
  return 'concourse'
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
  const westFeatures = fourFFeatures.filter(f => {
    const codes = hallCodes(f.tags)
    if (codes.includes('W3') || codes.includes('W4')) return true
    if (f.tags.hall === 'w' && typeof f.tags.name === 'string' && f.tags.name.includes('アトリウム')) {
      return true
    }
    return false
  })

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

  let concourseBounds: LocalBounds | null = null
  if (southBounds && westBounds) {
    const gapMinY = Math.min(southBounds.maxY, westBounds.maxY)
    const gapMaxY = Math.max(southBounds.minY, westBounds.minY)
    const minY = gapMaxY > gapMinY ? southBounds.maxY : southBounds.maxY - 12
    const maxY = gapMaxY > gapMinY ? westBounds.minY : westBounds.minY + 12
    const overlapMinX = Math.max(westBounds.minX, southBounds.minX)
    const overlapMaxX = Math.min(westBounds.maxX, southBounds.maxX)
    const minX = overlapMaxX - overlapMinX > 12 ? overlapMinX : Math.min(westBounds.minX, southBounds.minX)
    const maxX = overlapMaxX - overlapMinX > 12 ? overlapMaxX : Math.max(westBounds.maxX, southBounds.maxX)
    concourseBounds = { minX, maxX, minY: Math.min(minY, maxY), maxY: Math.max(minY, maxY) }
  }

  const detected = groupAndMergeCorporateBooths(
    rawBooths.map(b => ({
      boothId: b.id,
      label: b.label,
      rect: { x: b.x, y: b.y, width: b.width, height: b.height },
    })),
  )

  const zoneTargets: Record<'south' | 'west' | 'concourse', LocalBounds | null> = {
    south: southBounds ?? westBounds,
    west: westBounds ?? southBounds,
    concourse: concourseBounds ?? southBounds ?? westBounds,
  }

  // Group booths by zone and compute source bounds per zone
  const zoneBooths = new Map<'south' | 'west' | 'concourse', typeof detected.booths>()
  const blockZone = new Map<string, 'south' | 'west' | 'concourse'>()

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

  const mapZonePoint = new Map<'south' | 'west' | 'concourse', (x: number, y: number) => Point>()
  const worldScaleByZone = new Map<'south' | 'west' | 'concourse', { sx: number; sy: number }>()

  for (const [zone, list] of zoneBooths) {
    const target = zoneTargets[zone]
    if (!target || !list.length) continue
    const srcMinX = Math.min(...list.map(b => b.rect.x))
    const srcMaxX = Math.max(...list.map(b => b.rect.x + b.rect.width))
    const srcMinY = Math.min(...list.map(b => b.rect.y))
    const srcMaxY = Math.max(...list.map(b => b.rect.y + b.rect.height))
    const srcW = Math.max(1, srcMaxX - srcMinX)
    const srcH = Math.max(1, srcMaxY - srcMinY)
    const tgtW = Math.max(1, target.maxX - target.minX)
    const tgtH = Math.max(1, target.maxY - target.minY)
    const sx = tgtW / srcW
    const sy = tgtH / srcH
    worldScaleByZone.set(zone, { sx, sy })
    mapZonePoint.set(zone, (x: number, y: number) =>
      transform.localToWorld({
        x: target.minX + (x - srcMinX) * sx,
        y: target.minY + (y - srcMinY) * sy,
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
    const sc = worldScaleByZone.get(zone)
    if (!mapper || !sc) continue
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
      minSideWorld: Math.min(width * sc.sx, height * sc.sy),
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
