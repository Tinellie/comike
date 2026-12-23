import type { CorporateMapBoothLabel, CorporateMapManifest, CorporateMapTile } from './types.js'

export const DEFAULT_CORPORATE_MAP_URL = 'https://classic-webcatalog.circle.ms/Map/Booth/c1'
export const DEFAULT_MAP_ID = 'c1'

export const MAX_GRID_DIMENSION = 64
const CONSECUTIVE_404_LIMIT = 2
const DOWNLOAD_CONCURRENCY = 8
const MAX_TRANSIENT_RETRIES = 2
const CANDIDATE_ZOOMS = [200, 150, 120, 100, 80, 75, 70, 60, 50, 40, 30]

export interface ParsedTileUrl {
  origin: string
  container: string
  edition: string | null
  zoom: number
  mapSlug: string
  coordA: number
  coordB: number
  ext: 'png' | 'jpg' | 'webp'
  search: string
  isContainerSas: boolean
}

export interface TileSample {
  coordA: number
  coordB: number
  left: number
  top: number
}

export interface FetchedTile {
  col: number
  row: number
  coordA: number
  coordB: number
  width: number
  height: number
  ext: 'png' | 'jpg' | 'webp'
  buffer: Buffer
  overlayBuffer?: Buffer
  overlayExt?: 'png' | 'jpg' | 'webp'
}

export type FetchLike = typeof fetch

export function extractCssBackgroundUrl(cssValue: string): string | null {
  const trimmed = cssValue.trim()
  const match = /^url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)$/i.exec(trimmed)
  if (!match) return null
  const value = (match[1] ?? match[2] ?? match[3] ?? '').trim()
  return value || null
}

function normalizeExt(raw: string): 'png' | 'jpg' | 'webp' {
  const lower = raw.toLowerCase()
  if (lower === 'jpeg' || lower === 'jpg') return 'jpg'
  if (lower === 'webp') return 'webp'
  return 'png'
}

export function parseTileUrl(raw: string): ParsedTileUrl | null {
  const candidate = extractCssBackgroundUrl(raw) ?? raw.trim()
  if (!candidate) return null
  let url: URL
  try {
    url = new URL(candidate)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  const host = url.hostname.toLowerCase()
  const allowedHost = host === 'classic-webcatalog.circle.ms' || /^[a-z0-9-]+\.blob\.core\.windows\.net$/i.test(host)
  if (!allowedHost) return null

  const pathMatch = /^\/([^/]+)\/(\d+)\/([^/]+)\/(\d+)-(\d+)\.(png|jpe?g|webp)$/i.exec(url.pathname)
  if (!pathMatch) return null

  const container = pathMatch[1]!
  const zoom = Number(pathMatch[2])
  const mapSlug = pathMatch[3]!
  const coordA = Number(pathMatch[4])
  const coordB = Number(pathMatch[5])
  if (!Number.isSafeInteger(zoom) || !Number.isSafeInteger(coordA) || !Number.isSafeInteger(coordB)) return null

  const edition = container.match(/^(c\d+)/i)?.[1]?.toLowerCase() ?? null
  return {
    origin: url.origin,
    container,
    edition,
    zoom,
    mapSlug,
    coordA,
    coordB,
    ext: normalizeExt(pathMatch[6]!),
    search: url.search,
    isContainerSas: url.searchParams.get('sr') === 'c',
  }
}

export function buildTileUrl(template: ParsedTileUrl, zoom: number, coordA: number, coordB: number): string {
  const ext = template.ext === 'jpg' ? 'jpg' : template.ext
  return `${template.origin}/${template.container}/${zoom}/${template.mapSlug}/${coordA}-${coordB}.${ext}${template.search}`
}

export function inferAxisOrder(samples: TileSample[]): 'col-row' | 'row-col' {
  let colRowVotes = 0
  let rowColVotes = 0
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) {
      const a = samples[i]!
      const b = samples[j]!
      const dA = Math.abs(b.coordA - a.coordA)
      const dB = Math.abs(b.coordB - a.coordB)
      const dX = Math.abs(b.left - a.left)
      const dY = Math.abs(b.top - a.top)
      if (dA > 0 && dB === 0) {
        if (dX > dY) colRowVotes++
        else if (dY > dX) rowColVotes++
      } else if (dB > 0 && dA === 0) {
        if (dY > dX) colRowVotes++
        else if (dX > dY) rowColVotes++
      }
    }
  }
  return rowColVotes > colRowVotes ? 'row-col' : 'col-row'
}

