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
import { pickDayByDate } from '../locations/eventDay'
import { recordActivity } from '../activity'

const noFavorites: MapFavorite[] = []

interface StaticMapCache {
  data: OsmMapData
  halls: MapHall[]
  transforms: HallTransforms
}

let cachedStaticMap: StaticMapCache | null = null
let cachedDays: BoothDays | null = null
const mapDataCache = new Map<string, MapBoothData>()

function initialDayFor(source: BoothDays | null): string {
  if (!source?.days.length) return ''
  return pickDayByDate(source.days, source.event?.startDate)?.weekday ?? source.days[0]!.weekday
}

function parseMapInWorker(
  osmText: string,
  finalData: unknown,
  transformData: unknown,
  signal: AbortSignal,
): Promise<StaticMapCache> {
  if (typeof Worker === 'undefined') {
    const data = parseOsm(osmText)
    const halls = parseHalls(finalData)
    const transforms = parseHallTransforms(transformData, halls)
    return Promise.resolve({ data, halls, transforms })
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./mapParseWorker.ts', import.meta.url), { type: 'module' })
    const cleanup = () => {
      signal.removeEventListener('abort', onAbort)
      worker.terminate()
    }
    const onAbort = () => {
      cleanup()
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    worker.onmessage = (event: MessageEvent<{ ok: true; data: OsmMapData; halls: MapHall[]; transforms: HallTransforms } | { ok: false; message: string }>) => {
      cleanup()
      if (event.data.ok) {
        resolve({ data: event.data.data, halls: event.data.halls, transforms: event.data.transforms })
      } else {
        reject(new Error(event.data.message))
      }
    }
    worker.onerror = event => {
      cleanup()
      reject(new Error(event.message || '地图数据解析失败'))
    }
    worker.postMessage({ osmText, finalData, transformData })
  })
}

interface Options {
  userId?: string
  isAdmin: boolean
  refreshShinagaki: () => Promise<void> | void
}

export function useMapData({ userId, isAdmin, refreshShinagaki }: Options) {
  const [data, setData] = useState<OsmMapData | null>(() => cachedStaticMap?.data ?? null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [halls, setHalls] = useState<MapHall[]>(() => cachedStaticMap?.halls ?? [])
  const [transforms, setTransforms] = useState<HallTransforms | null>(() => cachedStaticMap?.transforms ?? null)
  const [saving, setSaving] = useState(false)
  const [options, setOptions] = useState<BoothDays | null>(() => cachedDays)
  const [weekday, setWeekday] = useState(() => initialDayFor(cachedDays))
  const [circles, setCircles] = useState<Detail[]>([])
  const [selected, setSelected] = useState<Detail | null>(null)
  const [vacancy, setVacancy] = useState<MapVacancy | null>(null)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [lookingUp, setLookingUp] = useState(false)
  const [dayAttempt, setDayAttempt] = useState(0)
  const [mapAttempt, setMapAttempt] = useState(0)
  const [preload, setPreload] = useState<{ eventId: string; weekday: string; data: MapBoothData } | null>(() => {
    const initialEvent = cachedDays?.event?.eventId
    const initialDay = initialDayFor(cachedDays)
    if (initialEvent && initialDay) {
      const hit = mapDataCache.get(`${initialEvent}:${initialDay}`)
      if (hit) return { eventId: initialEvent, weekday: initialDay, data: hit }
    }
    return null
  })
  const [preloadError, setPreloadError] = useState<string | null>(null)
  const [favoriteAttempt, setFavoriteAttempt] = useState(0)
  const [favorites, setFavorites] = useState<{
    scope: string; items: MapFavorite[]; error: string | null
  } | null>(null)

  const eventId = options?.event?.eventId
  const favoriteScope = JSON.stringify([userId, eventId, weekday])
  const personal = userId && favorites?.scope === favoriteScope ? favorites : null
  const highlights = useMemo(() => favoriteHighlights(halls, personal?.items ?? noFavorites), [halls, personal])
  const boothData = (preload?.eventId === eventId && preload?.weekday === weekday ? preload.data : null)
    ?? (eventId && weekday ? (mapDataCache.get(`${eventId}:${weekday}`) ?? null) : null)
  const lookup = useRef<AbortController | null>(null)
  const lastHit = useRef<{ hit: MapBoothHit; suffix?: RouteListBooth['suffix'] } | null>(null)
  const locationLookup = useMemo(() => new MapBoothLookup(eventId ?? '', weekday), [eventId, weekday])

  useEffect(() => () => locationLookup.dispose(), [locationLookup])

  useEffect(() => {
    if (cachedDays && dayAttempt === 0) return
    const controller = new AbortController()
    void readBoothApi<BoothDays>('/days', controller.signal).then(result => {
      if (controller.signal.aborted) return
      cachedDays = result
      setOptions(result)
      setWeekday(previous => previous || initialDayFor(result))
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      console.error('Map day options failed:', reason)
      setLookupError(reason instanceof Error ? reason.message : '日目读取失败')
    })
    return () => { controller.abort(); lookup.current?.abort() }
  }, [dayAttempt])

  useEffect(() => {
    if (!eventId || !weekday) return
    const key = `${eventId}:${weekday}`
    if (mapDataCache.has(key) && mapAttempt === 0) return
    const controller = new AbortController()
    const query = new URLSearchParams({ eventId, weekday })
    void readBoothApi<MapBoothData>(`/map-data?${query}`, controller.signal).then(next => {
      if (controller.signal.aborted) return
      mapDataCache.set(key, next)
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
    if (cachedStaticMap && attempt === 0) return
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
        const parsed = await parseMapInWorker(osmText, finalData, transformData, controller.signal)
        if (active) {
          cachedStaticMap = parsed
          for (const warning of parsed.data.warnings) console.warn('OSM geometry:', warning)
          setData(parsed.data)
          setHalls(parsed.halls)
          setTransforms(parsed.transforms)
        }
      } catch (reason) {
        if (active && !controller.signal.aborted) {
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
      cachedStaticMap = null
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
      if (cachedStaticMap) {
        cachedStaticMap = { ...cachedStaticMap, transforms: recalculated.transforms }
      }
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
      cachedDays = null
      setDayAttempt(value => value + 1)
    }
  }

  return {
    data,
    error,
    setError,
    retryMap: () => { cachedStaticMap = null; setError(null); setAttempt(value => value + 1) },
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
    retryPreload: () => {
      if (eventId && weekday) mapDataCache.delete(`${eventId}:${weekday}`)
      setPreloadError(null)
      setMapAttempt(value => value + 1)
    },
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
