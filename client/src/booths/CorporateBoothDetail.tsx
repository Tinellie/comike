import { useEffect, useRef, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Divider,
  Drawer,
  LinearProgress,
  Link,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import { recordActivity } from '../activity'
import MobileDetailSheet from './detail/MobileDetailSheet'

export interface CorporateBoothDetailData {
  id: string
  booth_name: string
  booth_number: string
  description: string | null
  official_url: string | null
  image: string | null
  source_url: string
  last_crawled_at: string
}

export interface CorporateBoothTarget {
  id: string
  label: string
}

export default function CorporateBoothDetail({
  booth,
  onClose,
}: {
  booth: CorporateBoothTarget | null
  onClose: () => void
}) {
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('md'))
  const [detail, setDetail] = useState<CorporateBoothDetailData | null>(null)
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
          setDetail(result)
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
  }, [queryKey, retry])

  const current =
    booth && detail && (detail.id === booth.id || detail.booth_number === booth.label)
      ? detail
      : null
  const currentError = error && error.id === queryKey ? error.message : null
  const isOpen = Boolean(booth)

  const content = booth && (
    <Stack spacing={isMobile ? 2 : 2.5} sx={{ p: isMobile ? 2 : 3 }}>
      <Stack spacing={1} sx={{ borderLeft: '6px solid', borderColor: 'primary.main', pl: 1.5 }}>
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
