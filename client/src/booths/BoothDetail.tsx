import { useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, Divider, Drawer, LinearProgress, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { readBoothApi } from './api'
import type { BoothDetail as Detail, BoothSummary, MapVacancy } from './api'
import { BoothImages, BoothLinks } from './BoothMedia'
import { useAuth } from '../auth/context'
import SocialImages from '../social/SocialImages'
import ShinagakiImages from '../social/ShinagakiImages'
import { useGenreText } from '../genres/context'
import { useTextTranslations } from './useTextTranslations'
import LocationText from '../locations/LocationText'
import { useShinagaki } from '../social/shinagakiContext'
import { recordActivity } from '../activity'

export default function BoothDetail({ booth, initialDetail, vacancy, alternatives, onSelect, onClose }: {
  booth: BoothSummary | null
  initialDetail?: Detail | null
  vacancy?: MapVacancy | null
  alternatives?: BoothSummary[]
  onSelect?: (booth: BoothSummary) => void
  onClose: () => void
}) {
  const { user } = useAuth()
  const { error: shinagakiError, refresh: refreshShinagaki } = useShinagaki()
  const userId = user?.id
  const [detail, setDetail] = useState<{ data: Detail; userId: string | undefined } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const id = booth?.id
  const lastRecorded = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (id && id !== lastRecorded.current) recordActivity('查看详情', `booth ${id}`)
    lastRecorded.current = id
  }, [id])
  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    void readBoothApi<Detail>(`/${id}`, controller.signal).then(result => {
      if (!controller.signal.aborted) { setDetail({ data: result, userId }); setError(null) }
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        console.error('Booth detail failed:', reason)
        setError(reason instanceof Error ? reason.message : '详情加载失败')
      }
    })
    return () => controller.abort()
  }, [id, retry, userId])
  const loaded = detail && detail.data.id === id && detail.userId === userId ? detail.data : null
  const current = loaded ?? (initialDetail?.id === id ? initialDetail : null)
  const genreText = useGenreText(!!current, current)
  const translations = useTextTranslations(current?.id, loaded?.colour,
    { tags: current?.tags ?? null, circle_appeal: current?.circle_appeal ?? null }, !!booth)
  return <Drawer anchor="right" open={!!booth || !!vacancy} onClose={onClose} slotProps={{ paper: { sx: { width: 760, maxWidth: '100vw' } } }}>
    {vacancy && !booth && <Stack spacing={2} sx={{ p: 3 }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="h5">未匹配社团的位置</Typography><Button onClick={onClose}>关闭</Button>
      </Stack>
      <Typography><LocationText location={vacancy} /> · C{vacancy.comiket} · {vacancy.weekday}曜日</Typography>
      <Alert severity="info">地图中存在此半摊位，但当前数据库中没有对应社团；这不代表官方确认的空摊位。</Alert>
      <Typography color="text.secondary">场馆：{vacancy.hall_group}<br />最后比对：{vacancy.checked_at}</Typography>
    </Stack>}
    {booth && <Stack spacing={2.5} sx={{ p: 3 }}>
      <Stack spacing={1} sx={{
        borderLeft: '6px solid', borderColor: loaded?.colour || 'transparent', pl: 1.5,
      }}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>{booth.circle_name}</Typography>
        <Button onClick={onClose}>关闭</Button>
      </Stack>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 2, flexWrap: 'wrap' }}>
        <Typography color="text.secondary">{booth.author_name || '未提供作者名'}</Typography>
        {current && <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto', textAlign: 'right' }}>
          最后采集：{current.last_crawled_at}
        </Typography>}
      </Stack>
      </Stack>
      {alternatives && alternatives.length > 1 && onSelect && <TextField select label="此位置的社团" size="small" value={booth.id}
        onChange={event => {
          const circle = alternatives.find(circle => circle.id === event.target.value)
          if (circle) onSelect(circle)
        }}>
        {alternatives.map(circle => <MenuItem key={circle.id} value={circle.id}>{circle.circle_name}</MenuItem>)}
      </TextField>}
      {error && <Alert severity="error" action={<Button onClick={() => { setError(null); setRetry(value => value + 1) }}>重试</Button>}>{error}</Alert>}
      {userId && shinagakiError && <Alert severity="error" action={<Button onClick={() => { void refreshShinagaki() }}>重试</Button>}>{shinagakiError}</Alert>}
      {translations.error && <Alert severity="warning"
        action={<Button onClick={translations.retry}>重试</Button>}>{translations.error}</Alert>}
      {!loaded && !error && <LinearProgress aria-label="加载社团详情" />}
      <BoothImages booth={current ?? booth} large />
      <BoothLinks booth={current ?? booth} />
      {current && <>
        <Divider />
        <Box component="dl" sx={{
          m: 0, display: 'grid',
          gridTemplateColumns: { xs: '100px minmax(0, 1fr)', sm: 'repeat(2, 100px minmax(0, 1fr))' },
          rowGap: 0.75, columnGap: 1.5, typography: 'body2',
          '& dt': { color: 'text.secondary' }, '& dd': { m: 0, overflowWrap: 'anywhere' },
        }}>
          <Box sx={{ display: 'contents' }}>
            <Box component="dt">位置</Box><Box component="dd"><LocationText location={current} /></Box>
          </Box>
          {[
            ['参展记录 ID', current.id],
            ['日期', `${current.dayLabel}（${current.weekday}）`], ['社团名读音', current.circle_name_reading],
            ['ジャンル', `${current.genre ? genreText(current.genre) : '—'}${current.genre_code ? ` (${current.genre_code})` : ''}`],
            ['Twitter ID', current.twitter_id],
          ].map(([label, value]) => <Box key={label} sx={{ display: 'contents' }}>
            <Box component="dt">{label}</Box><Box component="dd">{value || '—'}</Box>
          </Box>)}
          {[
            ['補足説明', translations.text('circle_appeal', current.circle_appeal)],
            ['タグ', translations.text('tags', current.tags)], ['Memo', loaded?.memo],
          ].map(([label, value]) => <Box key={label} sx={{
            gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: '100px minmax(0, 1fr)', columnGap: 1.5,
            mt: label === '補足説明' ? 2 : 0,
          }}>
            <Box component="dt">{label}</Box>
            <Box component="dd" sx={{ whiteSpace: 'pre-wrap', color: label === 'Memo' ? 'text.primary' : 'text.secondary' }}>{value || '—'}</Box>
          </Box>)}
        </Box>
        <Button component="a" href={current.source_url} target="_blank" rel="noopener noreferrer">查看 Web Catalog 原页面</Button>
        {userId && loaded?.colour && current.twitter_id && <ShinagakiImages key={`shinagaki:${current.id}:${current.twitter_id}`} boothId={current.id} />}
        {current.twitter_id && <SocialImages key={`twitter:${current.id}:${current.twitter_id}`} provider="twitter" boothId={current.id} />}
        {current.pixiv_id && <SocialImages key={`pixiv:${current.id}:${current.pixiv_id}`} provider="pixiv" boothId={current.id} />}
      </>}
    </Stack>}
  </Drawer>
}
