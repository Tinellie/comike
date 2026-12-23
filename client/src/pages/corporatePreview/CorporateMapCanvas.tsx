import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  LinearProgress,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { detectCorporateBoothsFromCanvas } from './boothDetection'
import type { CorporateBoothDetectionResult } from './boothDetection'

export interface CorporateMapTile {
  col: number
  row: number
  x: number
  y: number
  width: number
  height: number
  file: string
  overlayFile?: string
}

export interface CorporateMapBoothLabel {
  id: string
  label: string
  x: number
  y: number
  width: number
  height: number
  areaName?: string
}

export interface CorporateMapManifest {
  schemaVersion: 1
  mapId: string
  sourceUrl: string
  edition: string | null
  zoom: number
  availableZooms: number[]
  crawledAt: string
  tileWidth: number
  tileHeight: number
  tileStepX?: number
  tileStepY?: number
  hasOverlay?: boolean
  cols: number
  rows: number
  totalWidth: number
  totalHeight: number
  tileCount: number
  boothCount?: number
  tiles: CorporateMapTile[]
  booths?: CorporateMapBoothLabel[]
}

function drawDetectedBooths(
  ctx: CanvasRenderingContext2D,
  detection: CorporateBoothDetectionResult,
  scale: number,
) {
  ctx.save()

  // 1. Fill each aligned booth rectangle with its distinct translucent color
  for (const booth of detection.booths) {
    ctx.fillStyle = booth.color
    ctx.fillRect(
      booth.rect.x * scale,
      booth.rect.y * scale,
      booth.rect.width * scale,
      booth.rect.height * scale,
    )
  }

  // 2. Batch-draw internal dividers in a single stroke call
  if (detection.dividers.length > 0) {
    ctx.beginPath()
    for (const edge of detection.dividers) {
      ctx.moveTo(edge.x1 * scale, edge.y1 * scale)
      ctx.lineTo(edge.x2 * scale, edge.y2 * scale)
    }
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.72)'
    ctx.lineWidth = Math.max(1, scale * 1.2)
    ctx.lineCap = 'square'
    ctx.stroke()
  }

  // 3. Batch-draw merged outer borders in a single stroke call
  if (detection.outline.length > 0) {
    ctx.beginPath()
    for (const edge of detection.outline) {
      ctx.moveTo(edge.x1 * scale, edge.y1 * scale)
      ctx.lineTo(edge.x2 * scale, edge.y2 * scale)
    }
    ctx.strokeStyle = '#0f172a'
    ctx.lineWidth = Math.max(1.8, scale * 2.4)
    ctx.lineCap = 'square'
    ctx.stroke()
  }

  ctx.restore()
}

