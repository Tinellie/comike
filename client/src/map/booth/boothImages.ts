import type { MapBoothImage, MapRectangle } from '../../booths/api'
import type { PreviewBooth, PreviewPage } from '../../preview/data'
import type { MapHall } from '../hall/halls'
import type { Point } from '../basemap/viewport'
import { locateBooths } from './boothLocations'
import { hallFacings } from './boothFacings'

interface ImageCell { bbox: MapRectangle; suffix: string; url: string | null }

export function mapBoothImageCells(halls: readonly MapHall[], rows: readonly MapBoothImage[]) {
  const cells = new Map<number, Map<string, ImageCell[]>>()
  const halvesByHall = new Map<number, Map<string, ImageCell[]>>()
  for (const hall of halls) {
    const halves = new Map<string, ImageCell[]>()
    for (const half of hall.page.halfBooths ?? []) {
      const entries = halves.get(half.boothId) ?? []
      entries.push({ bbox: half.bbox, suffix: half.suffix ?? '', url: null })
      halves.set(half.boothId, entries)
    }
    halvesByHall.set(hall.index, halves)
  }
  const knownHalls = new Set(halls.map(hall => hall.name))
  const locations = rows.filter(row => knownHalls.has(row.hallGroup))
  const assigned = new Set<MapRectangle>()
  let unmatched = 0
  for (const { location, match } of locateBooths(halls, locations)) {
    if (!match) { unmatched++; continue }
    let hallCells = cells.get(match.hallIndex)
    if (!hallCells) { hallCells = new Map(); cells.set(match.hallIndex, hallCells) }
    let halves = hallCells.get(match.booth.id)
    if (!halves) {
      halves = halvesByHall.get(match.hallIndex)?.get(match.booth.id)
      if (!halves && location.suffix === 'ab') {
        const b = match.bbox
        halves = ['a', 'b'].map((suffix, index) => ({
          suffix, url: null, bbox: { x: b.x + index * b.width / 2, y: b.y, width: b.width / 2, height: b.height },
        }))
      }
      if (!halves) throw new Error('摊位图片缺少半格几何')
      hallCells.set(match.booth.id, halves)
    }
    const targets = location.suffix === 'ab' ? halves : halves.filter(half => half.bbox === match.bbox)
    if (!targets.length) throw new Error('摊位图片缺少半格几何')
    for (const half of targets) {
      if (assigned.has(half.bbox)) throw new Error('摊位图片位置重复，请检查摊位数据')
      assigned.add(half.bbox)
      half.url = location.suffix === 'ab' && half.suffix === 'b'
        ? location.imageUrls[1] ?? location.imageUrls[0] ?? null : location.imageUrls[0] ?? null
    }
  }
  return { cells, unmatched }
}

export function imageCellSize(matrix: Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd'>, bbox: MapRectangle, pixelRatio: number) {
  const sx = Math.hypot(matrix.a, matrix.b), sy = Math.hypot(matrix.c, matrix.d)
  // Canvas transform rounding must not hide cells exactly at the CSS-pixel threshold.
  return { sx, sy, eligible: Math.min(bbox.width * sx, bbox.height * sy) / pixelRatio >= 24 - 1e-5 }
}

export function boothImageRotation(direction: Point | null | undefined) {
  return direction ? Math.atan2(direction.x, -direction.y) * 180 / Math.PI : 0
}

export function drawBoothImage(ctx: CanvasRenderingContext2D, image: HTMLImageElement, bbox: MapRectangle, rotation = 0) {
  const { sx, sy } = imageCellSize(ctx.getTransform(), bbox, 1)
  const paddingX = 1 / sx, paddingY = 1 / sy
  const width = Math.max(0, bbox.width - paddingX * 2), height = Math.max(0, bbox.height - paddingY * 2)
  const angle = rotation * Math.PI / 180
  const cosine = Math.abs(Math.cos(angle)), sine = Math.abs(Math.sin(angle))
  const scale = Math.min(
    width * sx / (image.naturalWidth * cosine + image.naturalHeight * sine),
    height * sy / (image.naturalWidth * sine + image.naturalHeight * cosine),
  )
  const drawnWidth = image.naturalWidth * scale, drawnHeight = image.naturalHeight * scale
  ctx.save()
  ctx.beginPath()
  ctx.rect(bbox.x, bbox.y, bbox.width, bbox.height)
  ctx.clip()
  ctx.translate(bbox.x + bbox.width / 2, bbox.y + bbox.height / 2)
  ctx.scale(1 / sx, 1 / sy)
  ctx.rotate(angle)
  ctx.drawImage(image, -drawnWidth / 2, -drawnHeight / 2, drawnWidth, drawnHeight)
  ctx.restore()
}

type ImageEntry = { image?: HTMLImageElement; controller?: AbortController }

export class BoothImages {
  private readonly rows: readonly MapBoothImage[]
  private readonly changed: () => void
  private readonly reportError: (message: string) => void
  private cells: ReturnType<typeof mapBoothImageCells>['cells'] = new Map()
  private readonly entries = new Map<string, ImageEntry>()
  private wanted = new Set<string>()
  private readonly drawnRectangles = new Map<number, MapRectangle[]>()
  private active = 0
  private disposed = false