export function inferTileStep(
  samples: TileSample[],
  axisOrder: 'col-row' | 'row-col',
  tileWidth: number,
  tileHeight: number,
): { stepX: number; stepY: number } {
  const stepXs: number[] = []
  const stepYs: number[] = []
  for (let i = 0; i < samples.length; i++) {
    for (let j = i + 1; j < samples.length; j++) {
      const a = samples[i]!
      const b = samples[j]!
      const colA = axisOrder === 'col-row' ? a.coordA : a.coordB
      const rowA = axisOrder === 'col-row' ? a.coordB : a.coordA
      const colB = axisOrder === 'col-row' ? b.coordA : b.coordB
      const rowB = axisOrder === 'col-row' ? b.coordB : b.coordA
      const dCol = Math.abs(colB - colA)
      const dRow = Math.abs(rowB - rowA)
      if (dCol === 1 && dRow === 0) {
        const dx = Math.abs(b.left - a.left)
        if (dx > 0) stepXs.push(Math.round(dx))
      } else if (dRow === 1 && dCol === 0) {
        const dy = Math.abs(b.top - a.top)
        if (dy > 0) stepYs.push(Math.round(dy))
      }
    }
  }
  const fallbackX = tileWidth === 513 ? 512 : tileWidth
  const fallbackY = tileHeight === 513 ? 512 : tileHeight
  const pickMode = (values: number[], fallback: number): number => {
    if (values.length === 0) return fallback
    const counts = new Map<number, number>()
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
    let best = fallback
    let bestCount = 0
    for (const [val, count] of counts) {
      if (count > bestCount) {
        best = val
        bestCount = count
      }
    }
    return best
  }
  return { stepX: pickMode(stepXs, fallbackX), stepY: pickMode(stepYs, fallbackY) }
}

export function parseImageDimensions(buffer: Buffer): { width: number; height: number; ext: 'png' | 'jpg' | 'webp' } {
  // PNG: 8-byte signature + IHDR chunk
  if (
    buffer.length >= 24 &&
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    buffer.subarray(12, 16).toString('ascii') === 'IHDR'
  ) {
    const width = buffer.readUInt32BE(16)
    const height = buffer.readUInt32BE(20)
    if (width > 0 && height > 0) return { width, height, ext: 'png' }
    throw new Error('PNG 尺寸无效')
  }

  // WebP: RIFF....WEBP + VP8 / VP8L / VP8X
  if (
    buffer.length >= 30 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    const chunk = buffer.subarray(12, 16).toString('ascii')
    if (chunk === 'VP8X' && buffer.length >= 30) {
      const width = 1 + buffer.readUIntLE(24, 3)
      const height = 1 + buffer.readUIntLE(27, 3)
      return { width, height, ext: 'webp' }
    }
    if (chunk === 'VP8L' && buffer.length >= 25) {
      const bits = buffer.readUInt32LE(21)
      const width = (bits & 0x3fff) + 1
      const height = ((bits >> 14) & 0x3fff) + 1
      return { width, height, ext: 'webp' }
    }
    if (chunk === 'VP8 ' && buffer.length >= 30) {
      const width = buffer.readUInt16LE(26) & 0x3fff
      const height = buffer.readUInt16LE(28) & 0x3fff
      if (width > 0 && height > 0) return { width, height, ext: 'webp' }
    }
    throw new Error('无法解析 WebP 尺寸')
  }

  // JPEG: SOI (FF D8) + SOF0/SOF2 marker
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2
    while (offset + 8 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset++
        continue
      }
      while (offset < buffer.length && buffer[offset] === 0xff) offset++
      if (offset >= buffer.length) break
      const marker = buffer[offset++]!
      if (marker === 0xd9 || marker === 0xda) break
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
      if (offset + 2 > buffer.length) break
      const segmentLength = buffer.readUInt16BE(offset)
      if (segmentLength < 2 || offset + segmentLength > buffer.length) break
      if (marker === 0xc0 || marker === 0xc2) {
        if (segmentLength >= 7) {
          const height = buffer.readUInt16BE(offset + 3)
          const width = buffer.readUInt16BE(offset + 5)
          if (width > 0 && height > 0) return { width, height, ext: 'jpg' }
        }
      }
      offset += segmentLength
    }
    throw new Error('无法解析 JPEG 尺寸')
  }

  throw new Error('响应内容不是有效的 PNG/JPEG/WebP 图片')
}

