export interface BoothRect {
  x: number
  y: number
  width: number
  height: number
}

export interface ReferenceBoothLabel {
  id: string
  label: string
  x: number
  y: number
  width: number
  height: number
}

export interface RawDetectedBooth {
  rect: BoothRect
  label: string
  boothId?: string
}

export interface DetectedCorporateBooth {
  id: string
  label: string
  boothId?: string
  blockId: string
  rawRect: BoothRect
  rect: BoothRect
  color: string
  colorIndex: number
}

export interface MergedBorderEdge {
  x1: number
  y1: number
  x2: number
  y2: number
  kind: 'outer' | 'divider'
  blockId: string
}

export interface CorporateBoothBlock {
  id: string
  boothIds: string[]
  bbox: BoothRect
  outline: MergedBorderEdge[]
  dividers: MergedBorderEdge[]
}

export interface CorporateBoothDetectionStats {
  boothCount: number
  blockCount: number
  rawEdgeCount: number
  outerEdgeCount: number
  dividerEdgeCount: number
  totalMergedEdges: number
  savedPercent: number
}

export interface CorporateBoothDetectionResult {
  booths: DetectedCorporateBooth[]
  blocks: CorporateBoothBlock[]
  outline: MergedBorderEdge[]
  dividers: MergedBorderEdge[]
  stats: CorporateBoothDetectionStats
}

// High-contrast translucent palette so adjacent booths remain clearly distinguishable
export const BOOTH_PALETTE = [
  'rgba(239, 68, 68, 0.34)',   // red
  'rgba(59, 130, 246, 0.34)',  // blue
  'rgba(16, 185, 129, 0.34)',  // emerald
  'rgba(245, 158, 11, 0.36)',  // amber
  'rgba(139, 92, 246, 0.34)',  // violet
  'rgba(236, 72, 153, 0.34)',  // pink
  'rgba(6, 182, 212, 0.34)',   // cyan
  'rgba(132, 204, 22, 0.36)',  // lime
  'rgba(249, 115, 22, 0.36)',  // orange
  'rgba(99, 102, 241, 0.34)',  // indigo
  'rgba(20, 184, 166, 0.34)',  // teal
  'rgba(244, 63, 94, 0.34)',   // rose
] as const

function computeIoU(a: BoothRect, b: BoothRect): number {
  const x1 = Math.max(a.x, b.x)
  const y1 = Math.max(a.y, b.y)
  const x2 = Math.min(a.x + a.width, b.x + b.width)
  const y2 = Math.min(a.y + a.height, b.y + b.height)
  const interW = x2 - x1
  const interH = y2 - y1
  if (interW <= 0 || interH <= 0) return 0
  const inter = interW * interH
  const union = a.width * a.height + b.width * b.height - inter
  return union > 0 ? inter / union : 0
}

function pointInRect(px: number, py: number, rect: BoothRect): boolean {
  return px >= rect.x && px <= rect.x + rect.width && py >= rect.y && py <= rect.y + rect.height
}

function hasMaskNear(mask: Uint8Array, width: number, height: number, x: number, y: number, radius = 1): boolean {
  const minX = Math.max(0, x - radius)
  const maxX = Math.min(width - 1, x + radius)
  const minY = Math.max(0, y - radius)
  const maxY = Math.min(height - 1, y + radius)
  for (let yy = minY; yy <= maxY; yy++) {
    const rowOffset = yy * width
    for (let xx = minX; xx <= maxX; xx++) {
      if (mask[rowOffset + xx] === 1) return true
    }
  }
  return false
}

function borderSupportRatio(
  mask: Uint8Array,
  width: number,
  height: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): number {
  let topHits = 0
  let bottomHits = 0
  const spanX = maxX - minX + 1
  for (let x = minX; x <= maxX; x++) {
    if (hasMaskNear(mask, width, height, x, minY - 1, 1)) topHits++
    if (hasMaskNear(mask, width, height, x, maxY + 1, 1)) bottomHits++
  }

  let leftHits = 0
  let rightHits = 0
  const spanY = maxY - minY + 1
  for (let y = minY; y <= maxY; y++) {
    if (hasMaskNear(mask, width, height, minX - 1, y, 1)) leftHits++
    if (hasMaskNear(mask, width, height, maxX + 1, y, 1)) rightHits++
  }

  return Math.min(topHits / spanX, bottomHits / spanX, leftHits / spanY, rightHits / spanY)
}

