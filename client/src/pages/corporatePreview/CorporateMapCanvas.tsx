import { useEffect, useRef, useState } from 'react'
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

function drawBoothLabels(ctx: CanvasRenderingContext2D, booths: CorporateMapBoothLabel[], scale: number) {
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  for (const booth of booths) {
    const x = booth.x * scale
    const y = booth.y * scale
    const w = booth.width * scale
    const h = booth.height * scale
    ctx.strokeStyle = 'rgba(211, 47, 47, 0.55)'
    ctx.lineWidth = Math.max(1, scale)
    ctx.strokeRect(x, y, w, h)
    const fontSize = Math.max(9, Math.min(36, Math.round(Math.min(w, h) * 0.42)))
    ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, sans-serif`
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)'
    ctx.lineWidth = Math.max(2, fontSize * 0.22)
    ctx.strokeText(booth.label, x + w / 2, y + h / 2)
    ctx.fillStyle = '#b71c1c'
    ctx.fillText(booth.label, x + w / 2, y + h / 2)
  }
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
  const [showOverlay, setShowOverlay] = useState(true)
  const [showBoothLabels, setShowBoothLabels] = useState(true)
  const [loadedCount, setLoadedCount] = useState(0)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [availableWidth, setAvailableWidth] = useState(0)
  const [exporting, setExporting] = useState(false)

  const booths = manifest.booths ?? []
  const overlayFilesCount = manifest.tiles.filter(t => Boolean(t.overlayFile)).length
  const totalDownloads = manifest.tiles.length + overlayFilesCount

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
    const baseCtx = baseCanvas.getContext('2d')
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

    const scale = zoom === 'fit'
      ? Math.max(0.05, Math.min(1, availableWidth / manifest.totalWidth))
      : zoom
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
    ctx.clearRect(0, 0, drawWidth, drawHeight)
    ctx.imageSmoothingEnabled = scale < 1
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(baseStitched, 0, 0, drawWidth, drawHeight)
    if (showOverlay && overlayStitched) {
      ctx.drawImage(overlayStitched, 0, 0, drawWidth, drawHeight)
    }
    if (showBoothLabels && manifest.booths && manifest.booths.length > 0) {
      drawBoothLabels(ctx, manifest.booths, scale)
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
  }, [manifest, ready, zoom, showGrid, showOverlay, showBoothLabels, availableWidth])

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
    if (!el || !dragRef.current.active) return
    el.scrollLeft = dragRef.current.scrollLeft - (event.clientX - dragRef.current.startX)
    el.scrollTop = dragRef.current.scrollTop - (event.clientY - dragRef.current.startY)
  }

  function stopDrag() {
    dragRef.current.active = false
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
    ctx.drawImage(baseStitched, 0, 0)
    if (showOverlay && overlayStitchedRef.current) {
      ctx.drawImage(overlayStitchedRef.current, 0, 0)
    }
    if (showBoothLabels && manifest.booths && manifest.booths.length > 0) {
      drawBoothLabels(ctx, manifest.booths, 1)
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

  return (
    <Box ref={containerRef} sx={{ width: '100%', minWidth: 0 }}>
      <Stack direction="row" spacing={2} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center', mb: 1.5 }}>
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

        {overlayFilesCount > 0 && (
          <FormControlLabel
            control={<Checkbox checked={showOverlay} onChange={(_, checked) => setShowOverlay(checked)} />}
            label="显示编号/细节图层"
          />
        )}

        {booths.length > 0 && (
          <FormControlLabel
            control={<Checkbox checked={showBoothLabels} onChange={(_, checked) => setShowBoothLabels(checked)} />}
            label={`显示摊位编号 (${booths.length})`}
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

      {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
      {!ready && !error && <LinearProgress variant="determinate" value={progress} sx={{ mb: 1.5 }} />}

      <Box
        ref={scrollRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={stopDrag}
        onMouseLeave={stopDrag}
        sx={{
          overflow: 'auto',
          maxHeight: '75vh',
          bgcolor: '#eceff1',
          border: '1px solid',
          borderColor: 'divider',
          cursor: ready ? 'grab' : 'default',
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
  )
}