async function fetchTileBuffer(
  url: string,
  fetchImpl: FetchLike,
  signal: AbortSignal,
  cookieHeader?: string,
): Promise<{ width: number; height: number; ext: 'png' | 'jpg' | 'webp'; buffer: Buffer } | null> {
  const headers: Record<string, string> = {}
  if (cookieHeader && new URL(url).hostname === 'classic-webcatalog.circle.ms') {
    headers.Cookie = cookieHeader
  }
  for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
    signal.throwIfAborted()
    try {
      const response = await fetchImpl(url, {
        redirect: 'follow',
        headers,
        signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
      })
      if (response.status === 404) {
        await response.body?.cancel()
        return null
      }
      if (!response.ok) {
        await response.body?.cancel()
        if (attempt < MAX_TRANSIENT_RETRIES && response.status >= 500) {
          continue
        }
        throw new Error(`图格下载失败（HTTP ${response.status}）：${url}`)
      }
      const arrayBuffer = await response.arrayBuffer()
      const buffer = Buffer.from(arrayBuffer)
      const info = parseImageDimensions(buffer)
      return { ...info, buffer }
    } catch (error) {
      if (signal.aborted) throw error
      if (attempt < MAX_TRANSIENT_RETRIES && error instanceof Error && !error.message.startsWith('图格下载失败')) {
        continue
      }
      throw error
    }
  }
  return null
}

export async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return
  let nextIndex = 0
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = nextIndex++
      if (index >= items.length) return
      await worker(items[index]!)
    }
  })
  await Promise.all(runners)
}

export interface DiscoverAndFetchOptions {
  template: ParsedTileUrl
  overlayTemplate?: ParsedTileUrl | undefined
  axisOrder: 'col-row' | 'row-col'
  zoomMode: 'highest' | 'page'
  hintCols?: number
  hintRows?: number
  fetchImpl?: FetchLike
  signal: AbortSignal
  cookieHeader?: string
  onProgress?: (downloaded: number, total: number, action: string) => void
}

export interface DiscoverAndFetchResult {
  zoom: number
  availableZooms: number[]
  cols: number
  rows: number
  tiles: FetchedTile[]
}

