import { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  LinearProgress,
  MenuItem,
  Stack,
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

const TARGET_URL = 'https://classic-webcatalog.circle.ms/Map/Booth/c1'
const ACTIVE_STATES = new Set<CorporateMapStatus['status']>(['logging_in', 'discovering', 'downloading'])

function api<T>(path: string, body?: unknown, signal?: AbortSignal) {
  return remoteApi<T>('/api/corporate-map', path, body, signal)
}

export default function CorporatePreview() {
  const [status, setStatus] = useState<CorporateMapStatus | null>(null)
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

  useEffect(() => {
    const controller = new AbortController()
    void api<CorporateMapStatus>('status', undefined, controller.signal).then(result => {
      if (!controller.signal.aborted && result) setStatus(result)
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      console.error('Corporate map status failed:', reason)
      setError(reason instanceof Error ? reason.message : '状态加载失败')
    })
    return () => controller.abort()
  }, [])

  const active = Boolean(status && ACTIVE_STATES.has(status.status))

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

  const progressValue = status && status.total > 0
    ? Math.min(100, Math.round((status.downloaded / status.total) * 100))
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
