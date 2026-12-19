import { useMemo } from 'react'
import { Box } from '@mui/material'
import ComiketMap from '../map/ComiketMap'
import BoothDetail from '../booths/BoothDetail'
import { useAuth } from '../auth/context'
import { useShinagaki } from '../social/shinagakiContext'
import { useMapData } from '../map/useMapData'
import MapStatusOverlay from '../map/overlay/MapStatusOverlay'
import type { MapStatusAlert } from '../map/overlay/MapStatusOverlay'

export default function Map() {
  const { user } = useAuth()
  const isAdmin = Boolean(user?.isAdmin)
  const { refresh: refreshShinagaki } = useShinagaki()
  const map = useMapData({ userId: user?.id, isAdmin, refreshShinagaki })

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
    <Box sx={{
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      height: { xs: 'calc(100dvh - 108px - env(safe-area-inset-bottom))', md: 'calc(100dvh - 56px)' },
    }}>
      {map.data && map.transforms && (
        <ComiketMap
          data={map.data}
          halls={map.halls}
          transforms={map.transforms}
          onError={map.setError}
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
          onBoothClick={(hit, suffix) => { void map.selectBooth(hit, suffix) }}
          onRecalculateTransforms={isAdmin ? () => { void map.recalculateTransforms() } : undefined}
          recalculatingHalls={map.saving}
          recalculateError={isAdmin ? map.error : null}
        />
      )}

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
    </Box>
  )
}