export async function discoverAndFetchGrid(options: DiscoverAndFetchOptions): Promise<DiscoverAndFetchResult> {
  const {
    template,
    axisOrder,
    zoomMode,
    hintCols = 0,
    hintRows = 0,
    fetchImpl = fetch,
    signal,
    cookieHeader,
    onProgress,
  } = options

  const toCoords = (col: number, row: number): [number, number] =>
    axisOrder === 'col-row' ? [col, row] : [row, col]

  // 1. Determine zoom level
  const availableZooms: number[] = []
  let selectedZoom = template.zoom

  if (zoomMode === 'highest' && template.isContainerSas) {
    const candidates = [...new Set([...CANDIDATE_ZOOMS, template.zoom])].sort((a, b) => b - a)
    for (const zoom of candidates) {
      signal.throwIfAborted()
      onProgress?.(0, 0, `探测缩放级别 ${zoom}%…`)
      const probeZero = await fetchTileBuffer(buildTileUrl(template, zoom, 0, 0), fetchImpl, signal, cookieHeader)
      if (probeZero) {
        availableZooms.push(zoom)
        continue
      }
      if (template.coordA !== 0 || template.coordB !== 0) {
        const probeSample = await fetchTileBuffer(
          buildTileUrl(template, zoom, template.coordA, template.coordB),
          fetchImpl,
          signal,
          cookieHeader,
        )
        if (probeSample) availableZooms.push(zoom)
      }
    }
    if (availableZooms.length > 0) {
      selectedZoom = Math.max(...availableZooms)
    } else {
      availableZooms.push(template.zoom)
    }
  } else {
    availableZooms.push(template.zoom)
  }

  const fetchedMap = new Map<string, FetchedTile>()
  const missingSet = new Set<string>()
  const getKey = (col: number, row: number) => `${col}:${row}`

  const ensureTile = async (col: number, row: number): Promise<FetchedTile | null> => {
    const key = getKey(col, row)
    const existing = fetchedMap.get(key)
    if (existing) return existing
    if (missingSet.has(key)) return null
    const [coordA, coordB] = toCoords(col, row)
    const result = await fetchTileBuffer(
      buildTileUrl(template, selectedZoom, coordA, coordB),
      fetchImpl,
      signal,
      cookieHeader,
    )
    if (!result) {
      missingSet.add(key)
      return null
    }
    const tile: FetchedTile = { col, row, coordA, coordB, ...result }
    fetchedMap.set(key, tile)
    return tile
  }

  // 2. Discover cols along row 0
  onProgress?.(0, 0, `探测地图列数（缩放 ${selectedZoom}%）…`)
  let maxColFound = -1
  let consecutiveMisses = 0
  for (let col = 0; col < MAX_GRID_DIMENSION; col++) {
    signal.throwIfAborted()
    const tile = await ensureTile(col, 0)
    if (tile) {
      maxColFound = col
      consecutiveMisses = 0
    } else {
      consecutiveMisses++
      if (col >= hintCols && consecutiveMisses >= CONSECUTIVE_404_LIMIT) break
    }
  }

  // 3. Discover rows along col 0
  onProgress?.(fetchedMap.size, 0, `探测地图行数（缩放 ${selectedZoom}%）…`)
  let maxRowFound = -1
  consecutiveMisses = 0
  for (let row = 0; row < MAX_GRID_DIMENSION; row++) {
    signal.throwIfAborted()
    const tile = await ensureTile(0, row)
    if (tile) {
      maxRowFound = row
      consecutiveMisses = 0
    } else {
      consecutiveMisses++
      if (row >= hintRows && consecutiveMisses >= CONSECUTIVE_404_LIMIT) break
    }
  }

  if (maxColFound < 0 && maxRowFound < 0) {
    const [fallbackCol, fallbackRow] = axisOrder === 'col-row'
      ? [template.coordA, template.coordB]
      : [template.coordB, template.coordA]
    const fallbackTile = await ensureTile(fallbackCol, fallbackRow)
    if (!fallbackTile) {
      throw new Error(`未能在缩放 ${selectedZoom}% 下找到任何地图图格`)
    }
    maxColFound = fallbackCol
    maxRowFound = fallbackRow
  }

  let cols = Math.max(maxColFound + 1, 1)
  let rows = Math.max(maxRowFound + 1, 1)

  // 4. Download remaining base tiles in [0..cols-1] x [0..rows-1]
  const pending: Array<{ col: number; row: number }> = []
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const key = getKey(col, row)
      if (!fetchedMap.has(key) && !missingSet.has(key)) pending.push({ col, row })
    }
  }
  const initialTotal = cols * rows
  onProgress?.(fetchedMap.size, initialTotal, `正在下载底图图格 ${fetchedMap.size}/${initialTotal}（缩放 ${selectedZoom}%）…`)

  await runWithConcurrency(pending, DOWNLOAD_CONCURRENCY, async ({ col, row }) => {
    await ensureTile(col, row)
    const total = Math.max(initialTotal, fetchedMap.size)
    onProgress?.(fetchedMap.size, total, `正在下载底图图格 ${fetchedMap.size}/${total}（缩放 ${selectedZoom}%）…`)
  })

  // 5. Border expansion: if any tile on the right/bottom edge exists, probe further
  let expanded = true
  while (expanded && cols < MAX_GRID_DIMENSION) {
    expanded = false
    const hasRightEdge = [...fetchedMap.values()].some(t => t.col === cols - 1)
    if (!hasRightEdge) break
    const colToProbe = cols
    const probeTasks = Array.from({ length: rows }, (_, row) => ({ col: colToProbe, row }))
    let foundAny = false
    await runWithConcurrency(probeTasks, DOWNLOAD_CONCURRENCY, async ({ col, row }) => {
      const tile = await ensureTile(col, row)
      if (tile) foundAny = true
    })
    if (foundAny) {
      cols++
      expanded = true
    }
  }

  expanded = true
  while (expanded && rows < MAX_GRID_DIMENSION) {
    expanded = false
    const hasBottomEdge = [...fetchedMap.values()].some(t => t.row === rows - 1)
    if (!hasBottomEdge) break
    const rowToProbe = rows
    const probeTasks = Array.from({ length: cols }, (_, col) => ({ col, row: rowToProbe }))
    let foundAny = false
    await runWithConcurrency(probeTasks, DOWNLOAD_CONCURRENCY, async ({ col, row }) => {
      const tile = await ensureTile(col, row)
      if (tile) foundAny = true
    })
    if (foundAny) {
      rows++
      expanded = true
    }
  }

  const tiles = [...fetchedMap.values()].sort((a, b) => a.row - b.row || a.col - b.col)
  if (tiles.length === 0) {
    throw new Error('未能下载到任何有效的地图图格')
  }

  // 6. Probe and download overlay layer (booth numbers and details)
  const overlayTemplate: ParsedTileUrl | null = options.overlayTemplate
    ?? (template.isContainerSas && !template.mapSlug.startsWith('overlay-')
      ? { ...template, mapSlug: `overlay-${template.mapSlug}` }
      : null)

  if (overlayTemplate) {
    signal.throwIfAborted()
    const firstTile = tiles[0]!
    const probeOverlay = await fetchTileBuffer(
      buildTileUrl(overlayTemplate, selectedZoom, firstTile.coordA, firstTile.coordB),
      fetchImpl,
      signal,
      cookieHeader,
    )
    if (probeOverlay) {
      firstTile.overlayBuffer = probeOverlay.buffer
      firstTile.overlayExt = probeOverlay.ext
      let overlayDone = 1
      const totalTiles = tiles.length
      onProgress?.(
        totalTiles + overlayDone,
        totalTiles * 2,
        `正在下载编号叠加层 ${overlayDone}/${totalTiles}（缩放 ${selectedZoom}%）…`,
      )
      await runWithConcurrency(tiles.slice(1), DOWNLOAD_CONCURRENCY, async tile => {
        const fetched = await fetchTileBuffer(
          buildTileUrl(overlayTemplate, selectedZoom, tile.coordA, tile.coordB),
          fetchImpl,
          signal,
          cookieHeader,
        )
        if (fetched) {
          tile.overlayBuffer = fetched.buffer
          tile.overlayExt = fetched.ext
        }
        overlayDone++
        onProgress?.(
          totalTiles + overlayDone,
          totalTiles * 2,
          `正在下载编号叠加层 ${overlayDone}/${totalTiles}（缩放 ${selectedZoom}%）…`,
        )
      })
    }
  }

  const finalCols = Math.max(...tiles.map(t => t.col)) + 1
  const finalRows = Math.max(...tiles.map(t => t.row)) + 1

  return {
    zoom: selectedZoom,
    availableZooms,
    cols: finalCols,
    rows: finalRows,
    tiles,
  }
}

