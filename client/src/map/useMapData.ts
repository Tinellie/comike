import { useEffect, useMemo, useRef, useState } from 'react'
import { parseOsm } from './basemap/osm'
import type { OsmMapData } from './basemap/osm'
import { parseHalls, parseHallTransforms } from './hall/halls'
import type { HallTransforms, MapHall } from './hall/halls'
import { recalculateHallTransforms } from './hall/hallPreparation'
import type { MapBoothHit, RouteListBooth } from './ComiketMapLayer'
import { readBoothApi, saveBoothFavorite } from '../booths/api'
import type { BoothDays, BoothDetail as Detail, MapBoothData, MapFavorite, MapVacancy } from '../booths/api'
import { MapBoothLookup } from './booth/boothLookup'
import { favoriteHighlights, updateMapFavorite } from './booth/favoriteHighlights'
import { recordActivity } from '../activity'

const noFavorites: MapFavorite[] = []

interface Options {
  userId?: string
  isAdmin: boolean
  refreshShinagaki: () => Promise<void> | void
}

export function useMapData({ userId, isAdmin, refreshShinagaki }: Options) {
  const [data, setData] = useState<OsmMapData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [halls, setHalls] = useState<MapHall[]>([])
  const [transforms, setTransforms] = useState<HallTransforms | null>(null)
  const [saving, setSaving] = useState(false)
  const [options, setOptions] = useState<BoothDays | null>(null)
  const [weekday, setWeekday] = useState('')
  const [circles, setCircles] = useState<Detail[]>([])
  const [selected, setSelected] = useState<Detail | null>(null)
  const [vacancy, setVacancy] = useState<MapVacancy | null>(null)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [lookingUp, setLookingUp] = useState(false)
  const [dayAttempt, setDayAttempt] = useState(0)
  const [mapAttempt, setMapAttempt] = useState(0)
  const [preload, setPreload] = useState<{ eventId: string; weekday: string; data: MapBoothData } | null>(null)
  const [preloadError, setPreloadError] = useState<string | null>(null)
  const [favoriteAttempt, setFavoriteAttempt] = useState(0)
  const [favorites, setFavorites] = useState<{
    scope: string; items: MapFavorite[]; error: string | null
  } | null>(null)

  const eventId = options?.event?.eventId
  const favoriteScope = JSON.stringify([userId, eventId, weekday])
  const personal = userId && favorites?.scope === favoriteScope ? favorites : null
  const highlights = useMemo(() => favoriteHighlights(halls, personal?.items ?? noFavorites), [halls, personal])
  const boothData = preload?.eventId === eventId && preload?.weekday === weekday ? preload.data : null
  const lookup = useRef<AbortController | null>(null)
  const lastHit = useRef<{ hit: MapBoothHit; suffix?: RouteListBooth['suffix'] } | null>(null)
  const locationLookup = useMemo(() => new MapBoothLookup(eventId ?? '', weekday), [eventId, weekday])

  useEffect(() => () => locationLookup.dispose(), [locationLookup])

  useEffect(() => {
    const controller = new AbortController()
    void readBoothApi<BoothDays>('/days', controller.signal).then(result => {
      if (controller.signal.aborted) return
      setOptions(result)
      setWeekday(result.days[0]?.weekday ?? '')
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      console.error('Map day options failed:', reason)
      setLookupError(reason instanceof Error ? reason.message : '日目读取失败')
    })
    return () => { controller.abort(); lookup.current?.abort() }
  }, [dayAttempt])

  useEffect(() => {
    if (!eventId || !weekday) return
    const controller = new AbortController()
    const query = new URLSearchParams({ eventId, weekday })
    void readBoothApi<MapBoothData>(`/map-data?${query}`, controller.signal).then(next => {
      if (controller.signal.aborted) return
      setPreload({ eventId, weekday, data: next })
      setPreloadError(null)
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      console.error('Map booth preload failed:', reason)
      setPreloadError(reason instanceof Error ? reason.message : '地图摊位预加载失败')
    })
    return () => controller.abort()
  }, [eventId, weekday, mapAttempt])

  useEffect(() => {
    if (!userId || !eventId || !weekday) return
    const controller = new AbortController()
    const query = new URLSearchParams({ eventId, weekday })
    void readBoothApi<{ favorites: MapFavorite[] }>(`/map-favorites?${query}`, controller.signal).then(result => {
      if (!controller.signal.aborted) setFavorites({ scope: favoriteScope, items: result.favorites, error: null })
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      console.error('Personal map favorites loading failed:', reason)
      setFavorites({ scope: favoriteScope, items: [], error: reason instanceof Error ? reason.message : '收藏摊位位置读取失败' })
    })
    return () => controller.abort()
  }, [userId, eventId, weekday, favoriteScope, favoriteAttempt])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    async function load() {
      try {
        const [response, finalResponse, transformResponse] = await Promise.all([
          fetch('/api/map/osm-map.osm', { signal: controller.signal }),
          fetch('/api/map/final.json', { signal: controller.signal }),
          fetch('/api/map/hall-transforms.json', { signal: controller.signal }),
        ])
        if (!response.ok) throw new Error(`OSM 地图加载失败（HTTP ${response.status}）`)
        if (!finalResponse.ok) throw new Error(`Hall 最终数据加载失败（HTTP ${finalResponse.status}）`)
        if (!transformResponse.ok) throw new Error(`Hall 变换配置加载失败（HTTP ${transformResponse.status}）`)
        const [osmText, finalData, transformData] = await Promise.all([
          response.text(), finalResponse.json(), transformResponse.json(),
        ])
        const map = parseOsm(osmText)
        const loadedHalls = parseHalls(finalData)
        const loadedTransforms = parseHallTransforms(transformData, loadedHalls)
        if (active) {
          for (const warning of map.warnings) console.warn('OSM geometry:', warning)
          setData(map)
          setHalls(loadedHalls)
          setTransforms(loadedTransforms)
        }
      } catch (reason) {
        if (active) {
          console.error('OSM map loading failed:', reason)
          setError(reason instanceof Error ? reason.message : 'OSM 地图加载失败')
        }
      }
    }
    void load()
    return () => {
      active = false
      controller.abort()
    }
  }, [attempt])

  function changeDay(value: string) {
    recordActivity('地图设置', `日期 ${value}`)
    lookup.current?.abort()
    lastHit.current = null
    setPreloadError(null)
    setWeekday(value)
    setSelected(null)
    setVacancy(null)
    setCircles([])
    setLookingUp(false)
    setLookupError(null)
  }

  async function recolourFavorite(booth: Detail, colour: string | null) {
    if (!personal || personal.error) throw new Error('收藏数据尚未加载，请重试')
    const favorite = personal.items.find(item => item.boothId === booth.id)
    if ((favorite?.colour ?? null) === colour) return
    const saved = await saveBoothFavorite(booth.id, { colour })
    if (saved.colour !== colour) throw new Error('收藏颜色未保存')
    setFavorites(previous => previous?.scope === favoriteScope
      ? { ...previous, items: updateMapFavorite(previous.items, booth, colour) } : previous)
    void refreshShinagaki()
  }

  async function selectBooth(hit: MapBoothHit, suffix?: RouteListBooth['suffix']) {
    lookup.current?.abort()
    lastHit.current = { hit, suffix }
    if (!options?.event || !weekday) {
      setLookupError('没有可用的活动或日目，请先采集社团数据')
      return
    }
    const controller = new AbortController()
    lookup.current = controller
    setLookingUp(true)
    setLookupError(null)
    setSelected(null)
    setVacancy(null)
    setCircles([])
    try {
      const result = await locationLookup.load(hit)
      if (controller.signal.aborted) return
      setCircles(result.circles)
      setSelected(result.circles.find(circle => circle.booth_suffix === suffix) ?? result.circles[0] ?? null)
      setVacancy(result.vacancy)
      if (!result.circles.length && !result.vacancy) {
        setLookupError('此位置没有社团记录或已保存的空位记录，请完成采集并重新执行地图比对')
      }
    } catch (reason) {
      if (controller.signal.aborted) return
      console.error('Map booth lookup failed:', reason)
      setLookupError(reason instanceof Error ? reason.message : '地图位置查询失败')
    } finally {
      if (!controller.signal.aborted) setLookingUp(false)
    }
  }

  async function recalculateTransforms() {
    if (!isAdmin) {
      setError('重新计算全部 Hall 需要管理员权限')
      return
    }
    if (saving) return
    if (!data) {
      setError(null)
      setAttempt(value => value + 1)
      return
    }
    if (!transforms) return
    setSaving(true)
    try {
      const recalculated = recalculateHallTransforms(halls, transforms, data)
      const response = await fetch('/api/map/hall-transforms.json', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(recalculated.transforms),
      })
      if (!response.ok) throw new Error(`Hall 变换保存失败（HTTP ${response.status}）`)
      setTransforms(recalculated.transforms)
      setError(null)
    } catch (reason) {
      console.error('Hall transform recalculation/save failed:', reason)
      setError(reason instanceof Error ? reason.message : 'Hall 变换重新计算或保存失败')
    } finally {
      setSaving(false)
    }
  }

  function retryLookup() {
    setLookupError(null)
    if (options?.event && weekday && lastHit.current) {
      void selectBooth(lastHit.current.hit, lastHit.current.suffix)
    } else {
      setDayAttempt(value => value + 1)
    }
  }

  return {
    data,
    error,
    setError,
    retryMap: () => { setError(null); setAttempt(value => value + 1) },
    halls,
    transforms,
    saving,
    recalculateTransforms,
    days: options?.days ?? [],
    weekday,
    eventId,
    changeDay,
    boothData,
    preloadError,
    retryPreload: () => { setPreloadError(null); setMapAttempt(value => value + 1) },
    favoriteScope,
    favorites: personal?.items ?? noFavorites,
    favoritesLoaded: Boolean(personal),
    favoritesReady: Boolean(personal && !personal.error),
    favoritesError: personal?.error ?? null,
    retryFavorites: () => { setFavorites(null); setFavoriteAttempt(value => value + 1) },
    highlights,
    recolourFavorite,
    locationLookup,
    circles,
    selected,
    setSelected,
    vacancy,
    clearSelection: () => { setSelected(null); setVacancy(null); setCircles([]) },
    lookingUp,
    lookupError,
    retryLookup,
    selectBooth,
  }
}
