import { useEffect, useState } from 'react'
import { Alert, Button, CircularProgress, Stack, Typography } from '@mui/material'
import MapCanvas from '../preview/MapCanvas'
import { PreviewRepository } from '../preview/data'
import type { PreviewPage } from '../preview/data'
import type { PreviewOptions } from '../preview/layers'
import PreviewControls from './preview/PreviewControls'

interface Generation {
  status: 'idle' | 'running' | 'succeeded' | 'failed'
  enabled?: boolean
  message?: string
}

export default function Preview() {
  const [generation, setGeneration] = useState<Generation>({ status: 'idle' })
  const [starting, setStarting] = useState(false)
  const [pages, setPages] = useState<PreviewPage[] | null>(null)
  const [pageNumber, setPageNumber] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [zoom, setZoom] = useState<number | 'fit'>('fit')
  const [options, setOptions] = useState<PreviewOptions>({
    background: true, preprocessPdf: true, boxes: true, blockFrames: true, numbers: true, islands: true,
    groups: true, gaps: true, halfBooths: true, hallOutline: true, hallLabels: true, pathGraph: false,
    boothFacing: false, selectedIsland: null,
  })

  useEffect(() => {
    if (generation.status !== 'idle' && generation.status !== 'running') return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function poll() {
      try {
        const response = await fetch('/api/preview/regenerate', { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) throw new Error(`生成状态加载失败（HTTP ${response.status}）`)
        const result: Generation = await response.json()
        if (controller.signal.aborted) return
        setGeneration(result)
        if (result.status === 'running') timer = setTimeout(() => { void poll() }, 2000)
        if (result.status === 'succeeded') {
          setError(null)
          setOptions(previous => ({ ...previous, selectedIsland: null }))
          setAttempt(value => value + 1)
        }
      } catch (reason) {
        if (controller.signal.aborted) return
        console.error('Preview generation status failed:', reason)
        setGeneration({ status: 'failed', message: reason instanceof Error ? reason.message : '生成状态加载失败' })
      }
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [generation.status])

  async function regenerate() {
    setStarting(true)
    try {
      const response = await fetch('/api/preview/regenerate', { method: 'POST' })
      const result: Generation = await response.json()
      if (!response.ok && response.status !== 409) throw new Error(result.message ?? `重新生成失败（HTTP ${response.status}）`)
      setGeneration({ status: 'running' })
    } catch (reason) {
      console.error('Preview regeneration failed:', reason)
      setGeneration({ status: 'failed', message: reason instanceof Error ? reason.message : '重新生成失败' })
    } finally { setStarting(false) }
  }

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    void new PreviewRepository().load(controller.signal).then(result => {
      if (active) { setPages(result); setPageNumber(result[0].page) }
    }).catch((reason: unknown) => {
      if (active) {
        console.error('Preview data loading failed:', reason)
        setError(reason instanceof Error ? reason.message : '识别结果加载失败')
      }
    })
    return () => { active = false; controller.abort() }
  }, [attempt])

  const page = pages?.find(item => item.page === pageNumber)

  return <Stack spacing={2} sx={{ p: { xs: 2, md: 3 } }}>
    <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
      <Typography variant="h5" component="h1">地图预览</Typography>
      <Button variant="contained" disabled={generation.enabled === false || starting || generation.status === 'running'}
        onClick={() => { void regenerate() }}>
        {starting || generation.status === 'running' ? '正在重新生成…' : '重新生成'}
      </Button>
    </Stack>
    {generation.enabled === false && <Alert severity="info">此服务器未启用 PDF OCR。请在本地生成地图并上传结果，或切换至完整 OCR 镜像。</Alert>}
    {generation.status === 'running' && <Alert severity="info">正在从 PDF 重新生成全部地图数据，可能需要数分钟。完成后自动刷新。</Alert>}
    {generation.status === 'failed' && <Alert severity="error">{generation.message}</Alert>}
    {generation.status === 'succeeded' && <Alert severity="success">地图数据已重新生成。</Alert>}
    {error && <Alert severity="error" action={<Button color="inherit" onClick={() => { setError(null); setAttempt(value => value + 1) }}>重试</Button>}>{error}</Alert>}
    {!pages && !error && <CircularProgress aria-label="加载识别结果" />}

    {pages && page && <>
      <PreviewControls
        pages={pages}
        page={page}
        zoom={zoom}
        options={options}
        onPageChange={nextPage => {
          setPageNumber(nextPage)
          setOptions(previous => ({ ...previous, selectedIsland: null }))
        }}
        onZoomChange={setZoom}
        onOptionsChange={setOptions}
      />
      <MapCanvas key={`${attempt}-${page.page}`} page={page} options={options} zoom={zoom} />
    </>}
  </Stack>
}
