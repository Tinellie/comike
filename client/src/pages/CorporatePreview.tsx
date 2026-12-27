import { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  LinearProgress,
  Link,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material'
import { remoteApi } from '../components/remoteApi'
import CorporateMapCanvas from './corporatePreview/CorporateMapCanvas'
import type { CorporateMapManifest } from './corporatePreview/CorporateMapCanvas'

interface CorporateMapStatus {
  status: 'idle' | 'logging_in' | 'discovering' | 'downloading' | 'completed' | 'failed'
  action: string
  downloaded: number
  total: number
  error: string | null
  hasSavedSession: boolean
  hasManifest: boolean
  manifest: CorporateMapManifest | null
}

interface CorporateBoothRecord {
  id: string
  booth_name: string
  booth_number: string
  description: string | null
  official_url: string | null
  image: string | null
  source_url: string
  last_crawled_at: string
}

interface CorporateBoothCrawlStatus {
  status: 'idle' | 'logging_in' | 'listing' | 'details' | 'saving' | 'completed' | 'failed'
  action: string
  total: number
  processed: number
  succeeded: number
  failed: number
  error: string | null
  errors: Array<{ id: string; message: string }>
  hasSavedSession: boolean
  storedCount: number
}

const TARGET_URL = 'https://classic-webcatalog.circle.ms/Map/Booth/c1'
const SYLLABARY_URL = 'https://classic-webcatalog.circle.ms/Booth/Syllabary'
const ACTIVE_STATES = new Set<CorporateMapStatus['status']>(['logging_in', 'discovering', 'downloading'])
const BOOTH_ACTIVE_STATES = new Set<CorporateBoothCrawlStatus['status']>(['logging_in', 'listing', 'details', 'saving'])

function api<T>(path: string, body?: unknown, signal?: AbortSignal) {
  return remoteApi<T>('/api/corporate-map', path, body, signal)
}

function boothsApi<T>(path: string, body?: unknown, signal?: AbortSignal) {
  return remoteApi<T>('/api/corporate-booths', path, body, signal)
}

export default function CorporatePreview() {
  const [status, setStatus] = useState<CorporateMapStatus | null>(null)
  const [boothStatus, setBoothStatus] = useState<CorporateBoothCrawlStatus | null>(null)
  const [booths, setBooths] = useState<CorporateBoothRecord[]>([])
  const [boothBusy, setBoothBusy] = useState(false)
  const [boothError, setBoothError] = useState<string | null>(null)
  const [boothNotice, setBoothNotice] = useState<string | null>(null)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [zoomMode, setZoomMode] = useState<'highest' | 'page'>('highest')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const refreshStatus = useCallback(async (signal?: AbortSignal) => {
    const result = await api<CorporateMapStatus>('status', undefined, signal)
    if (result) setStatus(result)
    return result
  }, [])

  const refreshBoothStatus = useCallback(async (signal?: AbortSignal) => {
    const result = await boothsApi<CorporateBoothCrawlStatus>('status', undefined, signal)
    if (result) setBoothStatus(result)
    return result
  }, [])

  const refreshBoothList = useCallback(async (signal?: AbortSignal) => {
    const result = await boothsApi<{ booths: CorporateBoothRecord[] }>('', undefined, signal)
    if (result?.booths) setBooths(result.booths)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void api<CorporateMapStatus>('status', undefined, controller.signal).then(result => {
      if (!controller.signal.aborted && result) setStatus(result)
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      console.error('Corporate map status failed:', reason)
      setError(reason instanceof Error ? reason.message : '状态加载失败')
    })
    void boothsApi<CorporateBoothCrawlStatus>('status', undefined, controller.signal).then(result => {
      if (!controller.signal.aborted && result) setBoothStatus(result)
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      console.error('Corporate booth status failed:', reason)
    })
    void fetch('/api/corporate-booths', { signal: controller.signal, cache: 'no-store' })
      .then(async response => (response.ok ? ((await response.json()) as { booths: CorporateBoothRecord[] }) : null))
      .then(result => {
        if (!controller.signal.aborted && result?.booths) setBooths(result.booths)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  const active = Boolean(status && ACTIVE_STATES.has(status.status))
  const boothActive = Boolean(boothStatus && BOOTH_ACTIVE_STATES.has(boothStatus.status))

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const result = await refreshStatus(controller.signal)
        if (controller.signal.aborted) return
        if (result && ACTIVE_STATES.has(result.status)) {
          timer = setTimeout(() => { void poll() }, 1200)
        } else if (result?.status === 'completed') {
          setNotice('企业馆地图采集完成，已刷新预览。')
        }
      } catch (reason) {
        if (controller.signal.aborted) return
        console.error('Corporate map polling failed:', reason)
        setError(reason instanceof Error ? reason.message : '轮询状态失败')
      }
    }
    timer = setTimeout(() => { void poll() }, 1200)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [active, refreshStatus])

  useEffect(() => {
    if (!boothActive) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const result = await refreshBoothStatus(controller.signal)
        if (controller.signal.aborted) return
        if (result && BOOTH_ACTIVE_STATES.has(result.status)) {
          timer = setTimeout(() => { void poll() }, 1200)
        } else if (result?.status === 'completed') {
          setBoothNotice('企业摊位数据采集完成，已自动更新数据库。')
          await refreshBoothList(controller.signal)
        }
      } catch (reason) {
        if (controller.signal.aborted) return
        console.error('Corporate booth polling failed:', reason)
        setBoothError(reason instanceof Error ? reason.message : '轮询摊位状态失败')
      }
    }
    timer = setTimeout(() => { void poll() }, 1200)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [boothActive, refreshBoothStatus, refreshBoothList])

  async function startCrawl(useSavedSession: boolean) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const payload = useSavedSession
        ? { useSavedSession: true, zoomMode }
        : { username: username.trim(), password, useSavedSession: false, zoomMode }
      const result = await api<CorporateMapStatus>('crawl', payload)
      if (result) setStatus(result)
      setPassword('')
    } catch (reason) {
      console.error('Corporate map crawl start failed:', reason)
      setError(reason instanceof Error ? reason.message : '启动采集失败')
    } finally {
      setBusy(false)
    }
  }

  async function stopCrawl() {
    setBusy(true)
    setError(null)
    try {
      await api('stop', {})
      await refreshStatus()
    } catch (reason) {
      console.error('Corporate map crawl stop failed:', reason)
      setError(reason instanceof Error ? reason.message : '停止失败')
    } finally {
      setBusy(false)
    }
  }

  async function clearSession() {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await api<CorporateMapStatus>('session/clear', {})
      if (result) setStatus(result)
      setNotice('已清除企业馆采集保存的登录会话。')
    } catch (reason) {
      console.error('Corporate map session clear failed:', reason)
      setError(reason instanceof Error ? reason.message : '清除会话失败')
    } finally {
      setBusy(false)
    }
  }

  async function startBoothCrawl() {
    setBoothBusy(true)
    setBoothError(null)
    setBoothNotice(null)
    try {
      const hasCreds = Boolean(username.trim() && password)
      const payload = hasCreds
        ? { username: username.trim(), password, useSavedSession: false }
        : { useSavedSession: true }
      const result = await boothsApi<CorporateBoothCrawlStatus>('crawl', payload)
      if (result) setBoothStatus(result)
      if (hasCreds) setPassword('')
    } catch (reason) {
      console.error('Corporate booth crawl start failed:', reason)
      setBoothError(reason instanceof Error ? reason.message : '启动企业摊位采集失败')
    } finally {
      setBoothBusy(false)
    }
  }

  async function stopBoothCrawl() {
    setBoothBusy(true)
    setBoothError(null)
    try {
      await boothsApi('stop', {})
      await refreshBoothStatus()
    } catch (reason) {
      console.error('Corporate booth crawl stop failed:', reason)
      setBoothError(reason instanceof Error ? reason.message : '停止失败')
    } finally {
      setBoothBusy(false)
    }
  }

  const progressValue = status && status.total > 0
    ? Math.min(100, Math.round((status.downloaded / status.total) * 100))
    : undefined
  const boothProgressValue = boothStatus && boothStatus.total > 0
    ? Math.min(100, Math.round((boothStatus.processed / boothStatus.total) * 100))
    : undefined
  const manifest = status?.manifest ?? null

  return (
    <Box sx={{ maxWidth: 1400, mx: 'auto', p: { xs: 2, md: 3 } }}>
      <Stack spacing={3}>
        <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography variant="h4" component="h1">企业馆地图预览</Typography>
          <Chip label="仅管理员" size="small" color="warning" variant="outlined" />
        </Stack>

        <Alert severity="info">
          目标页面：<code>{TARGET_URL}</code>。输入的 Circle.ms 账号和密码仅用于本次服务端登录爬取，不会被保存或写入日志。
          若遇验证码或二次验证，请先在“Crawler”页面的远程登录窗口中完成登录，再点击“使用已保存会话爬取”。
        </Alert>

        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}
        {status?.status === 'failed' && status.error && (
          <Alert severity="error">{status.error}</Alert>
        )}

        <Card variant="outlined">
          <CardContent>
            <Stack spacing={2}>
              <Typography variant="h6">登录并爬取地图</Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
                <TextField
                  label="Circle.ms 账号"
                  value={username}
                  onChange={event => setUsername(event.target.value)}
                  disabled={busy || active}
                  autoComplete="off"
                  size="small"
                  sx={{ minWidth: 240, flex: 1 }}
                />
                <TextField
                  label="Circle.ms 密码"
                  type="password"
                  value={password}
                  onChange={event => setPassword(event.target.value)}
                  disabled={busy || active}
                  autoComplete="new-password"
                  size="small"
                  sx={{ minWidth: 240, flex: 1 }}
                />
                <TextField
                  select
                  label="分辨率模式"
                  value={zoomMode}
                  onChange={event => setZoomMode(event.target.value as 'highest' | 'page')}
                  disabled={busy || active}
                  size="small"
                  sx={{ minWidth: 180 }}
                >
                  <MenuItem value="highest">自动探测最高清晰度</MenuItem>
                  <MenuItem value="page">使用页面默认清晰度</MenuItem>
                </TextField>
              </Stack>

              <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                <Button
                  variant="contained"
                  disabled={busy || active || !username.trim() || !password}
                  onClick={() => { void startCrawl(false) }}
                >
                  登录并爬取地图
                </Button>
                {status?.hasSavedSession && (
                  <Button
                    variant="outlined"
                    disabled={busy || active}
                    onClick={() => { void startCrawl(true) }}
                  >
                    使用已保存会话爬取
                  </Button>
                )}
                {active && (
                  <Button
                    color="warning"
                    variant="outlined"
                    disabled={busy}
                    onClick={() => { void stopCrawl() }}
                  >
                    停止
                  </Button>
                )}
                <Button
                  color="inherit"
                  disabled={busy || active || !status?.hasSavedSession}
                  onClick={() => { void clearSession() }}
                >
                  清除已保存会话
                </Button>
              </Stack>

              {status && (active || status.status === 'completed' || status.downloaded > 0) && (
                <Stack spacing={1}>
                  <Typography variant="body2" color="text.secondary">
                    {status.action}
                  </Typography>
                  {active && (
                    <LinearProgress
                      variant={progressValue === undefined ? 'indeterminate' : 'determinate'}
                      value={progressValue}
                    />
                  )}
                </Stack>
              )}
            </Stack>
          </CardContent>
        </Card>

        <Card variant="outlined">
          <CardContent>
            <Stack spacing={2}>
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                <Typography variant="h6">企业摊位数据（Syllabary）</Typography>
                <Chip size="small" variant="outlined" label={`数据库已保存 ${booths.length} 条`} />
              </Stack>
              <Typography variant="body2" color="text.secondary">
                入口：<code>{SYLLABARY_URL}</code>。自动爬取摊位名、番号、出展内容、公式网站及摊位图，完成后自动更新数据库。
              </Typography>

              {boothError && <Alert severity="error" onClose={() => setBoothError(null)}>{boothError}</Alert>}
              {boothNotice && <Alert severity="success" onClose={() => setBoothNotice(null)}>{boothNotice}</Alert>}
              {boothStatus?.status === 'failed' && boothStatus.error && (
                <Alert severity="error">{boothStatus.error}</Alert>
              )}

              <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                <Button
                  variant="contained"
                  color="secondary"
                  disabled={boothBusy || boothActive || (!boothStatus?.hasSavedSession && (!username.trim() || !password))}
                  onClick={() => { void startBoothCrawl() }}
                >
                  爬取企业摊位数据
                </Button>
                {boothActive && (
                  <Button
                    color="warning"
                    variant="outlined"
                    disabled={boothBusy}
                    onClick={() => { void stopBoothCrawl() }}
                  >
                    停止
                  </Button>
                )}
              </Stack>

              {boothStatus && (boothActive || boothStatus.status === 'completed' || boothStatus.processed > 0) && (
                <Stack spacing={1}>
                  <Typography variant="body2" color="text.secondary">
                    {boothStatus.action}
                  </Typography>
                  {boothActive && (
                    <LinearProgress
                      variant={boothProgressValue === undefined ? 'indeterminate' : 'determinate'}
                      value={boothProgressValue}
                    />
                  )}
                </Stack>
              )}

              {booths.length > 0 && (
                <TableContainer sx={{ maxHeight: 420, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                  <Table size="small" stickyHeader>
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ width: 88 }}>摊位图</TableCell>
                        <TableCell sx={{ width: 88 }}>番号</TableCell>
                        <TableCell sx={{ width: 220 }}>名称</TableCell>
                        <TableCell>出展内容</TableCell>
                        <TableCell sx={{ width: 180 }}>公式网站</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {booths.map(booth => (
                        <TableRow key={booth.id} hover>
                          <TableCell>
                            {booth.image ? (
                              <Box
                                component="img"
                                src={`/api/corporate-booths/images/${booth.image}`}
                                alt={booth.booth_name}
                                sx={{ width: 64, height: 64, objectFit: 'contain', display: 'block', bgcolor: '#f8fafc', borderRadius: 0.5 }}
                              />
                            ) : (
                              <Typography variant="caption" color="text.secondary">无图</Typography>
                            )}
                          </TableCell>
                          <TableCell sx={{ fontFamily: 'ui-monospace, monospace', fontWeight: 600 }}>
                            {booth.booth_number}
                          </TableCell>
                          <TableCell sx={{ fontWeight: 500 }}>
                            <Link href={booth.source_url} target="_blank" rel="noopener noreferrer" underline="hover">
                              {booth.booth_name}
                            </Link>
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'pre-line', maxWidth: 420, fontSize: 12 }}>
                            {booth.description || '—'}
                          </TableCell>
                          <TableCell sx={{ wordBreak: 'break-all', fontSize: 12 }}>
                            {booth.official_url ? (
                              <Link href={booth.official_url} target="_blank" rel="noopener noreferrer" underline="hover">
                                {booth.official_url}
                              </Link>
                            ) : '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </Stack>
          </CardContent>
        </Card>

        {manifest ? (
          <Card variant="outlined">
            <CardContent>
              <Stack spacing={2}>
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                  <Typography variant="h6" sx={{ mr: 1 }}>本地地图预览</Typography>
                  {manifest.edition && <Chip size="small" label={manifest.edition.toUpperCase()} />}
                  <Chip size="small" label={`缩放 ${manifest.zoom}%`} />
                  {manifest.hasOverlay && <Chip size="small" color="primary" variant="outlined" label="含编号叠加层" />}
                  <Chip size="small" label={`网格 ${manifest.cols}×${manifest.rows}`} />
                  <Chip size="small" label={`图格 ${manifest.tileCount}`} />
                  {manifest.booths && manifest.booths.length > 0 && (
                    <Chip size="small" color="error" variant="outlined" label={`摊位编号 ${manifest.booths.length}`} />
                  )}
                  <Chip size="small" label={`${manifest.totalWidth}×${manifest.totalHeight} px`} />
                  <Chip
                    size="small"
                    variant="outlined"
                    label={`爬取时间 ${new Date(manifest.crawledAt).toLocaleString()}`}
                  />
                </Stack>
                <CorporateMapCanvas key={manifest.crawledAt} manifest={manifest} />
              </Stack>
            </CardContent>
          </Card>
        ) : (
          <Alert severity="info">
            本地尚未保存企业馆地图。请在上方输入 Circle.ms 账号和密码点击“登录并爬取地图”。
          </Alert>
        )}
      </Stack>
    </Box>
  )
}
