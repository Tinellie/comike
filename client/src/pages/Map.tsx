import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Fade } from '@mui/material'
import { useOutletContext } from 'react-router-dom'
import ComiketMap from '../map/ComiketMap'
import type { MapCorporateBoothHit } from '../map/ComiketMapLayer'
import BoothDetail from '../booths/BoothDetail'
import CorporateBoothDetail from '../booths/CorporateBoothDetail'
import { useAuth } from '../auth/context'
import { useShinagaki } from '../social/shinagakiContext'
import type { AppLayoutOutletContext } from '../layout/AppLayout'
import { useMapData } from '../map/useMapData'
import MapStatusOverlay from '../map/overlay/MapStatusOverlay'
import type { MapStatusAlert } from '../map/overlay/MapStatusOverlay'

export default function Map() {
  const { user } = useAuth()
  const { chromeHidden, hideChrome, showChrome } = useOutletContext<AppLayoutOutletContext>()
  const isAdmin = Boolean(user?.isAdmin)
  const { setEventId: setShinagakiEventId, refresh: refreshShinagaki } = useShinagaki()
  const map = useMapData({ userId: user?.id, isAdmin, refreshShinagaki })
  useEffect(() => {
    if (map.eventId) setShinagakiEventId(map.eventId)
  }, [map.eventId, setShinagakiEventId])
  const [hintVisible, setHintVisible] = useState(false)
  const [selectedCorporateBooth, setSelectedCorporateBooth] = useState<MapCorporateBoothHit | null>(null)
  const hintTimer = useRef<number | undefined>(undefined)
  const collapsedAt = useRef(0)

  useEffect(() => () => window.clearTimeout(hintTimer.current), [])

  const handleHideChrome = useCallback(() => {
    if (chromeHidden) return
    collapsedAt.current = Date.now()
    hideChrome()
    setHintVisible(true)
    window.clearTimeout(hintTimer.current)
    hintTimer.current = window.setTimeout(() => setHintVisible(false), 2000)
  }, [chromeHidden, hideChrome])

  const handleShowChrome = useCallback(() => {
    if (Date.now() - collapsedAt.current < 350) return
    window.clearTimeout(hintTimer.current)
    setHintVisible(false)
    showChrome()
  }, [showChrome])

  const loadingLabel = map.lookingUp
    ? '查询地图社团'
    : (map.eventId && map.weekday && !map.boothData && !map.preloadError)
      ? '预加载地图摊位'
      : (user?.id && map.eventId && map.weekday && !map.favoritesLoaded)
        ? '加载收藏摊位高亮'
        : null

  const alerts = useMemo<MapStatusAlert[]>(() => {
    const list: MapStatusAlert[] = []
    if (!isAdmin && map.error) {
      list.push({ id: 'map-error', severity: 'error', message: map.error, onRetry: map.retryMap })
    }
    if (isAdmin && map.boothData && !map.boothData.vacancyReady) {
      list.push({ id: 'vacancy-missing', severity: 'warning', message: '请在 Crawler 整理 vacancies 数据，以加载空位合并背景。' })
    }
    if (map.preloadError) {
      list.push({ id: 'preload-error', severity: 'warning', message: map.preloadError, onRetry: map.retryPreload })
    }
    if (map.favoritesError) {
      list.push({ id: 'favorites-error', severity: 'warning', message: map.favoritesError, onRetry: map.retryFavorites })
    }
    if (map.highlights.unmatched > 0) {
      list.push({
        id: 'favorites-unmatched',
        severity: 'warning',
        message: `${map.highlights.unmatched} 个收藏摊位的位置或半摊位分割无法匹配当前地图，未绘制高亮。`,
      })
    }
    if (map.lookupError) {
      list.push({ id: 'lookup-error', severity: 'warning', message: map.lookupError, onRetry: map.retryLookup })
    }
    return list
  }, [
    isAdmin,
    map.error,
    map.retryMap,
    map.boothData,
    map.preloadError,
    map.retryPreload,
    map.favoritesError,
    map.retryFavorites,
    map.highlights.unmatched,
    map.lookupError,
    map.retryLookup,
  ])

  return (
    <Box
      onPointerDownCapture={() => {
        if (!chromeHidden) handleHideChrome()
      }}
      sx={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        height: '100dvh',
      }}
    >
      {map.data && map.transforms && (
        <ComiketMap
          data={map.data}
          halls={map.halls}
          transforms={map.transforms}
          onError={map.setError}
          chromeHidden={chromeHidden}
          onDoubleClick={handleShowChrome}
          boothData={map.boothData}
          favoriteHighlights={map.highlights}
          favorites={map.favorites}
          favoriteScope={map.favoriteScope}
          eventId={map.eventId}
          favoritesReady={map.favoritesReady}
          onRecolourFavorite={map.recolourFavorite}
          userId={user?.id}
          loadBooth={map.locationLookup.preview}
          loadBoothDetails={map.locationLookup.load}
          days={map.days}
          weekday={map.weekday}
          onDayChange={map.changeDay}
          onBoothClick={(hit, suffix) => { setSelectedCorporateBooth(null); void map.selectBooth(hit, suffix) }}
          onCorporateBoothClick={hit => { map.clearSelection(); setSelectedCorporateBooth(hit) }}
          onRecalculateTransforms={isAdmin ? () => { void map.recalculateTransforms() } : undefined}
          recalculatingHalls={map.saving}
          recalculateError={isAdmin ? map.error : null}
        />
      )}

      <Fade in={hintVisible && chromeHidden}>
        <Box
          role="status"
          sx={{
            position: 'absolute',
            bottom: { xs: 96, md: 64 },
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 4,
            pointerEvents: 'none',
            bgcolor: 'rgba(24, 24, 27, 0.78)',
            color: '#fff',
            borderRadius: 999,
            px: 1.75,
            py: 0.5,
            fontSize: '0.75rem',
            lineHeight: 1.4,
            whiteSpace: 'nowrap',
            backdropFilter: 'blur(6px)',
          }}
        >
          双击展开
        </Box>
      </Fade>

      <MapStatusOverlay loadingLabel={loadingLabel} alerts={alerts} />

      <BoothDetail
        key={map.selected?.id ?? 'no-circle'}
        booth={map.selected}
        vacancy={map.vacancy}
        initialDetail={map.selected}
        alternatives={map.circles}
        onSelect={circle => map.setSelected(map.circles.find(item => item.id === circle.id) ?? null)}
        onClose={map.clearSelection}
      />

      <CorporateBoothDetail
        booth={selectedCorporateBooth}
        onClose={() => setSelectedCorporateBooth(null)}
      />
    </Box>
  )
}
