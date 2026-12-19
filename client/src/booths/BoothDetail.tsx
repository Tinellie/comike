import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Drawer, LinearProgress, Stack, useMediaQuery, useTheme } from '@mui/material'
import { readBoothApi } from './api'
import type { BoothDetail as Detail, BoothSummary, MapVacancy } from './api'
import { BoothImages, BoothLinks } from './BoothMedia'
import { useAuth } from '../auth/context'
import SocialImages from '../social/SocialImages'
import ShinagakiImages from '../social/ShinagakiImages'
import { useGenreText } from '../genres/context'
import { useTextTranslations } from './useTextTranslations'
import { useShinagaki } from '../social/shinagakiContext'
import { recordActivity } from '../activity'
import BoothDetailHeader from './detail/BoothDetailHeader'
import BoothDetailMeta from './detail/BoothDetailMeta'
import MobileDetailSheet from './detail/MobileDetailSheet'
import VacancyDetailView from './detail/VacancyDetailView'

export default function BoothDetail({ booth, initialDetail, vacancy, alternatives, onSelect, onClose }: {
  booth: BoothSummary | null
  initialDetail?: Detail | null
  vacancy?: MapVacancy | null
  alternatives?: BoothSummary[]
  onSelect?: (booth: BoothSummary) => void
  onClose: () => void
}) {
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('md'))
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
  const genreText = useGenreText(Boolean(current), current)
  const translations = useTextTranslations(
    current?.id,
    loaded?.colour,
    { tags: current?.tags ?? null, circle_appeal: current?.circle_appeal ?? null },
    Boolean(booth),
  )

  const isOpen = Boolean(booth) || Boolean(vacancy)
  const content = (
    <>
      {vacancy && !booth && <VacancyDetailView vacancy={vacancy} onClose={onClose} />}

      {booth && <Stack spacing={isMobile ? 2 : 2.5} sx={{ p: isMobile ? 2 : 3 }}>
        <BoothDetailHeader
          booth={booth}
          colour={loaded?.colour}
          lastCrawledAt={current?.last_crawled_at}
          alternatives={alternatives}
          onSelect={onSelect}
          onClose={onClose}
        />

        {error && <Alert severity="error" action={<Button onClick={() => { setError(null); setRetry(value => value + 1) }}>重试</Button>}>{error}</Alert>}
        {userId && shinagakiError && <Alert severity="error" action={<Button onClick={() => { void refreshShinagaki() }}>重试</Button>}>{shinagakiError}</Alert>}
        {translations.error && <Alert severity="warning" action={<Button onClick={translations.retry}>重试</Button>}>{translations.error}</Alert>}
        {!loaded && !error && <LinearProgress aria-label="加载社团详情" />}

        <BoothImages booth={current ?? booth} large />
        <BoothLinks booth={current ?? booth} />

        {current && <>
          <BoothDetailMeta
            detail={current}
            memo={loaded?.memo}
            genreText={genreText}
            appealText={translations.text('circle_appeal', current.circle_appeal)}
            tagsText={translations.text('tags', current.tags)}
          />
          {userId && loaded?.colour && current.twitter_id && <ShinagakiImages key={`shinagaki:${current.id}:${current.twitter_id}`} boothId={current.id} />}
          {current.twitter_id && <SocialImages key={`twitter:${current.id}:${current.twitter_id}`} provider="twitter" boothId={current.id} />}
          {current.pixiv_id && <SocialImages key={`pixiv:${current.id}:${current.pixiv_id}`} provider="pixiv" boothId={current.id} />}
        </>}
      </Stack>}
    </>
  )

  if (isMobile) {
    return (
      <MobileDetailSheet
        key={id ?? (vacancy ? `vacancy:${vacancy.hall_group}-${vacancy.island_code}-${vacancy.booth_number}-${vacancy.booth_suffix}` : 'closed')}
        open={isOpen}
        onClose={onClose}
      >
        {content}
      </MobileDetailSheet>
    )
  }

  return (
    <Drawer anchor="right" open={isOpen} onClose={onClose}
      slotProps={{ paper: { sx: { width: 760, maxWidth: '100vw' } } }}>
      {content}
    </Drawer>
  )
}