function drawBoothLabels(
  ctx: CanvasRenderingContext2D,
  booths: Array<{ label: string; x: number; y: number; width: number; height: number }>,
  scale: number,
  drawOutline: boolean,
) {
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  for (const booth of booths) {
    const x = booth.x * scale
    const y = booth.y * scale
    const w = booth.width * scale
    const h = booth.height * scale
    if (drawOutline) {
      ctx.strokeStyle = 'rgba(211, 47, 47, 0.55)'
      ctx.lineWidth = Math.max(1, scale)
      ctx.strokeRect(x, y, w, h)
    }
    const fontSize = Math.max(9, Math.min(36, Math.round(Math.min(w, h) * 0.42)))
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, sans-serif`
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)'
    ctx.lineWidth = Math.max(2, fontSize * 0.22)
    ctx.strokeText(booth.label, x + w / 2, y + h / 2)
    ctx.fillStyle = '#0f172a'
    ctx.fillText(booth.label, x + w / 2, y + h / 2)
  }
  ctx.restore()
}

function drawHoveredBooth(
  ctx: CanvasRenderingContext2D,
  booth: { label: string; x: number; y: number; width: number; height: number },
  blockOutline: CorporateBoothDetectionResult['outline'] | null,
  scale: number,
) {
  ctx.save()

  // Highlight parent block's merged outer border subtly
  if (blockOutline && blockOutline.length > 0) {
    ctx.beginPath()
    for (const edge of blockOutline) {
      ctx.moveTo(edge.x1 * scale, edge.y1 * scale)
      ctx.lineTo(edge.x2 * scale, edge.y2 * scale)
    }
    ctx.strokeStyle = 'rgba(37, 99, 235, 0.7)'
    ctx.lineWidth = Math.max(2.5, scale * 3.5)
    ctx.lineCap = 'square'
    ctx.stroke()
  }

  const x = booth.x * scale
  const y = booth.y * scale
  const w = booth.width * scale
  const h = booth.height * scale

  // Bright highlight fill
  ctx.fillStyle = 'rgba(255, 213, 79, 0.48)'
  ctx.fillRect(x, y, w, h)

  // White inner halo + bold blue outer border for sharp contrast on any color
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)'
  ctx.lineWidth = Math.max(4, scale * 5)
  ctx.strokeRect(x, y, w, h)

  ctx.strokeStyle = '#2563eb'
  ctx.lineWidth = Math.max(2, scale * 2.5)
  ctx.strokeRect(x, y, w, h)

  // Crisp label on top
  const fontSize = Math.max(10, Math.min(38, Math.round(Math.min(w, h) * 0.44)))
  ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)'
  ctx.lineWidth = Math.max(2.5, fontSize * 0.24)
  ctx.strokeText(booth.label, x + w / 2, y + h / 2)
  ctx.fillStyle = '#1e3a8a'
  ctx.fillText(booth.label, x + w / 2, y + h / 2)

  ctx.restore()
}

type ZoomOption = 'fit' | 0.25 | 0.5 | 0.75 | 1 | 1.5 | 2
const MAX_CANVAS_SIDE = 16384

export default function CorporateMapCanvas({ manifest }: { manifest: CorporateMapManifest }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const baseStitchedRef = useRef<HTMLCanvasElement | null>(null)
  const overlayStitchedRef = useRef<HTMLCanvasElement | null>(null)
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; scrollLeft: number; scrollTop: number }>({
    active: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  })

  const [zoom, setZoom] = useState<ZoomOption>('fit')
  const [showGrid, setShowGrid] = useState(false)
  const [showBaseMap, setShowBaseMap] = useState(true)
  const [showOverlay, setShowOverlay] = useState(true)
  const [showDetectedBooths, setShowDetectedBooths] = useState(true)
  const [showBoothLabels, setShowBoothLabels] = useState(true)
  const [hoveredBoothId, setHoveredBoothId] = useState<string | null>(null)
  const [detection, setDetection] = useState<CorporateBoothDetectionResult | null>(null)
  const [loadedCount, setLoadedCount] = useState(0)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [availableWidth, setAvailableWidth] = useState(0)
  const [exporting, setExporting] = useState(false)

  const booths = manifest.booths ?? []
  const overlayFilesCount = manifest.tiles.filter(t => Boolean(t.overlayFile)).length
  const totalDownloads = manifest.tiles.length + overlayFilesCount

  const scale = useMemo(() => {
    if (zoom === 'fit') {
      return availableWidth > 0 ? Math.max(0.05, Math.min(1, availableWidth / manifest.totalWidth)) : 1
    }
    return zoom
  }, [zoom, availableWidth, manifest.totalWidth])

  const hoveredBooth = useMemo(() => {
    if (!hoveredBoothId) return null
    if (showDetectedBooths && detection) {
      const found = detection.booths.find(b => b.id === hoveredBoothId)
      if (found) {
        return {
          id: found.id,
          label: found.label,
          boothId: found.boothId,
          blockId: found.blockId,
          x: found.rect.x,
          y: found.rect.y,
          width: found.rect.width,
          height: found.rect.height,
        }
      }
    }
    const fallback = (manifest.booths ?? []).find(b => b.id === hoveredBoothId)
    if (!fallback) return null
    return {
      id: fallback.id,
      label: fallback.label,
      boothId: fallback.id,
      blockId: undefined as string | undefined,
      x: fallback.x,
      y: fallback.y,
      width: fallback.width,
      height: fallback.height,
    }
  }, [hoveredBoothId, showDetectedBooths, detection, manifest.booths])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setAvailableWidth(Math.floor(entry.contentRect.width))
    })
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    baseStitchedRef.current = null
    overlayStitchedRef.current = null

    const baseCanvas = document.createElement('canvas')
    baseCanvas.width = manifest.totalWidth
    baseCanvas.height = manifest.totalHeight
    const baseCtx = baseCanvas.getContext('2d', { willReadFrequently: true })
    if (!baseCtx) {
      queueMicrotask(() => {
        if (active) setError('浏览器无法创建 Canvas 2D 上下文')
      })
      return
    }
    baseCtx.fillStyle = '#ffffff'
    baseCtx.fillRect(0, 0, baseCanvas.width, baseCanvas.height)

    const overlayCanvas = overlayFilesCount > 0 ? document.createElement('canvas') : null
    if (overlayCanvas) {
      overlayCanvas.width = manifest.totalWidth
      overlayCanvas.height = manifest.totalHeight
    }
    const overlayCtx = overlayCanvas?.getContext('2d') ?? null

    const version = encodeURIComponent(manifest.crawledAt)
    let done = 0
    const concurrency = 8

    async function drawTileFile(file: string, ctx: CanvasRenderingContext2D, tile: CorporateMapTile, optional = false) {
      const response = await fetch(`/api/corporate-map/tiles/${file}?v=${version}`, {
        signal: controller.signal,
        cache: 'no-store',
      })
      if (!response.ok) {
        if (optional && response.status === 404) {
          done++
          if (active) setLoadedCount(done)
          return
        }
        throw new Error(`图格 ${file} 加载失败（HTTP ${response.status}）`)
      }
      const blob = await response.blob()
      if (!active) return
      const objectUrl = URL.createObjectURL(blob)
      try {
        const img = new Image()
        img.src = objectUrl
        await img.decode()
        if (!active) return
        ctx.drawImage(img, tile.x, tile.y, tile.width, tile.height)
      } finally {
        URL.revokeObjectURL(objectUrl)
      }
      done++
      if (active) setLoadedCount(done)
    }

    interface Task {
      file: string
      ctx: CanvasRenderingContext2D
      tile: CorporateMapTile
      optional: boolean
    }
    const tasks: Task[] = []
    for (const tile of manifest.tiles) {
      tasks.push({ file: tile.file, ctx: baseCtx, tile, optional: false })
    }
    if (overlayCtx) {
      for (const tile of manifest.tiles) {
        if (tile.overlayFile) {
          tasks.push({ file: tile.overlayFile, ctx: overlayCtx, tile, optional: true })
        }
      }
    }

    async function run() {
      let nextIndex = 0
      const workers = Array.from({ length: Math.min(concurrency, tasks.length) }, async () => {
        while (true) {
          const idx = nextIndex++
          if (idx >= tasks.length) return
          const task = tasks[idx]!
          await drawTileFile(task.file, task.ctx, task.tile, task.optional)
        }
      })
      await Promise.all(workers)
      if (!active) return
      baseStitchedRef.current = baseCanvas
      overlayStitchedRef.current = overlayCanvas
      const detected = detectCorporateBoothsFromCanvas(baseCanvas, manifest.booths)
      if (!active) return
      setDetection(detected)
      setReady(true)
    }

    void run().catch((reason: unknown) => {
      if (!active || controller.signal.aborted) return
      console.error('Corporate map tile stitching failed:', reason)
      setError(reason instanceof Error ? reason.message : '企业馆地图图格加载失败')
    })

    return () => {
      active = false
      controller.abort()
    }
  }, [manifest, overlayFilesCount])

  useEffect(() => {
    const canvas = canvasRef.current
    const baseStitched = baseStitchedRef.current
    const overlayStitched = overlayStitchedRef.current
    if (!canvas || !baseStitched || !ready || availableWidth <= 0) return

    const drawWidth = Math.max(1, Math.round(manifest.totalWidth * scale))
    const drawHeight = Math.max(1, Math.round(manifest.totalHeight * scale))
    const maxScaleDpr = Math.min(MAX_CANVAS_SIDE / drawWidth, MAX_CANVAS_SIDE / drawHeight)
    const dpr = Math.max(0.1, Math.min(window.devicePixelRatio || 1, 2, maxScaleDpr))

    canvas.width = Math.round(drawWidth * dpr)
    canvas.height = Math.round(drawHeight * dpr)
    canvas.style.width = `${drawWidth}px`
    canvas.style.height = `${drawHeight}px`

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, drawWidth, drawHeight)
    ctx.imageSmoothingEnabled = scale < 1
    ctx.imageSmoothingQuality = 'high'

    if (showBaseMap) {
      ctx.drawImage(baseStitched, 0, 0, drawWidth, drawHeight)
      if (showOverlay && overlayStitched) {
        ctx.drawImage(overlayStitched, 0, 0, drawWidth, drawHeight)
      }
    }

    if (showDetectedBooths && detection) {
      drawDetectedBooths(ctx, detection, scale)
    }

    if (showBoothLabels) {
      const labelSource = showDetectedBooths && detection
        ? detection.booths.map(b => ({ label: b.label, ...b.rect }))
        : (manifest.booths ?? [])
      if (labelSource.length > 0) {
        drawBoothLabels(ctx, labelSource, scale, !(showDetectedBooths && detection))
      }
    }

    if (hoveredBooth) {
      const blockOutline =
        hoveredBooth.blockId && detection
          ? detection.blocks.find(b => b.id === hoveredBooth.blockId)?.outline ?? null
          : null
      drawHoveredBooth(ctx, hoveredBooth, blockOutline, scale)
    }

    if (showGrid) {
      ctx.save()
      ctx.strokeStyle = 'rgba(25, 118, 210, 0.55)'
      ctx.lineWidth = 1
      ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace'
      ctx.textBaseline = 'top'
      for (const tile of manifest.tiles) {
        const x = tile.x * scale
        const y = tile.y * scale
        const w = tile.width * scale
        const h = tile.height * scale
        ctx.strokeRect(x, y, w, h)
        if (w >= 48 && h >= 28) {
          const label = `${tile.col},${tile.row}`
          const metrics = ctx.measureText(label)
          ctx.fillStyle = 'rgba(255, 255, 255, 0.8)'
          ctx.fillRect(x + 2, y + 2, metrics.width + 6, 16)
          ctx.fillStyle = '#0d47a1'
          ctx.fillText(label, x + 5, y + 4)
        }
      }
      ctx.restore()
    }
  }, [manifest, ready, scale, showGrid, showBaseMap, showOverlay, showDetectedBooths, showBoothLabels, hoveredBooth, detection, availableWidth])

  function handleMouseDown(event: MouseEvent<HTMLDivElement>) {
    const el = scrollRef.current
    if (!el || event.button !== 0) return
    dragRef.current = {
      active: true,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    }
  }

  function handleMouseMove(event: MouseEvent<HTMLDivElement>) {
    const el = scrollRef.current
    if (!el) return
    if (dragRef.current.active) {
      el.scrollLeft = dragRef.current.scrollLeft - (event.clientX - dragRef.current.startX)
      el.scrollTop = dragRef.current.scrollTop - (event.clientY - dragRef.current.startY)
      return
    }
    const canvas = canvasRef.current
    if (!canvas || !ready || scale <= 0) return
    const rect = canvas.getBoundingClientRect()
    const mapX = (event.clientX - rect.left) / scale
    const mapY = (event.clientY - rect.top) / scale
    let hitId: string | null = null
    if (showDetectedBooths && detection) {
      for (const booth of detection.booths) {
        if (
          mapX >= booth.rect.x &&
          mapX <= booth.rect.x + booth.rect.width &&
          mapY >= booth.rect.y &&
          mapY <= booth.rect.y + booth.rect.height
        ) {
          hitId = booth.id
          break
        }
      }
    } else if (manifest.booths) {
      for (const booth of manifest.booths) {
        if (
          mapX >= booth.x &&
          mapX <= booth.x + booth.width &&
          mapY >= booth.y &&
          mapY <= booth.y + booth.height
        ) {
          hitId = booth.id
          break
        }
      }
    }
    if (hitId !== hoveredBoothId) {
      setHoveredBoothId(hitId)
    }
  }

  function stopDrag() {
    dragRef.current.active = false
  }

  function handleMouseLeave() {
    dragRef.current.active = false
    setHoveredBoothId(null)
  }

  function exportPng() {
    const baseStitched = baseStitchedRef.current
    if (!baseStitched) return
    setExporting(true)
    const exportCanvas = document.createElement('canvas')
    exportCanvas.width = manifest.totalWidth
    exportCanvas.height = manifest.totalHeight
    const ctx = exportCanvas.getContext('2d')
    if (!ctx) {
      setExporting(false)
      setError('浏览器无法创建导出 Canvas')
      return
    }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height)
    if (showBaseMap) {
      ctx.drawImage(baseStitched, 0, 0)
      if (showOverlay && overlayStitchedRef.current) {
        ctx.drawImage(overlayStitchedRef.current, 0, 0)
      }
    }
    if (showDetectedBooths && detection) {
      drawDetectedBooths(ctx, detection, 1)
    }
    if (showBoothLabels) {
      const labelSource = showDetectedBooths && detection
        ? detection.booths.map(b => ({ label: b.label, ...b.rect }))
        : (manifest.booths ?? [])
      if (labelSource.length > 0) {
        drawBoothLabels(ctx, labelSource, 1, !(showDetectedBooths && detection))
      }
    }
    exportCanvas.toBlob(blob => {
      try {
        if (!blob) throw new Error('生成 PNG 失败')
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = `corporate-map-${manifest.mapId}-z${manifest.zoom}.png`
        document.body.appendChild(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      } catch (reason) {
        console.error('Corporate map PNG export failed:', reason)
        setError(reason instanceof Error ? reason.message : '导出 PNG 失败')
      } finally {
        setExporting(false)
      }
    }, 'image/png')
  }

  const progress = totalDownloads > 0 ? Math.round((loadedCount / totalDownloads) * 100) : 0
  const stats = detection?.stats

  return (
    <Box ref={containerRef} sx={{ width: '100%', minWidth: 0 }}>
      <Stack direction="row" spacing={2} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center', mb: 1 }}>
        <TextField
          select
          size="small"
          label="缩放"
          value={zoom}
          sx={{ minWidth: 140 }}
          onChange={event => {
            const value = event.target.value
            setZoom(value === 'fit' ? 'fit' : Number(value) as ZoomOption)
          }}
        >
          <MenuItem value="fit">适应宽度</MenuItem>
          {[0.25, 0.5, 0.75, 1, 1.5, 2].map(value => (
            <MenuItem key={value} value={value}>{Math.round(value * 100)}%</MenuItem>
          ))}
        </TextField>

        <FormControlLabel
          control={<Checkbox checked={showBaseMap} onChange={(_, checked) => setShowBaseMap(checked)} />}
          label="显示底图"
        />

        <FormControlLabel
          control={<Checkbox checked={showDetectedBooths} onChange={(_, checked) => setShowDetectedBooths(checked)} />}
          label="识别摊位与合并外边线"
        />

        {overlayFilesCount > 0 && (
          <FormControlLabel
            control={<Checkbox checked={showOverlay} disabled={!showBaseMap} onChange={(_, checked) => setShowOverlay(checked)} />}
            label="显示编号/细节图层"
          />
        )}

        {(booths.length > 0 || (detection?.booths.length ?? 0) > 0) && (
          <FormControlLabel
            control={<Checkbox checked={showBoothLabels} onChange={(_, checked) => setShowBoothLabels(checked)} />}
            label={`显示摊位编号 (${detection?.booths.length || booths.length})`}
          />
        )}

        <FormControlLabel
          control={<Checkbox checked={showGrid} onChange={(_, checked) => setShowGrid(checked)} />}
          label="图格网格与坐标"
        />

        <Button variant="outlined" disabled={!ready || exporting} onClick={exportPng}>
          {exporting ? '正在导出…' : '导出完整 PNG'}
        </Button>

        {!ready && !error && (
          <Typography variant="body2" color="text.secondary">
            正在拼接图格 {loadedCount}/{totalDownloads}（{progress}%）
          </Typography>
        )}
      </Stack>

      {stats && stats.boothCount > 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          识别摊位 {stats.boothCount} 个 · 合并区块 {stats.blockCount} 组 · 外边线 {stats.outerEdgeCount} 段 · 内分隔线 {stats.dividerEdgeCount} 段（原 {stats.rawEdgeCount} 条边，节省 {stats.savedPercent}% 绘制）
        </Typography>
      )}

      {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
      {!ready && !error && <LinearProgress variant="determinate" value={progress} sx={{ mb: 1.5 }} />}

      <Box sx={{ position: 'relative' }}>
        {hoveredBooth && (
          <Box
            sx={{
              position: 'absolute',
              top: 10,
              right: 14,
              zIndex: 2,
              pointerEvents: 'none',
              bgcolor: 'rgba(15, 23, 42, 0.88)',
              color: '#fff',
              px: 1.5,
              py: 0.75,
              borderRadius: 1,
              fontSize: 12,
              lineHeight: 1.5,
              boxShadow: 2,
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            }}
          >
            <Box sx={{ fontWeight: 700, fontSize: 13 }}>摊位 {hoveredBooth.label}</Box>
            {hoveredBooth.boothId && <Box>ID {hoveredBooth.boothId}</Box>}
            {hoveredBooth.blockId && <Box>区块 {hoveredBooth.blockId}</Box>}
            <Box>{hoveredBooth.width}×{hoveredBooth.height} px @ ({hoveredBooth.x}, {hoveredBooth.y})</Box>
          </Box>
        )}

        <Box
          ref={scrollRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={stopDrag}
          onMouseLeave={handleMouseLeave}
          sx={{
            overflow: 'auto',
            maxHeight: '75vh',
            bgcolor: '#eceff1',
            border: '1px solid',
            borderColor: 'divider',
            cursor: !ready ? 'default' : hoveredBooth ? 'pointer' : 'grab',
            '&:active': { cursor: ready ? 'grabbing' : 'default' },
            userSelect: 'none',
          }}
        >
          <canvas
            ref={canvasRef}
            aria-label={`企业馆地图 ${manifest.mapId}，${manifest.tileCount} 个图格`}
            role="img"
            style={{ display: ready && !error ? 'block' : 'none' }}
          />
        </Box>
      </Box>
    </Box>
  )
}
