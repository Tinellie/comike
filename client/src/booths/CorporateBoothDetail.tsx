import { useEffect, useRef, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Divider,
  Drawer,
  LinearProgress,
  Link,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import { recordActivity } from '../activity'
import { useAuth } from '../auth/context'
import { requestColours } from './colourApi'
import { saveCorporateBoothFavorite } from './corporateApi'
import MobileDetailSheet from './detail/MobileDetailSheet'
import ColourSelector from './editor/ColourSelector'

export interface CorporateBoothDetailData {
  id: string
  booth_name: string
  booth_number: string
  description: string | null
  official_url: string | null
  image: string | null
  source_url: string
  last_crawled_at: string
  colour?: string | null
  memo?: string
}

export interface CorporateBoothTarget {
  id: string
  label: string
}

function CorporateFavoriteEditor({
  boothId,
  boothNumber,
  initialColour,
  initialMemo,
  onFavoriteChange,
}: {
  boothId: string
  boothNumber: string
  initialColour: string | null
  initialMemo: string
  onFavoriteChange?: (boothId: string, boothNumber: string, colour: string | null, memo?: string) => void
}) {
  const [colours, setColours] = useState<string[]>([])
  const [paletteLoading, setPaletteLoading] = useState(true)
  const [paletteAttempt, setPaletteAttempt] = useState(0)
  const [paletteError, setPaletteError] = useState<string | null>(null)
  const [colour, setColour] = useState<string | null>(initialColour)
  const [memo, setMemo] = useState(initialMemo)
  const [pending, setPending] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const applied = useRef<{ colour: string | null; memo: string }>({
    colour: initialColour,
    memo: initialMemo,
  })

  useEffect(() => {
    const controller = new AbortController()
    void requestColours(controller.signal)
      .then(entries => {
        if (!controller.signal.aborted) {
          setColours(entries.map(entry => entry.colour))
          setPaletteError(null)
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setPaletteError(reason instanceof Error ? reason.message : '颜色加载失败')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setPaletteLoading(false)
      })
    return () => controller.abort()
  }, [paletteAttempt])

  async function save(patch: { colour?: string | null; memo?: string }) {
    if (patch.colour !== undefined && patch.colour === applied.current.colour && patch.memo === undefined) return
    if (patch.memo !== undefined && patch.memo === applied.current.memo && patch.colour === undefined) return
    setPending(count => count + 1)
    setError(null)
    setSaved(false)
    try {
      const result = await saveCorporateBoothFavorite(boothId, patch)
      applied.current = { colour: result.colour, memo: result.memo }
      setColour(result.colour)
      setMemo(result.memo)
      if (patch.colour !== undefined || patch.memo !== undefined) {
        onFavoriteChange?.(result.boothId, boothNumber, result.colour, result.memo)
      }
      setSaved(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败')
    } finally {
      setPending(count => count - 1)
    }
  }

  return (
    <Stack spacing={1.5}>
      <ColourSelector
        colour={colour}
        colours={colours}
        loading={paletteLoading}
        error={paletteError}
        disabled={pending > 0}
        onSelect={next => { void save({ colour: next }) }}
        onClear={() => { void save({ colour: null }) }}
        onRetryPalette={() => { setPaletteLoading(true); setPaletteAttempt(v => v + 1) }}
      />
      <TextField
        label="Memo"
        size="small"
        multiline
        minRows={2}
        maxRows={6}
        value={memo}
        onChange={event => { setMemo(event.target.value); setSaved(false) }}
        onBlur={() => { void save({ memo }) }}
      />
      {error && <Alert severity="error">{error}</Alert>}
      <Stack direction="row" sx={{ alignItems: 'center', minHeight: 20 }}>
        {pending > 0
          ? <CircularProgress size={16} aria-label="正在保存" />
          : <Typography variant="caption" color="text.secondary">{saved ? '已保存' : '颜色即时保存，Memo 失焦保存'}</Typography>}
      </Stack>
    </Stack>
  )
}

export default function CorporateBoothDetail({
  booth,
  onFavoriteChange,
  onClose,
}: {
  booth: CorporateBoothTarget | null
  onFavoriteChange?: (boothId: string, boothNumber: string, colour: string | null, memo?: string) => void
  onClose: () => void
}) {
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('md'))
  const { user } = useAuth()
  const userId = user?.id
  const [detail, setDetail] = useState<{ userId: string | undefined; data: CorporateBoothDetailData } | null>(null)
  const [error, setError] = useState<{ id: string; message: string } | null>(null)
  const [retry, setRetry] = useState(0)
  const lastRecorded = useRef<string | undefined>(undefined)

  const id = booth?.id
  const queryKey = booth ? (booth.id || booth.label) : undefined

  useEffect(() => {
    if (queryKey && queryKey !== lastRecorded.current) {
      recordActivity('查看详情', `corporate booth ${queryKey}`)
    }
    lastRecorded.current = queryKey
  }, [queryKey])

  useEffect(() => {
    if (!queryKey) return
    const controller = new AbortController()
    void fetch(`/api/corporate-booths/${encodeURIComponent(queryKey)}`, {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async response => {
        if (!response.ok) {
          const payload = response.headers.get('content-type')?.includes('application/json')
            ? ((await response.json()) as { message?: string })
            : null
          throw new Error(payload?.message ?? `详情加载失败（HTTP ${response.status}）`)
        }
        return (await response.json()) as CorporateBoothDetailData
      })
      .then(result => {
        if (!controller.signal.aborted) {
          setDetail({ userId, data: result })
          setError(null)
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          console.error('Corporate booth detail failed:', reason)
          setError({
            id: queryKey,
            message: reason instanceof Error ? reason.message : '详情加载失败',
          })
        }
      })
    return () => controller.abort()
  }, [queryKey, retry, userId])

  const current =
    booth && detail && detail.userId === userId && (detail.data.id === booth.id || detail.data.booth_number === booth.label)
      ? detail.data
      : null
  const currentError = error && error.id === queryKey ? error.message : null
  const isOpen = Boolean(booth)

  const content = booth && (
    <Stack spacing={isMobile ? 2 : 2.5} sx={{ p: isMobile ? 2 : 3 }}>
      <Stack spacing={1} sx={{ borderLeft: '6px solid', borderColor: current?.colour || 'transparent', pl: 1.5 }}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            {current?.booth_name ?? `企業ブース ${booth.label}`}
          </Typography>
          <Button onClick={onClose}>关闭</Button>
        </Stack>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 2, flexWrap: 'wrap' }}>
          <Typography color="text.secondary">
            企業ブース · 番号 {current?.booth_number ?? booth.label}
          </Typography>
          {current?.last_crawled_at && (
            <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto', textAlign: 'right' }}>
              最后采集：{current.last_crawled_at}
            </Typography>
          )}
        </Stack>
      </Stack>

      {currentError && (
        <Alert
          severity="error"
          action={
            <Button onClick={() => { setError(null); setRetry(value => value + 1) }}>
              重试
            </Button>
          }
        >
          {currentError}
        </Alert>
      )}
      {!current && !currentError && <LinearProgress aria-label="加载企业摊位详情" />}

      {current?.image && (
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            bgcolor: '#f8fafc',
            border: '1px solid',
            borderColor: 'divider',
            borderRadius: 1,
            p: 1.5,
          }}
        >
          <Box
            component="img"
            src={`/api/corporate-booths/images/${current.image}`}
            alt={current.booth_name}
            sx={{ maxWidth: '100%', maxHeight: 320, objectFit: 'contain', display: 'block' }}
          />
        </Box>
      )}

      {current && (
        <>
          {userId && (
            <CorporateFavoriteEditor
              key={`${current.id}:${userId}`}
              boothId={current.id}
              boothNumber={current.booth_number}
              initialColour={current.colour ?? null}
              initialMemo={current.memo ?? ''}
              onFavoriteChange={(boothId, boothNumber, colour, memo) => {
                setDetail(prev => prev && prev.userId === userId && prev.data.id === boothId
                  ? { userId, data: { ...prev.data, colour, ...(memo !== undefined ? { memo } : {}) } }
                  : prev)
                onFavoriteChange?.(boothId, boothNumber, colour, memo)
              }}
            />
          )}
          <Divider />
          <Box
            component="dl"
            sx={{
              m: 0,
              display: 'grid',
              gridTemplateColumns: { xs: '100px minmax(0, 1fr)', sm: 'repeat(2, 100px minmax(0, 1fr))' },
              rowGap: 0.75,
              columnGap: 1.5,
              typography: 'body2',
              '& dt': { color: 'text.secondary' },
              '& dd': { m: 0, overflowWrap: 'anywhere' },
            }}
          >
            <Box sx={{ display: 'contents' }}>
              <Box component="dt">ブース番号</Box>
              <Box component="dd" sx={{ fontWeight: 600 }}>{current.booth_number}</Box>
            </Box>
            <Box sx={{ display: 'contents' }}>
              <Box component="dt">摊位 ID</Box>
              <Box component="dd">{current.id}</Box>
            </Box>
            <Box
              sx={{
                gridColumn: '1 / -1',
                display: 'grid',
                gridTemplateColumns: '100px minmax(0, 1fr)',
                columnGap: 1.5,
                mt: 1,
              }}
            >
              <Box component="dt">公式网站</Box>
              <Box component="dd">
                {current.official_url ? (
                  <Link href={current.official_url} target="_blank" rel="noopener noreferrer" underline="hover">
                    {current.official_url}
                  </Link>
                ) : '—'}
              </Box>
            </Box>
            <Box
              sx={{
                gridColumn: '1 / -1',
                display: 'grid',
                gridTemplateColumns: '100px minmax(0, 1fr)',
                columnGap: 1.5,
                mt: 1.5,
              }}
            >
              <Box component="dt">出展内容</Box>
              <Box component="dd" sx={{ whiteSpace: 'pre-wrap', color: 'text.secondary' }}>
                {current.description || '—'}
              </Box>
            </Box>
          </Box>
          <Button component="a" href={current.source_url} target="_blank" rel="noopener noreferrer">
            查看 Web Catalog 原页面
          </Button>
        </>
      )}
    </Stack>
  )

  if (isMobile) {
    return (
      <MobileDetailSheet key={id ?? 'closed'} open={isOpen} onClose={onClose}>
        {content}
      </MobileDetailSheet>
    )
  }

  return (
    <Drawer
      anchor="right"
      open={isOpen}
      onClose={onClose}
      slotProps={{ paper: { sx: { width: 760, maxWidth: '100vw' } } }}
    >
      {content}
    </Drawer>
  )
}