  constructor(rows: readonly MapBoothImage[], changed: () => void, reportError: (message: string) => void) {
    this.rows = rows
    this.changed = changed
    this.reportError = reportError
  }

  setHalls(halls: readonly MapHall[]) {
    try {
      const mapped = mapBoothImageCells(halls, this.rows)
      this.cells = mapped.cells
      if (mapped.unmatched) {
        console.warn('Unmatched booth image positions:', mapped.unmatched)
        this.reportError(`${mapped.unmatched} 个摊位图片位置无法匹配地图`)
      }
    } catch (reason) {
      this.cells.clear()
      console.error('Booth image geometry failed:', reason)
      this.reportError(reason instanceof Error ? reason.message : '摊位图片位置匹配失败')
    }
  }

  beginFrame() { this.wanted = new Set(); this.drawnRectangles.clear() }

  imageRectangles(hall: MapHall): readonly MapRectangle[] { return this.drawnRectangles.get(hall.index) ?? [] }

  draw(
    ctx: CanvasRenderingContext2D, hall: MapHall, page: PreviewPage, pixelRatio: number,
    drawBackground?: (rectangles: readonly MapRectangle[]) => void,
  ): PreviewBooth[] {
    const numbers: PreviewBooth[] = []
    const images: { bbox: MapRectangle; image: HTMLImageElement; rotation: number }[] = []
    const matrix = ctx.getTransform(), inverse = matrix.inverse()
    const corners = [{ x: 0, y: 0 }, { x: ctx.canvas.width, y: 0 },
      { x: 0, y: ctx.canvas.height }, { x: ctx.canvas.width, y: ctx.canvas.height }]
      .map(point => inverse.transformPoint(point))
    const left = Math.min(...corners.map(point => point.x)), right = Math.max(...corners.map(point => point.x))
    const top = Math.min(...corners.map(point => point.y)), bottom = Math.max(...corners.map(point => point.y))
    for (const booth of page.booths) {
      const halves = this.cells.get(hall.index)?.get(booth.id)
      if (!halves?.length || halves.some(half => !imageCellSize(matrix, half.bbox, pixelRatio).eligible)) {
        numbers.push(booth)
        continue
      }
      const ready = halves.map(half => {
        const b = half.bbox
        if (!half.url || b.x > right || b.x + b.width < left || b.y > bottom || b.y + b.height < top) return null
        this.wanted.add(half.url)
        const entry = this.entries.get(half.url)
        if (entry) { this.entries.delete(half.url); this.entries.set(half.url, entry) }
        return entry?.image ?? null
      })
      if (!ready.some(Boolean)) { numbers.push(booth); continue }
      const rotation = boothImageRotation(hallFacings(hall).get(booth.id)?.direction)
      halves.forEach((half, index) => {
        const image = ready[index]
        if (image) images.push({ bbox: half.bbox, image, rotation })
        else numbers.push({ ...booth, bbox: half.bbox, number: `${booth.number ?? '?'}${half.suffix}` })
      })
    }
    const rectangles = images.map(({ bbox }) => bbox)
    this.drawnRectangles.set(hall.index, rectangles)
    if (rectangles.length) drawBackground?.(rectangles)
    for (const { bbox, image, rotation } of images) drawBoothImage(ctx, image, bbox, rotation)
    return numbers
  }

  endFrame() {
    if (this.disposed) return
    for (const url of this.wanted) {
      if (this.active >= 6) break
      if (this.entries.has(url)) continue
      const controller = new AbortController()
      const entry: ImageEntry = { controller }
      this.entries.set(url, entry)
      this.active++
      void this.load(url, entry, controller)
    }
    for (const [url, entry] of this.entries) {
      if (this.entries.size <= 128) break
      if (!this.wanted.has(url) && !entry.controller) {
        if (entry.image) entry.image.src = ''
        this.entries.delete(url)
      }
    }
  }

  private async load(url: string, entry: ImageEntry, controller: AbortController) {
    let objectUrl: string | undefined
    try {
      const response = await fetch(url, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) })
      if (!response.ok) throw new Error(`摊位图片加载失败（HTTP ${response.status}）`)
      objectUrl = URL.createObjectURL(await response.blob())
      const image = new Image()
      image.src = objectUrl
      await image.decode()
      if (!controller.signal.aborted) entry.image = image
    } catch (reason) {
      if (!controller.signal.aborted) {
        console.error('Booth image loading failed:', url, reason)
        this.reportError('部分摊位图片加载失败')
      }
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      delete entry.controller
      this.active--
      if (!this.disposed) { this.changed(); this.endFrame() }
    }
  }

  dispose() {
    this.disposed = true
    for (const entry of this.entries.values()) {
      entry.controller?.abort()
      if (entry.image) entry.image.src = ''
    }
    this.entries.clear()
    this.wanted.clear()
    this.drawnRectangles.clear()
  }
}