export function detectBoothRectanglesFromMask(
  mask: Uint8Array,
  width: number,
  height: number,
  options: {
    scale?: number
    minSize?: number
    referenceBooths?: ReferenceBoothLabel[]
  } = {},
): RawDetectedBooth[] {
  const scale = options.scale ?? 1
  const minSize = options.minSize ?? 10
  const referenceBooths = options.referenceBooths ?? []

  if (width <= 2 || height <= 2 || mask.length !== width * height) return []

  const total = width * height
  const visited = new Uint8Array(total)
  const queue = new Int32Array(total)

  // 1. Flood-fill from all 4 image edges to mark exterior / aisle pixels
  let qHead = 0
  let qTail = 0
  const push = (idx: number) => {
    if (mask[idx] === 0 && visited[idx] === 0) {
      visited[idx] = 1
      queue[qTail++] = idx
    }
  }
  for (let x = 0; x < width; x++) {
    push(x)
    push((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y++) {
    push(y * width)
    push(y * width + (width - 1))
  }
  while (qHead < qTail) {
    const idx = queue[qHead++]!
    const x = idx % width
    const y = (idx - x) / width
    if (x > 0) push(idx - 1)
    if (x + 1 < width) push(idx + 1)
    if (y > 0) push(idx - width)
    if (y + 1 < height) push(idx + width)
  }

  // 2. Collect enclosed white connected components (booth interiors)
  const candidates: BoothRect[] = []
  for (let start = 0; start < total; start++) {
    if (mask[start] !== 0 || visited[start] !== 0) continue

    qHead = 0
    qTail = 0
    visited[start] = 1
    queue[qTail++] = start

    let minX = width
    let minY = height
    let maxX = 0
    let maxY = 0
    let pixelCount = 0

    while (qHead < qTail) {
      const idx = queue[qHead++]!
      const x = idx % width
      const y = (idx - x) / width
      pixelCount++
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      if (x > 0) push(idx - 1)
      if (x + 1 < width) push(idx + 1)
      if (y > 0) push(idx - width)
      if (y + 1 < height) push(idx + width)
    }

    const rectW = maxX - minX + 1
    const rectH = maxY - minY + 1
    if (rectW < minSize || rectH < minSize) continue
    // Ignore huge enclosing venue walls
    if (rectW > width * 0.65 || rectH > height * 0.65) continue

    const fillRatio = pixelCount / (rectW * rectH)
    if (fillRatio < 0.45) continue

    const support = borderSupportRatio(mask, width, height, minX, minY, maxX, maxY)
    if (support < 0.65) continue

    // Measure border thickness on left/top to expand to border centerline
    const expandOut = (x0: number, y0: number, dx: number, dy: number): number => {
      let step = 0
      while (step < 5) {
        const xx = x0 + dx * (step + 1)
        const yy = y0 + dy * (step + 1)
        if (xx < 0 || xx >= width || yy < 0 || yy >= height) break
        if (mask[yy * width + xx] !== 1) break
        step++
      }
      return step > 0 ? step / 2 : 0.5
    }

    const midX = Math.floor((minX + maxX) / 2)
    const midY = Math.floor((minY + maxY) / 2)
    const padLeft = expandOut(minX, midY, -1, 0)
    const padRight = expandOut(maxX, midY, 1, 0)
    const padTop = expandOut(midX, minY, 0, -1)
    const padBottom = expandOut(midX, maxY, 0, 1)

    const x = Math.round((minX - padLeft) * scale)
    const y = Math.round((minY - padTop) * scale)
    const right = Math.round((maxX + 1 + padRight) * scale)
    const bottom = Math.round((maxY + 1 + padBottom) * scale)

    candidates.push({
      x,
      y,
      width: Math.max(2, right - x),
      height: Math.max(2, bottom - y),
    })
  }

  // 3. Match detected rectangles against reference booth number labels
  if (referenceBooths.length === 0) {
    return candidates.map((rect, index) => ({
      rect,
      label: String(index + 1),
    }))
  }

  const matched: RawDetectedBooth[] = []
  const matchedRefIds = new Set<string>()
  const usedCandidates = new Set<number>()

  for (let i = 0; i < candidates.length; i++) {
    const rect = candidates[i]!
    let bestRef: ReferenceBoothLabel | null = null
    let bestScore = 0

    for (const ref of referenceBooths) {
      if (matchedRefIds.has(ref.id)) continue
      const cx = ref.x + ref.width / 2
      const cy = ref.y + ref.height / 2
      const iou = computeIoU(rect, ref)
      const containsCenter = pointInRect(cx, cy, rect)
      if (!containsCenter && iou < 0.25) continue
      const score = iou + (containsCenter ? 0.5 : 0)
      if (score > bestScore) {
        bestScore = score
        bestRef = ref
      }
    }

    if (bestRef) {
      usedCandidates.add(i)
      matchedRefIds.add(bestRef.id)
      matched.push({
        rect,
        label: bestRef.label,
        boothId: bestRef.id,
      })
    }
  }

  // Preserve any reference booth missed by pixel detection so no booth is lost
  for (const ref of referenceBooths) {
    if (matchedRefIds.has(ref.id)) continue
    matched.push({
      rect: { x: ref.x, y: ref.y, width: ref.width, height: ref.height },
      label: ref.label,
      boothId: ref.id,
    })
  }

  return matched
}

function rectsNearOrTouching(a: BoothRect, b: BoothRect, gapTol: number): boolean {
  const aRight = a.x + a.width
  const aBottom = a.y + a.height
  const bRight = b.x + b.width
  const bBottom = b.y + b.height

  const overlapY = Math.min(aBottom, bBottom) - Math.max(a.y, b.y)
  const overlapX = Math.min(aRight, bRight) - Math.max(a.x, b.x)
  const distX = Math.max(a.x - bRight, b.x - aRight, 0)
  const distY = Math.max(a.y - bBottom, b.y - aBottom, 0)

  if (distX <= gapTol && overlapY > 0) return true
  if (distY <= gapTol && overlapX > 0) return true
  return false
}

function snapCoordinates(
  spans: Array<[number, number]>,
  tolerance: number,
): Map<number, number> {
  const protectedPairs = new Set<string>()
  const unique = new Set<number>()
  for (const [start, end] of spans) {
    unique.add(start)
    unique.add(end)
    protectedPairs.add(`${Math.min(start, end)}:${Math.max(start, end)}`)
  }
  const sorted = [...unique].sort((a, b) => a - b)
  const groups: number[][] = []
  for (const value of sorted) {
    const current = groups.at(-1)
    const canJoin =
      current !== undefined &&
      value - current[0]! <= tolerance &&
      !current.some(other => protectedPairs.has(`${Math.min(other, value)}:${Math.max(other, value)}`))
    if (canJoin) {
      current.push(value)
    } else {
      groups.push([value])
    }
  }
  const map = new Map<number, number>()
  for (const group of groups) {
    const mean = Math.round(group.reduce((sum, v) => sum + v, 0) / group.length)
    for (const value of group) {
      map.set(value, mean)
    }
  }
  return map
}

function mergeBlockEdges(
  rects: BoothRect[],
  blockId: string,
): { outline: MergedBorderEdge[]; dividers: MergedBorderEdge[] } {
  interface Segment {
    start: number
    end: number
    side: -1 | 1
  }
  const lines = new Map<string, { axis: 'h' | 'v'; coord: number; segments: Segment[] }>()
  const addSegment = (axis: 'h' | 'v', coord: number, start: number, end: number, side: -1 | 1) => {
    if (end <= start) return
    const key = `${axis}:${coord}`
    let bucket = lines.get(key)
    if (!bucket) {
      bucket = { axis, coord, segments: [] }
      lines.set(key, bucket)
    }
    bucket.segments.push({ start, end, side })
  }

  for (const r of rects) {
    const left = r.x
    const right = r.x + r.width
    const top = r.y
    const bottom = r.y + r.height
    addSegment('h', top, left, right, -1)
    addSegment('h', bottom, left, right, 1)
    addSegment('v', left, top, bottom, -1)
    addSegment('v', right, top, bottom, 1)
  }

  const outline: MergedBorderEdge[] = []
  const dividers: MergedBorderEdge[] = []

  const sortedLines = [...lines.values()].sort((a, b) =>
    a.axis !== b.axis ? a.axis.localeCompare(b.axis) : a.coord - b.coord,
  )

  for (const { axis, coord, segments } of sortedLines) {
    const stops = [...new Set(segments.flatMap(s => [s.start, s.end]))].sort((a, b) => a - b)
    const merged: Array<{ start: number; end: number; kind: 'outer' | 'divider' }> = []
    for (let i = 0; i < stops.length - 1; i++) {
      const start = stops[i]!
      const end = stops[i + 1]!
      let hasNeg = false
      let hasPos = false
      for (const seg of segments) {
        if (seg.start <= start && seg.end >= end) {
          if (seg.side === -1) hasNeg = true
          else hasPos = true
        }
      }
      if (!hasNeg && !hasPos) continue
      const kind: 'outer' | 'divider' = hasNeg && hasPos ? 'divider' : 'outer'
      const prev = merged.at(-1)
      if (prev && prev.end === start && prev.kind === kind) {
        prev.end = end
      } else {
        merged.push({ start, end, kind })
      }
    }

    for (const seg of merged) {
      const edge: MergedBorderEdge =
        axis === 'h'
          ? { x1: seg.start, y1: coord, x2: seg.end, y2: coord, kind: seg.kind, blockId }
          : { x1: coord, y1: seg.start, x2: coord, y2: seg.end, kind: seg.kind, blockId }
      if (seg.kind === 'outer') outline.push(edge)
      else dividers.push(edge)
    }
  }

  return { outline, dividers }
}

export function groupAndMergeCorporateBooths(
  input: RawDetectedBooth[],
  options: { gapTolerance?: number; snapTolerance?: number } = {},
): CorporateBoothDetectionResult {
  if (input.length === 0) {
    return {
      booths: [],
      blocks: [],
      outline: [],
      dividers: [],
      stats: {
        boothCount: 0,
        blockCount: 0,
        rawEdgeCount: 0,
        outerEdgeCount: 0,
        dividerEdgeCount: 0,
        totalMergedEdges: 0,
        savedPercent: 0,
      },
    }
  }

  const maxCoord = Math.max(...input.map(b => Math.max(b.rect.x + b.rect.width, b.rect.y + b.rect.height)))
  const gapTol = options.gapTolerance ?? Math.max(4, Math.min(12, Math.round(maxCoord * 0.002)))
  const snapTol = options.snapTolerance ?? Math.max(3, gapTol)

  // 1. Connected components (blocks separated by aisles)
  const n = input.length
  const parent = Array.from({ length: n }, (_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!
      i = parent[i]!
    }
    return i
  }
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[ra] = rb
  }

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (rectsNearOrTouching(input[i]!.rect, input[j]!.rect, gapTol)) {
        union(i, j)
      }
    }
  }

  const groups = new Map<number, number[]>()
  for (let i = 0; i < n; i++) {
    const root = find(i)
    const list = groups.get(root)
    if (list) list.push(i)
    else groups.set(root, [i])
  }

  const sortedGroups = [...groups.values()].sort((a, b) => {
    const minYA = Math.min(...a.map(i => input[i]!.rect.y))
    const minYB = Math.min(...b.map(i => input[i]!.rect.y))
    if (minYA !== minYB) return minYA - minYB
    const minXA = Math.min(...a.map(i => input[i]!.rect.x))
    const minXB = Math.min(...b.map(i => input[i]!.rect.x))
    return minXA - minXB
  })

  const allBooths: DetectedCorporateBooth[] = []
  const blocks: CorporateBoothBlock[] = []
  const allOutline: MergedBorderEdge[] = []
  const allDividers: MergedBorderEdge[] = []

  let blockSeq = 0
  let globalColorSeed = 0

  for (const indices of sortedGroups) {
    blockSeq++
    const blockId = `corp-block-${String(blockSeq).padStart(3, '0')}`
    const rawRects = indices.map(i => input[i]!.rect)

    // 2. Align edges within block
    const snapX = snapCoordinates(rawRects.map(r => [r.x, r.x + r.width]), snapTol)
    const snapY = snapCoordinates(rawRects.map(r => [r.y, r.y + r.height]), snapTol)

    const alignedRects: BoothRect[] = rawRects.map(r => {
      const x1 = snapX.get(r.x) ?? r.x
      const x2 = snapX.get(r.x + r.width) ?? (r.x + r.width)
      const y1 = snapY.get(r.y) ?? r.y
      const y2 = snapY.get(r.y + r.height) ?? (r.y + r.height)
      return {
        x: x1,
        y: y1,
        width: Math.max(1, x2 - x1),
        height: Math.max(1, y2 - y1),
      }
    })

    // 3. Greedy graph coloring so touching booths never share a color
    const m = indices.length
    const adj: number[][] = Array.from({ length: m }, () => [])
    for (let i = 0; i < m; i++) {
      for (let j = i + 1; j < m; j++) {
        if (rectsNearOrTouching(alignedRects[i]!, alignedRects[j]!, 1)) {
          adj[i]!.push(j)
          adj[j]!.push(i)
        }
      }
    }

    const colorIndices = new Array<number>(m).fill(-1)
    for (let i = 0; i < m; i++) {
      const used = new Set<number>()
      for (const nb of adj[i]!) {
        if (colorIndices[nb]! >= 0) used.add(colorIndices[nb]!)
      }
      let picked = -1
      for (let c = 0; c < BOOTH_PALETTE.length; c++) {
        const candidate = (globalColorSeed + c) % BOOTH_PALETTE.length
        if (!used.has(candidate)) {
          picked = candidate
          break
        }
      }
      if (picked < 0) picked = (globalColorSeed + i) % BOOTH_PALETTE.length
      colorIndices[i] = picked
      globalColorSeed = (picked + 1) % BOOTH_PALETTE.length
    }

    const boothIds: string[] = []
    for (let i = 0; i < m; i++) {
      const src = input[indices[i]!]!
      const id = src.boothId ?? `${blockId}-b${i + 1}`
      const colorIndex = colorIndices[i]!
      boothIds.push(id)
      const boothEntry: DetectedCorporateBooth = {
        id,
        label: src.label,
        blockId,
        rawRect: src.rect,
        rect: alignedRects[i]!,
        color: BOOTH_PALETTE[colorIndex]!,
        colorIndex,
      }
      if (src.boothId) boothEntry.boothId = src.boothId
      allBooths.push(boothEntry)
    }

    // 4. Merge outer border and internal divider segments
    const { outline, dividers } = mergeBlockEdges(alignedRects, blockId)
    allOutline.push(...outline)
    allDividers.push(...dividers)

    const minX = Math.min(...alignedRects.map(r => r.x))
    const minY = Math.min(...alignedRects.map(r => r.y))
    const maxX = Math.max(...alignedRects.map(r => r.x + r.width))
    const maxY = Math.max(...alignedRects.map(r => r.y + r.height))

    blocks.push({
      id: blockId,
      boothIds,
      bbox: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
      outline,
      dividers,
    })
  }

  const rawEdgeCount = allBooths.length * 4
  const outerEdgeCount = allOutline.length
  const dividerEdgeCount = allDividers.length
  const totalMergedEdges = outerEdgeCount + dividerEdgeCount
  const savedPercent = rawEdgeCount > 0 ? Math.max(0, Math.round((1 - totalMergedEdges / rawEdgeCount) * 100)) : 0

  return {
    booths: allBooths,
    blocks,
    outline: allOutline,
    dividers: allDividers,
    stats: {
      boothCount: allBooths.length,
      blockCount: blocks.length,
      rawEdgeCount,
      outerEdgeCount,
      dividerEdgeCount,
      totalMergedEdges,
      savedPercent,
    },
  }
}