export function parseBoothPositions(
  payload: unknown,
  targetScale: number,
  areaName?: string,
): CorporateMapBoothLabel[] {
  if (!payload || typeof payload !== 'object' || !('boothList' in payload)) return []
  const list = (payload as { boothList?: unknown }).boothList
  if (!Array.isArray(list)) return []
  const normalizedArea = areaName?.toLowerCase()
  const byId = new Map<string, CorporateMapBoothLabel>()
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const scale = Number(rec.Scale)
    if (scale !== targetScale) continue
    const itemArea = typeof rec.AreaName === 'string' ? rec.AreaName : undefined
    if (normalizedArea && itemArea && itemArea.toLowerCase() !== normalizedArea) continue
    const x1 = Number(rec.X1)
    const y1 = Number(rec.Y1)
    const x2 = Number(rec.X2)
    const y2 = Number(rec.Y2)
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) continue
    if (x2 <= x1 || y2 <= y1) continue
    const id = rec.Id === undefined || rec.Id === null ? '' : String(rec.Id).trim()
    const label = rec.Number === undefined || rec.Number === null ? '' : String(rec.Number).trim()
    if (!id || !label || byId.has(id)) continue
    const entry: CorporateMapBoothLabel = {
      id,
      label,
      x: x1,
      y: y1,
      width: x2 - x1,
      height: y2 - y1,
    }
    if (itemArea) entry.areaName = itemArea
    byId.set(id, entry)
  }
  return [...byId.values()].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id))
}

export function assembleManifest(params: {
  mapId: string
  sourceUrl: string
  edition: string | null
  zoom: number
  availableZooms: number[]
  tiles: FetchedTile[]
  booths?: CorporateMapBoothLabel[]
  tileStepX?: number
  tileStepY?: number
  contentWidth?: number
  contentHeight?: number
  crawledAt?: string
}): CorporateMapManifest {
  const {
    mapId,
    sourceUrl,
    edition,
    zoom,
    availableZooms,
    tiles,
    booths = [],
    tileStepX,
    tileStepY,
    contentWidth,
    contentHeight,
    crawledAt = new Date().toISOString(),
  } = params
  if (tiles.length === 0) throw new Error('无法生成空地图清单')

  const sorted = [...tiles].sort((a, b) => a.row - b.row || a.col - b.col)
  const originTile = sorted.find(t => t.col === 0 && t.row === 0)
  const tileWidth = originTile?.width ?? Math.max(...sorted.map(t => t.width))
  const tileHeight = originTile?.height ?? Math.max(...sorted.map(t => t.height))

  const stepX = tileStepX && tileStepX > 0 ? tileStepX : (tileWidth === 513 ? 512 : tileWidth)
  const stepY = tileStepY && tileStepY > 0 ? tileStepY : (tileHeight === 513 ? 512 : tileHeight)

  const cols = Math.max(...sorted.map(t => t.col)) + 1
  const rows = Math.max(...sorted.map(t => t.row)) + 1

  const manifestTiles: CorporateMapTile[] = sorted.map(t => {
    const entry: CorporateMapTile = {
      col: t.col,
      row: t.row,
      x: t.col * stepX,
      y: t.row * stepY,
      width: t.width,
      height: t.height,
      file: `${t.col}-${t.row}.${t.ext}`,
    }
    if (t.overlayBuffer) {
      entry.overlayFile = `overlay-${t.col}-${t.row}.${t.overlayExt ?? t.ext}`
    }
    return entry
  })

  const maxRight = Math.max(...manifestTiles.map(t => t.x + t.width))
  const maxBottom = Math.max(...manifestTiles.map(t => t.y + t.height))
  const totalWidth = contentWidth && contentWidth > 0 ? Math.min(contentWidth, maxRight) : maxRight
  const totalHeight = contentHeight && contentHeight > 0 ? Math.min(contentHeight, maxBottom) : maxBottom
  const hasOverlay = manifestTiles.some(t => Boolean(t.overlayFile))

  return {
    schemaVersion: 1,
    mapId,
    sourceUrl,
    edition,
    zoom,
    availableZooms,
    crawledAt,
    tileWidth,
    tileHeight,
    tileStepX: stepX,
    tileStepY: stepY,
    hasOverlay,
    cols,
    rows,
    totalWidth,
    totalHeight,
    tileCount: manifestTiles.length,
    boothCount: booths.length,
    tiles: manifestTiles,
    booths,
  }
}

export async function fetchSpecificTileUrls(options: {
  entries: Array<{ url: string; parsed: ParsedTileUrl }>
  axisOrder: 'col-row' | 'row-col'
  fetchImpl?: FetchLike
  signal: AbortSignal
  cookieHeader?: string
  onProgress?: (downloaded: number, total: number, action: string) => void
}): Promise<{ zoom: number; availableZooms: number[]; cols: number; rows: number; tiles: FetchedTile[] }> {
  const { entries, axisOrder, fetchImpl = fetch, signal, cookieHeader, onProgress } = options
  if (entries.length === 0) throw new Error('未发现任何图格 URL')
  const zoom = Math.max(...entries.map(e => e.parsed.zoom))
  const deduped = new Map<string, { url: string; parsed: ParsedTileUrl; col: number; row: number }>()
  for (const entry of entries) {
    if (entry.parsed.zoom !== zoom || entry.parsed.mapSlug.startsWith('overlay-')) continue
    const col = axisOrder === 'col-row' ? entry.parsed.coordA : entry.parsed.coordB
    const row = axisOrder === 'col-row' ? entry.parsed.coordB : entry.parsed.coordA
    const key = `${col}:${row}`
    if (!deduped.has(key)) deduped.set(key, { ...entry, col, row })
  }
  const items = [...deduped.values()]
  const tiles: FetchedTile[] = []
  let done = 0
  onProgress?.(0, items.length, `正在下载图格 0/${items.length}…`)
  await runWithConcurrency(items, DOWNLOAD_CONCURRENCY, async item => {
    const fetched = await fetchTileBuffer(item.url, fetchImpl, signal, cookieHeader)
    done++
    if (fetched) {
      tiles.push({
        col: item.col,
        row: item.row,
        coordA: item.parsed.coordA,
        coordB: item.parsed.coordB,
        ...fetched,
      })
    }
    onProgress?.(done, items.length, `正在下载图格 ${done}/${items.length}…`)
  })
  if (tiles.length === 0) throw new Error('未能下载到任何有效的地图图格')
  tiles.sort((a, b) => a.row - b.row || a.col - b.col)
  return {
    zoom,
    availableZooms: [zoom],
    cols: Math.max(...tiles.map(t => t.col)) + 1,
    rows: Math.max(...tiles.map(t => t.row)) + 1,
    tiles,
  }
}