export function detectCorporateBoothsFromCanvas(
  baseCanvas: HTMLCanvasElement,
  referenceBooths?: ReferenceBoothLabel[],
): CorporateBoothDetectionResult {
  const srcW = baseCanvas.width
  const srcH = baseCanvas.height
  if (srcW <= 2 || srcH <= 2) {
    return groupAndMergeCorporateBooths([])
  }

  let factor = 1
  if (srcW > 4800) factor = 4
  else if (srcW > 2400) factor = 2

  const workW = Math.round(srcW / factor)
  const workH = Math.round(srcH / factor)

  let ctx: CanvasRenderingContext2D | null
  if (factor === 1) {
    ctx = baseCanvas.getContext('2d', { willReadFrequently: true })
  } else {
    const temp = document.createElement('canvas')
    temp.width = workW
    temp.height = workH
    ctx = temp.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, workW, workH)
      ctx.drawImage(baseCanvas, 0, 0, workW, workH)
    }
  }

  if (!ctx) return groupAndMergeCorporateBooths([])
  const imageData = ctx.getImageData(0, 0, workW, workH).data
  const mask = new Uint8Array(workW * workH)
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    const r = imageData[p]!
    const g = imageData[p + 1]!
    const b = imageData[p + 2]!
    const a = imageData[p + 3]!
    if (a > 128 && r < 60 && g < 60 && b < 60) {
      mask[i] = 1
    }
  }

  const rawBooths = detectBoothRectanglesFromMask(mask, workW, workH, {
    scale: factor,
    minSize: factor === 1 ? 10 : 8,
    ...(referenceBooths ? { referenceBooths } : {}),
  })

  return groupAndMergeCorporateBooths(rawBooths)
}
