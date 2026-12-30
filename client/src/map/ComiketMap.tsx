import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { Box } from '@mui/material'
import type { OsmMapData } from './basemap/osm'
import { ComiketMapLayer } from './ComiketMapLayer'
import type { MapBoothHit, MapCorporateBoothHit, RouteListBooth, RouteListStop } from './ComiketMapLayer'
import type { HallTransforms, MapHall } from './hall/halls'
import { defaultHallDisplay } from './hall/HallMapLayer'
import { buildCorporateMapPlacement } from './hall/corporatePlacement'
import type { CorporateManifestInput } from './hall/corporatePlacement'
import OsmBasemap from './basemap/OsmBasemap'
import type { BasemapRenderer, BasemapLayer, MapPointer } from './basemap/BasemapRenderer'
import { mapStyle, onewayTriangles } from './style'
import type { BoothDetail, GenreBoothLocation, MapBoothData, MapBoothLocation, MapFavorite } from '../booths/api'
import { readBoothApi } from '../booths/api'
import BoothHoverPreview from './booth/BoothHoverPreview'
import type { BoothHoverHandle } from './booth/BoothHoverPreview'
import CompactBoothPreview from './booth/CompactBoothPreview'
import CorporateBoothHoverPreview from './booth/CorporateBoothHoverPreview'
import { fetchCorporateBooths } from '../booths/corporateApi'
import type { CorporateBoothSummary } from '../booths/corporateApi'
import { mapBoothKey } from './booth/boothLookup'
import type { FavoriteHighlights } from './booth/favoriteHighlights'
import type { PlannerSide } from './planner/navigation'
import RouteList from './planner/RouteList'
import MobileMapPlanList from './planner/MobileMapPlanList'
import { readSavedRoute, routeFromStops, saveRoute, savedStopKey } from './planner/savedRoute'
import type { SavedRoute } from './planner/savedRoute'
import { fetchCurrentPlan, fetchHiddenStopKeys, updatePlanItem } from '../plans/api'
import type { PlanBoothItem, PlanData, PlanItemPatch } from '../plans/api'
import PlanItemEditor from '../plans/PlanItemEditor'
import { usePdfImages } from './settings/usePdfImages'
import { useMapBoothImages } from './settings/useMapBoothImages'
import MapTopBar from './settings/MapTopBar'
import MapOverlayLayout from './overlay/MapOverlayLayout'
import { invalidCoefficient, usePlannerColours } from './planner/usePlannerColours'
import PlannerPanel from './planner/PlannerPanel'
import type { RouteSaveError } from './planner/PlannerPanel'
import RecalculateDialog from './planner/RecalculateDialog'
import FavoriteColourMenu from './booth/FavoriteColourMenu'
import { useLocationSettings } from '../locations/context'
import { useAuth } from '../auth/context'
import { setBoothGenreIcon } from '../genres/iconApi'
import { recordActivity } from '../activity'

const comiketStyle = {
  feature: mapStyle,
  arrows: (feature: OsmMapData['features'][number], metersPerUnit: number) =>
    onewayTriangles(feature.paths, feature.tags, metersPerUnit),
}

const noCorporateFavorites: ReadonlyMap<string, string> = new Map()

interface ComiketMapProps {
  data: OsmMapData
  halls: MapHall[]
  transforms: HallTransforms
  onError: (message: string) => void
  onBoothClick: (hit: MapBoothHit, suffix?: RouteListBooth['suffix']) => void
  onCorporateBoothClick?: (hit: MapCorporateBoothHit) => void
  days: { weekday: string; label: string }[]
  weekday: string
  onDayChange: (weekday: string) => void
  boothData: MapBoothData | null
  favoriteHighlights: FavoriteHighlights
  favorites: MapFavorite[]
  corporateFavorites?: ReadonlyMap<string, string>
  onRecolourCorporateFavorite?: (hit: MapCorporateBoothHit, colour: string | null) => Promise<void>
  favoriteScope: string
  eventId?: string
  favoritesReady: boolean
  onRecolourFavorite: (booth: BoothDetail, colour: string | null) => Promise<void>
  userId?: string
  loadBooth: (hit: MapBoothHit) => Promise<MapBoothLocation>
  loadBoothDetails: (hit: MapBoothHit) => Promise<MapBoothLocation>
  onRecalculateTransforms?: () => void
  recalculatingHalls?: boolean
  recalculateError?: string | null
  chromeHidden?: boolean
  onDoubleClick?: () => void
}

export default function ComiketMap({
  data, halls, transforms, onError, onBoothClick, onCorporateBoothClick, days, weekday, onDayChange, boothData,
  favoriteHighlights, favorites, corporateFavorites = noCorporateFavorites, onRecolourCorporateFavorite,
  favoriteScope, eventId, favoritesReady, onRecolourFavorite,
  userId, loadBooth, loadBoothDetails, onRecalculateTransforms, recalculatingHalls, recalculateError,
  chromeHidden = false,
  onDoubleClick,
}: ComiketMapProps) {
  const { annotateKana } = useLocationSettings()
  const { user } = useAuth()
  const isAdmin = Boolean(user?.isAdmin)
  const annotationState = useRef(annotateKana)
  const routeCanvasRef = useRef<HTMLCanvasElement>(null)
  const boothImageCanvasRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<ComiketMapLayer | null>(null)
  const hallState = useRef({ halls, transforms })
  const [levels, setLevels] = useState<number[]>([1, 2])
  const previousLevelsRef = useRef<number[]>([1, 2])
  const [corporateMode, setCorporateMode] = useState(false)
  const [corporateManifest, setCorporateManifest] = useState<CorporateManifestInput | null>(null)
  const [corporateBooths, setCorporateBooths] = useState<CorporateBoothSummary[] | null>(null)
  const [hoverLabel, setHoverLabel] = useState('')
  const [mapHover, setMapHover] = useState<{ hit: MapBoothHit; colour?: string } | null>(null)
  const [corporateHover, setCorporateHover] = useState<{ hit: MapCorporateBoothHit; colour?: string } | null>(null)
  const [selectedGenres, setSelectedGenres] = useState<string[] | null>([])
  const genreEnabled = selectedGenres === null || selectedGenres.length > 0
  const [genreFocus, setGenreFocus] = useState<{
    scope: string; data: MapBoothData | null; loading: boolean; error: string | null
  } | null>(null)
  const genreFocusScope = JSON.stringify([eventId, weekday, levels, isAdmin, genreEnabled])
  const currentGenreFocus = genreFocus?.scope === genreFocusScope && genreFocus.data === boothData ? genreFocus : null
  const genreFocusRequest = useRef<AbortController | null>(null)
  const genreState = useRef({ enabled: genreEnabled, selected: selectedGenres })
  const tooltipRef = useRef<BoothHoverHandle | null>(null)
  const corporateTooltipRef = useRef<BoothHoverHandle | null>(null)
  const [pdfVisible, setPdfVisible] = useState(false)
  const [boothImagesEnabled, setBoothImagesEnabled] = useState(true)
  const [boothImagesReady, setBoothImagesReady] = useState(false)
  useEffect(() => {
    if (!boothData) return
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(() => setBoothImagesReady(true), { timeout: 600 })
      return () => cancelIdleCallback(id)
    }
    const timer = window.setTimeout(() => setBoothImagesReady(true), 150)
    return () => window.clearTimeout(timer)
  }, [boothData])
  const boothImages = useMapBoothImages(eventId, weekday, boothImagesEnabled && boothImagesReady)
  const boothImageState = useRef({ rows: boothImages.rows, reportError: boothImages.reportError })
  const [routesVisible, setRoutesVisible] = useState(false)
  const routesState = useRef(routesVisible)
  const [selectedRoutes, setSelectedRoutes] = useState<ReadonlySet<string>>(() => new Set())
  const selectedRoutesState = useRef(selectedRoutes)
  const [mobilePlannerOpen, setMobilePlannerOpen] = useState(false)
  const [plannerSide, setPlannerSide] = useState<PlannerSide>('東')
  const [routeStops, setRouteStops] = useState<RouteListStop[]>([])
  const routeStopsRef = useRef<RouteListStop[]>([])
  const [routeEnabled, setRouteEnabled] = useState(true)
  const [routePulsesEnabled, setRoutePulsesEnabled] = useState(true)
  const routePulsesState = useRef(routePulsesEnabled)
  const [routeLoad, setRouteLoad] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [routeLoadError, setRouteLoadError] = useState<string | null>(null)
  const [routeAttempt, setRouteAttempt] = useState(0)
  const routeFetchKey = `${favoriteScope}:${routeAttempt}`
  const [fetchedRoute, setFetchedRoute] = useState<{
    key: string
    route: SavedRoute | null
    hiddenStopKeys: string[]
    error: string | null
  } | null>(null)
  const [hasRoute, setHasRoute] = useState(false)
  const [recalculateScope, setRecalculateScope] = useState<string | null>(null)
  const [routeSaveErrors, setRouteSaveErrors] = useState<ReadonlyMap<string, RouteSaveError>>(() => new Map())
  const routeSaves = useRef(new Map<string, Promise<void>>())
  const routeHistory = useRef<{ entries: SavedRoute[]; index: number }>({ entries: [], index: -1 })
  const [selectedRouteStop, setSelectedRouteStop] = useState<string | null>(null)
  const routeUser = useRef(userId)
  const altClickHandler = useRef<(hit: MapBoothHit | null, point: MapPointer) => void>(() => {})
  const routeKeyHandler = useRef<(event: KeyboardEvent) => boolean>(() => false)
  const [inspectedStop, setInspectedStop] = useState<RouteListStop | null>(null)
  const [autoVisibleStops, setAutoVisibleStops] = useState<
    Array<{ stop: RouteListBooth; anchor: { x: number; y: number }; zIndexOffset: number }>
  >([])
  const autoVisibleKeyRef = useRef('')
  const autoTooltipRefs = useRef(new Map<string, BoothHoverHandle | null>())
  const [planState, setPlanState] = useState<{ key: string; plan: PlanData | null } | null>(null)
  const [planRevision, setPlanRevision] = useState(0)
  const [planEditor, setPlanEditor] = useState<{ item: PlanBoothItem; anchor: HTMLElement } | null>(null)
  const planScopeKey = `${userId ?? ''}:${eventId ?? ''}`
  const activePlan = planState?.key === planScopeKey ? planState.plan : null

  useEffect(() => {
    if (!userId || !eventId || !routeEnabled) return
    const controller = new AbortController()
    void fetchCurrentPlan(eventId, controller.signal)
      .then(plan => {
        if (!controller.signal.aborted) setPlanState({ key: planScopeKey, plan })
      })
      .catch(() => {
        if (!controller.signal.aborted) setPlanState({ key: planScopeKey, plan: null })
      })
    return () => controller.abort()
  }, [userId, eventId, routeEnabled, planScopeKey])

  const planItemByStopKey = useMemo(() => {
    const map = new Map<string, PlanBoothItem>()
    for (const item of activePlan?.items ?? []) {
      if (weekday && item.weekday !== weekday) continue
      map.set(item.stopKey, item)
    }
    return map
  }, [activePlan, weekday])
  const [colourMenu, setColourMenu] = useState<{
    scope: string; hit: MapBoothHit; suffix?: RouteListBooth['suffix']; booth?: BoothDetail; left: number; top: number; saving?: boolean; error?: string
    loading?: boolean; imageCount?: number
  } | null>(null)
  const [corporateMenu, setCorporateMenu] = useState<{
    hit: MapCorporateBoothHit; left: number; top: number; saving?: boolean; error?: string
  } | null>(null)
  const currentMenu = colourMenu?.scope === favoriteScope ? colourMenu : null
  const menuFavorite = favorites.find(favorite => favorite.boothId === currentMenu?.booth?.id)
  const hoverHit = mapHover?.hit
  const hoveredRouteStop = hoverHit && (routeStops.find(stop => stop.kind === 'booth' && stop.suffix === hoverHit.suffix
    && mapBoothKey(stop.hit) === mapBoothKey(hoverHit))
    ?? routeStops.find(stop => stop.kind === 'booth' && stop.suffix === 'ab'
      && mapBoothKey({ ...stop.hit, suffix: hoverHit.suffix }) === mapBoothKey(hoverHit)))
  const [reorderError, setReorderError] = useState<string | null>(null)
  const plannerColours = usePlannerColours(userId)
  const { colourConfig, drafts, retry: retryColours } = plannerColours
  const calculationDisabled = !userId || !eventId || !weekday || !favoritesReady
    || (routeEnabled && (routeLoad === 'loading' || (routeLoad === 'error' && !hasRoute)))
    || !colourConfig || Boolean(colourConfig.error)
    || colourConfig.colours.some(({ colour, coefficient }) => invalidCoefficient(drafts?.get(colour) ?? String(coefficient)))
  const [plannerIssue, setPlannerIssue] = useState<{ message: string; favorites: FavoriteHighlights; transforms: HallTransforms } | null>(null)
  const { images: pdfImages, error: pdfError, clearError: clearPdfError, retry: retryPdf } = usePdfImages(halls, pdfVisible)
  const pdfState = useRef<ReadonlyMap<MapHall, HTMLImageElement>>(new Map())
  const levelsState = useRef(levels)
  const clickHandler = useRef(onBoothClick)
  const corporateClickHandler = useRef(onCorporateBoothClick)
  const boothState = useRef(boothData)
  const favoriteState = useRef(favoriteHighlights)
  const previousFavoriteScope = useRef(favoriteScope)
  useEffect(() => { clickHandler.current = onBoothClick }, [onBoothClick])
  useEffect(() => { corporateClickHandler.current = onCorporateBoothClick }, [onCorporateBoothClick])
  useEffect(() => () => {
    genreFocusRequest.current?.abort()
    rendererRef.current?.clearGenreMarker()
  }, [eventId, weekday, boothData, halls, transforms, levels, isAdmin, genreEnabled])
  useEffect(() => {
    routeUser.current = userId
    return () => { routeUser.current = undefined }
  }, [userId])

  function persistRoute(route: SavedRoute, owner = userId, event = eventId, day = weekday, scope = favoriteScope,
    onSuccess?: () => void) {
    if (!owner || !event || !day) {
      setRouteLoadError('路线保存需要登录并选择活动日期')
      return
    }
    setRouteSaveErrors(previous => {
      const error = previous.get(scope)
      if (!error) return previous
      return new Map(previous).set(scope, { ...error, route })
    })
    const previous = routeSaves.current.get(scope)
    const write = async () => {
      if (routeUser.current !== owner) throw new Error('用户已切换，未保存的路线不能写入其他账号')
      await saveRoute(owner, event, day, route)
    }
    const pending = previous ? previous.then(write, write) : write()
    routeSaves.current.set(scope, pending)
    void pending.then(() => {
      if (routeSaves.current.get(scope) !== pending) return
      routeSaves.current.delete(scope)
      setRouteSaveErrors(previous => {
        if (!previous.has(scope)) return previous
        const next = new Map(previous)
        next.delete(scope)
        return next
      })
      const targetKey = `${owner}:${event}`
      void fetchCurrentPlan(event).then(plan => {
        setPlanState(prev => (prev?.key === targetKey || targetKey === planScopeKey)
          ? { key: targetKey, plan }
          : prev)
        setPlanRevision(value => value + 1)
      }).catch(() => {
        // Non-fatal: keep existing local plan state if refresh fails transiently.
      })
      onSuccess?.()
    }, (reason: unknown) => {
      console.error('Map route saving failed:', reason)
      if (routeSaves.current.get(scope) !== pending) return
      routeSaves.current.delete(scope)
      setRouteSaveErrors(previous => new Map(previous).set(scope, { scope, userId: owner, eventId: event, weekday: day, route,
        message: reason instanceof Error ? reason.message : '路线保存失败' }))
    })
  }

  function patchLocalPlanItem(boothId: string, patch: Partial<PlanBoothItem>) {
    setPlanState(previous => {
      if (!previous || previous.key !== planScopeKey || !previous.plan) return previous
      return {
        ...previous,
        plan: {
          ...previous.plan,
          items: previous.plan.items.map(entry => entry.id === boothId ? { ...entry, ...patch } : entry),
        },
      }
    })
  }

  function handleUpdatePlanItem(item: PlanBoothItem, patch: PlanItemPatch) {
    if (!activePlan) return
    const rollback: Partial<PlanBoothItem> = {}
    for (const key of Object.keys(patch) as (keyof PlanItemPatch)[]) {
      rollback[key] = item[key] as never
    }
    setReorderError(null)
    patchLocalPlanItem(item.id, patch)
    void updatePlanItem(activePlan.id, item.id, patch).catch((reason: unknown) => {
      patchLocalPlanItem(item.id, rollback)
      setReorderError(reason instanceof Error ? reason.message : '更新购买项失败')
    })
  }

  function recordRoute(side: PlannerSide, reset = false) {
    const route = routeFromStops(side, routeStopsRef.current)
    if (!route.stops.length) return
    const history = routeHistory.current
    const entries = reset ? [] : history.entries.slice(0, history.index + 1)
    if (JSON.stringify(entries.at(-1)) !== JSON.stringify(route)) entries.push(route)
    routeHistory.current = { entries, index: entries.length - 1 }
    setHasRoute(true)
    persistRoute(route)
  }

  function calculateRoute() {
    const renderer = rendererRef.current
    if (!renderer) { setRouteLoadError('地图尚未就绪'); return false }
    const before = routeStopsRef.current
    const coefficients = new Map(colourConfig?.colours.map(({ colour, coefficient }) => [colour, Number(drafts?.get(colour) ?? coefficient)]))
    const message = renderer.planFavoriteRoute(plannerSide, coefficients)
    setPlannerIssue(message ? { message, favorites: favoriteHighlights, transforms } : null)
    if (routeStopsRef.current === before) return false
    recordRoute(plannerSide)
    setSelectedRouteStop(null)
    return true
  }

  function syncRoute() {
    const renderer = rendererRef.current
    if (!renderer) { setRouteLoadError('地图尚未就绪'); return }
    const coefficients = new Map(colourConfig?.colours.map(({ colour, coefficient }) => [colour, Number(drafts?.get(colour) ?? coefficient)]))
    const fallbackRoute = routeHistory.current.entries[routeHistory.current.index]
      ?? (fetchedRoute?.key === routeFetchKey ? fetchedRoute.route : null)
    const side = fallbackRoute?.side ?? plannerSide
    const result = renderer.syncFavoriteRoute(side, coefficients, fallbackRoute?.stops)
    if (result.error) {
      setPlannerIssue({ message: result.error, favorites: favoriteHighlights, transforms })
      return
    }
    setRouteLoad('ready')
    setRouteLoadError(null)
    setSelectedRouteStop(null)
    recordRoute(side)
    recordActivity('地图设置', `更新路线 +${result.added} -${result.removed}`)
    const parts: string[] = []
    if (result.added) parts.push(`新增 ${result.added} 个`)
    if (result.removed) parts.push(`移除 ${result.removed} 个`)
    if (result.skipped) parts.push(`跳过 ${result.skipped} 个不可达摊位`)
    setPlannerIssue({
      message: parts.length ? `已更新路线：${parts.join('，')}。` : '当前路线已是最新，无需更新。',
      favorites: favoriteHighlights,
      transforms,
    })
  }

  function editRoute(from: number, to: number) {
    if (routeLoad !== 'ready' || from === to) return
    const message = rendererRef.current ? rendererRef.current.reorderPlannedRoute(from, to) : '地图尚未就绪。'
    setReorderError(message)
    if (!message) {
      const current = routeHistory.current.entries[routeHistory.current.index]
      if (current) recordRoute(current.side)
    }
  }

  function removeWaypoint(index: number) {
    if (routeLoad !== 'ready') return
    const message = rendererRef.current ? rendererRef.current.removePlannedWaypoint(index) : '地图尚未就绪。'
    setReorderError(message)
    if (!message) {
      const current = routeHistory.current.entries[routeHistory.current.index]
      if (current) recordRoute(current.side)
    }
  }

  function addBoothToRoute(hit: MapBoothHit, suffix?: RouteListBooth['suffix']): string | null {
    if (routeLoad !== 'ready') return '当前路线尚未就绪。'
    const message = rendererRef.current ? rendererRef.current.addPlannedBooth(hit, suffix) : '地图尚未就绪。'
    setReorderError(message)
    if (!message) {
      const current = routeHistory.current.entries[routeHistory.current.index]
      if (current) recordRoute(current.side)
    }
    return message
  }

  function removeBoothFromRoute(index: number): string | null {
    if (routeLoad !== 'ready') return '当前路线尚未就绪。'
    const removedId = routeStopsRef.current[index]?.id
    const message = rendererRef.current ? rendererRef.current.removePlannedBooth(index) : '地图尚未就绪。'
    setReorderError(message)
    if (!message) {
      if (removedId && selectedRouteStop === removedId) setSelectedRouteStop(null)
      const current = routeHistory.current.entries[routeHistory.current.index]
      if (current) recordRoute(current.side)
    }
    return message
  }

  function travelHistory(delta: number) {
    if (!routeEnabled || routeLoad !== 'ready') return false
    const history = routeHistory.current
    const index = history.index + delta
    const route = history.entries[index]
    if (!route) return false
    const message = rendererRef.current ? rendererRef.current.planFavoriteRoute(route.side, new Map(), route.stops) : '地图尚未就绪。'
    if (message) { setReorderError(message); return true }
    routeHistory.current = { ...history, index }
    setPlannerSide(route.side)
    setSelectedRouteStop(null)
    persistRoute(route)
    return true
  }

  useEffect(() => {
    altClickHandler.current = (hit, point) => {
      if (!routeEnabled || routeLoad !== 'ready') return
      if (point.ctrlKey) {
        if (hit || !selectedRouteStop) return
        const index = routeStopsRef.current.findIndex(stop => stop.id === selectedRouteStop)
        const message = rendererRef.current ? rendererRef.current.insertPlannedWaypoint(point.screen, index) : '地图尚未就绪。'
        setReorderError(message)
        if (!message) {
          const current = routeHistory.current.entries[routeHistory.current.index]
          if (current) recordRoute(current.side)
          setSelectedRouteStop(null)
          inspectStop(null)
        }
        return
      }
      if (!hit) { setSelectedRouteStop(null); inspectStop(null); return }
      const stop = routeStopsRef.current.find(item => item.kind === 'booth' && item.hit.hallGroup === hit.hallGroup
        && item.hit.island.normalize('NFKC') === hit.island.normalize('NFKC')
        && item.hit.number.padStart(2, '0') === hit.number.padStart(2, '0')
        && (item.suffix === 'ab' || item.suffix === hit.suffix))
      if (!stop) { setReorderError('该摊位不在当前路线中'); return }
      if (!selectedRouteStop) { setSelectedRouteStop(stop.id); inspectStop(stop); return }
      const from = routeStopsRef.current.findIndex(item => item.id === stop.id)
      const first = routeStopsRef.current.findIndex(item => item.id === selectedRouteStop)
      setSelectedRouteStop(null)
      inspectStop(null)
      if (first < 0 || from === first) return
      editRoute(from, first + (from < first ? 0 : 1))
    }
    routeKeyHandler.current = event => {
      if (recalculateScope !== null || event.defaultPrevented || !event.ctrlKey || event.altKey || event.metaKey || event.key.toLowerCase() !== 'z'
        || event.repeat || event.isComposing
        || (event.target instanceof HTMLElement
          && (event.target.isContentEditable || event.target.closest('input, textarea, select, [role="textbox"], [role="combobox"]')))) return false
      return travelHistory(event.shiftKey ? 1 : -1)
    }
  })

  function openColourMenu(event: MouseEvent, hit: MapBoothHit, suffix?: RouteListBooth['suffix']) {
    if (!userId) return
    event.preventDefault()
    inspectStop(null)
    rendererRef.current?.setPointer(null)
    setMapHover(null)
    setCorporateHover(null)
    const pending = { scope: favoriteScope, hit, suffix, left: event.clientX, top: event.clientY, loading: true }
    setColourMenu(pending)
    void loadBoothDetails(hit).then(result => {
      const booth = result.circles.find(circle => circle.booth_suffix === (suffix ?? hit.suffix))
        ?? result.circles.find(circle => circle.booth_suffix === 'ab')
      if (!booth) throw new Error('此位置没有社团记录')
      setColourMenu(menu => menu === pending ? { ...pending, loading: false,
        booth, imageCount: booth.images.length } : menu)
    }).catch((reason: unknown) => {
      console.error('Context menu booth lookup failed:', reason)
      setColourMenu(menu => menu === pending ? { ...pending, loading: false,
        error: reason instanceof Error ? reason.message : '摊位读取失败' } : menu)
    })
  }

  async function chooseFavouriteColour(colour: string | null) {
    if (!currentMenu?.booth || currentMenu.saving || currentMenu.loading || !favoritesReady) return
    const pending = { ...currentMenu, saving: true, error: undefined }
    setColourMenu(pending)
    try {
      await onRecolourFavorite(currentMenu.booth, colour)
      setColourMenu(menu => menu === pending ? null : menu)
    } catch (reason) {
      console.error('Map favorite colour saving failed:', reason)
      setColourMenu(menu => menu === pending ? { ...currentMenu,
        error: reason instanceof Error ? reason.message : '收藏颜色保存失败' } : menu)
    }

  }

  function openCorporateColourMenu(event: MouseEvent, hit: MapCorporateBoothHit) {
    if (!userId || !onRecolourCorporateFavorite) return
    event.preventDefault()
    inspectStop(null)
    rendererRef.current?.setPointer(null)
    setMapHover(null)
    setCorporateHover(null)
    setColourMenu(null)
    setCorporateMenu({ hit, left: event.clientX, top: event.clientY })
  }

  async function chooseCorporateFavouriteColour(colour: string | null) {
    if (!corporateMenu || corporateMenu.saving || !onRecolourCorporateFavorite) return
    const pending = { ...corporateMenu, saving: true, error: undefined }
    setCorporateMenu(pending)
    try {
      await onRecolourCorporateFavorite(corporateMenu.hit, colour)
      setCorporateMenu(menu => menu === pending ? null : menu)
    } catch (reason) {
      console.error('Corporate favorite colour saving failed:', reason)
      setCorporateMenu(menu => menu === pending ? { ...corporateMenu,
        error: reason instanceof Error ? reason.message : '收藏颜色保存失败' } : menu)
    }
  }

  async function chooseGenreIcon(imageIndex: 1 | 2) {
    if (!isAdmin || !currentMenu?.booth || (currentMenu.imageCount ?? 0) < imageIndex
      || currentMenu.saving || currentMenu.loading) return
    const pending = { ...currentMenu, saving: true, error: undefined }
    setColourMenu(pending)
    try {
      await setBoothGenreIcon(currentMenu.booth.id, imageIndex)
      setColourMenu(menu => menu === pending ? null : menu)
    } catch (reason) {
      console.error('Manual genre icon saving failed:', reason)
      setColourMenu(menu => menu === pending ? { ...currentMenu,
        error: reason instanceof Error ? reason.message : 'Genre 头图保存失败' } : menu)
    }
  }

  async function focusGenre(key: string | null) {
    genreFocusRequest.current?.abort()
    rendererRef.current?.clearGenreMarker()
    if (key === null) {
      genreFocusRequest.current = null
      setGenreFocus(null)
      return
    }
    const controller = new AbortController()
    genreFocusRequest.current = controller
    setGenreFocus({ scope: genreFocusScope, data: boothData, loading: true, error: null })
    try {
      const renderer = rendererRef.current
      if (!renderer || !eventId || !weekday) throw new Error('地图活动或日目尚未就绪')
      const params = new URLSearchParams({ eventId, weekday, key })
      const result = await readBoothApi<{ booths: GenreBoothLocation[] }>(`/genre-locations?${params}`, controller.signal)
      if (controller.signal.aborted || renderer !== rendererRef.current) return
      const color = boothData?.genres.find(genre => genre.key === key)?.color
      if (!color) throw new Error('Genre 数据已失效，请重新加载地图')
      const warning = renderer.focusGenre(result.booths, color, isAdmin)
      if (warning) console.warn('Genre navigation:', warning)
      setGenreFocus({ scope: genreFocusScope, data: boothData, loading: false, error: warning })
    } catch (reason) {
      if (controller.signal.aborted) return
      console.error('Genre navigation failed:', reason)
      setGenreFocus({ scope: genreFocusScope, data: boothData,
        loading: false, error: reason instanceof Error ? reason.message : 'Genre 定位失败' })
    } finally {
      if (controller.signal.aborted && genreFocusRequest.current === controller) setGenreFocus(null)
    }
  }

  function inspectStop(stop: RouteListStop | null) {
    const renderer = rendererRef.current
    renderer?.inspectPlannedStop(stop)
    const point = renderer?.plannedStopAnchor()
    if (point) tooltipRef.current?.move(point.x, point.y)
    setInspectedStop(stop)
  }

  function focusStop(stop: RouteListStop) {
    const renderer = rendererRef.current
    renderer?.focusPlannedStop(stop, mobilePlannerOpen ? 0.38 : 0)
    const point = renderer?.plannedStopAnchor()
    if (point) tooltipRef.current?.move(point.x, point.y)
    setInspectedStop(stop)
  }

  useEffect(() => {
    routesState.current = routesVisible
    rendererRef.current?.setRoutesVisible(routesVisible)
  }, [routesVisible])

  useEffect(() => {
    selectedRoutesState.current = selectedRoutes
    rendererRef.current?.setSelectedRoutes(selectedRoutes)
  }, [selectedRoutes])

  useEffect(() => {
    genreState.current = { enabled: genreEnabled, selected: selectedGenres }
    rendererRef.current?.setGenreDisplay(genreEnabled, selectedGenres)
  }, [genreEnabled, selectedGenres])

  useEffect(() => {
    annotationState.current = annotateKana
    rendererRef.current?.setIslandKanaAnnotation(annotateKana)
  }, [annotateKana])

  useEffect(() => {
    pdfState.current = pdfVisible ? pdfImages : new Map()
    rendererRef.current?.setPdfImages(pdfState.current)
  }, [pdfVisible, pdfImages])

  useEffect(() => {
    boothImageState.current = { rows: boothImages.rows, reportError: boothImages.reportError }
    rendererRef.current?.setBoothImages(boothImages.rows, boothImages.reportError)
  }, [boothImages.rows, boothImages.reportError])

  useEffect(() => {
    boothState.current = boothData
    rendererRef.current?.setBoothData(boothData)
  }, [boothData])

  useEffect(() => {
    const previous = favoriteState.current
    const sameScope = previousFavoriteScope.current === favoriteScope
    const hadRoute = routeStopsRef.current.length > 0
    const nextStopKeys = new Set(favoriteHighlights.stops.map(stop => {
      const hall = halls.find(item => item.index === stop.hallIndex)
      const island = stop.booth.islandId ? hall?.islandCodes.get(stop.booth.islandId) : null
      if (!hall?.name || !island || !stop.booth.number) return ''
      const half = hall.page.halfBooths?.find(item => item.bbox === stop.bbox)?.suffix
      const suffix = half === 'a' || half === 'b' ? half : 'ab'
      return savedStopKey({ hallGroup: hall.name, island, number: stop.booth.number, suffix })
    }).filter(Boolean))
    const preserveRoute = sameScope && (
      (previous.stops.length === favoriteHighlights.stops.length
        && previous.stops.every((stop, index) => stop.bbox === favoriteHighlights.stops[index].bbox
          && stop.hallIndex === favoriteHighlights.stops[index].hallIndex))
      || (hadRoute && routeStopsRef.current.every(stop =>
        stop.kind === 'waypoint' || nextStopKeys.has(savedStopKey({ ...stop.hit, suffix: stop.suffix }))))
    )
    favoriteState.current = favoriteHighlights
    previousFavoriteScope.current = favoriteScope
    rendererRef.current?.setFavoriteHighlights(favoriteHighlights, preserveRoute)
    if (!preserveRoute && sameScope && hadRoute) {
      setRouteLoadError('收藏摊位已改变，请重新加载或规划路线。')
      setRouteLoad('error')
    }
  }, [favoriteHighlights, favoriteScope, halls])

  const applyLoadedRoute = useEffectEvent((route: SavedRoute | null, hiddenStopKeys: readonly string[] = []) => {
    const renderer = rendererRef.current
    if (!renderer) throw new Error('地图尚未就绪')
    if (route) {
      setHasRoute(true)
      const hidden = new Set(hiddenStopKeys)
      const visibleStops = hidden.size
        ? route.stops.filter(stop => 'type' in stop || !hidden.has(savedStopKey(stop)))
        : route.stops
      const message = renderer.planFavoriteRoute(route.side, new Map(), visibleStops)
      if (message) throw new Error(message)
      routeHistory.current = { entries: [route], index: 0 }
      setPlannerSide(route.side)
    } else {
      calculateRoute()
    }
    setRouteLoad('ready')
  })
  const hasUnsavedRoute = useEffectEvent(() => routeSaveErrors.has(favoriteScope))
  const isCurrentRouteScope = useEffectEvent((scope: string, owner: string) =>
    routeEnabled && favoriteScope === scope && userId === owner)

  // Effect 1: Fetch saved route and hidden stops immediately in parallel with favorites/colours.
  useEffect(() => {
    if (!routeEnabled || !userId || !eventId || !weekday || hasUnsavedRoute()) return
    const controller = new AbortController()
    void (async () => {
      const pending = routeSaves.current.get(favoriteScope)
      if (pending) await pending
      const [route, hiddenStopKeys] = await Promise.all([
        readSavedRoute(userId, eventId, weekday, controller.signal),
        fetchHiddenStopKeys(eventId, weekday, controller.signal).catch(() => [] as string[]),
      ])
      if (!controller.signal.aborted && isCurrentRouteScope(favoriteScope, userId)) {
        setFetchedRoute({ key: routeFetchKey, route, hiddenStopKeys, error: null })
      }
    })().catch((reason: unknown) => {
      if (controller.signal.aborted || !isCurrentRouteScope(favoriteScope, userId)) return
      console.error('Map route loading failed:', reason)
      setFetchedRoute({
        key: routeFetchKey,
        route: null,
        hiddenStopKeys: [],
        error: reason instanceof Error ? reason.message : '路线读取失败',
      })
    })
    return () => controller.abort()
  }, [routeEnabled, userId, eventId, weekday, favoriteScope, routeAttempt, routeFetchKey])

  // Effect 2: Apply fetched route once favorites, colour config, and map geometry are all ready.
  useEffect(() => {
    setRecalculateScope(null)
    routeHistory.current = { entries: [], index: -1 }
    setHasRoute(false)
    setSelectedRouteStop(null)
    setRouteLoadError(null)
    rendererRef.current?.clearPlannedRoute()
    if (!routeEnabled) { setRouteLoad('idle'); return }
    if (!userId || !eventId || !weekday) {
      setRouteLoad('idle')
      return
    }
    if (hasUnsavedRoute()) {
      setRouteLoad('error')
      setRouteLoadError('当前路线尚未保存，请先重试保存。')
      return
    }
    if (colourConfig?.error) {
      setRouteLoad('error')
      setRouteLoadError('颜色配置加载失败，无法规划路线')
      return
    }
    const current = fetchedRoute?.key === routeFetchKey ? fetchedRoute : null
    if (current?.error) {
      setRouteLoad('error')
      setRouteLoadError(current.error)
      return
    }
    if (!current || !favoritesReady || !colourConfig) {
      setRouteLoad('loading')
      return
    }
    try {
      applyLoadedRoute(current.route, current.hiddenStopKeys)
    } catch (reason) {
      console.error('Map route apply failed:', reason)
      setRouteLoad('error')
      setRouteLoadError(reason instanceof Error ? reason.message : '路线读取失败')
    }
  }, [routeEnabled, userId, eventId, weekday, favoriteScope, favoritesReady, colourConfig, fetchedRoute, routeFetchKey, halls, transforms])

  useEffect(() => {
    routePulsesState.current = routePulsesEnabled
    rendererRef.current?.setRoutePulsesEnabled(routePulsesEnabled)
  }, [routePulsesEnabled])

  useEffect(() => {
    if (!corporateMode || corporateManifest) return
    const controller = new AbortController()
    void fetch('/api/corporate-map/manifest', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) return null
        return (await response.json()) as CorporateManifestInput
      })
      .then(result => {
        if (!controller.signal.aborted && result) setCorporateManifest(result)
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) console.warn('Corporate map manifest unavailable:', reason)
      })
    return () => controller.abort()
  }, [corporateMode, corporateManifest])

  const corporateWorldMap = useMemo(
    () => (corporateMode && corporateManifest ? buildCorporateMapPlacement(corporateManifest, data) : null),
    [corporateMode, corporateManifest, data],
  )
  const corporateMapState = useRef(corporateWorldMap)
  const corporateFavoritesState = useRef(corporateFavorites)

  useEffect(() => {
    corporateMapState.current = corporateWorldMap
    rendererRef.current?.setCorporateMap(corporateWorldMap)
  }, [corporateWorldMap])

  useEffect(() => {
    corporateFavoritesState.current = corporateFavorites
    rendererRef.current?.setCorporateFavorites(corporateFavorites)
  }, [corporateFavorites])

  useEffect(() => {
    if (!corporateMode || corporateBooths) return
    const controller = new AbortController()
    void fetchCorporateBooths(controller.signal)
      .then(rows => {
        if (!controller.signal.aborted) setCorporateBooths(rows)
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) console.warn('Corporate booths list unavailable:', reason)
      })
    return () => controller.abort()
  }, [corporateMode, corporateBooths])

  const corporateBoothLookup = useMemo(() => {
    const map = new Map<string, CorporateBoothSummary>()
    for (const booth of corporateBooths ?? []) {
      map.set(booth.id, booth)
      map.set(booth.booth_number, booth)
    }
    return map
  }, [corporateBooths])

  const corporateImageUrls = useMemo(() => {
    const map = new Map<string, string>()
    for (const booth of corporateBooths ?? []) {
      if (!booth.image) continue
      const url = `/api/corporate-booths/images/${booth.image}`
      map.set(booth.id, url)
      map.set(booth.booth_number, url)
    }
    return map
  }, [corporateBooths])

  const corporateImageUrlsState = useRef(corporateImageUrls)
  const boothImagesEnabledState = useRef(boothImagesEnabled)

  useEffect(() => {
    corporateImageUrlsState.current = corporateImageUrls
    boothImagesEnabledState.current = boothImagesEnabled
    rendererRef.current?.setCorporateBoothImages(corporateImageUrls, boothImagesEnabled)
  }, [corporateImageUrls, boothImagesEnabled])

  const handleCorporateModeChange = useCallback((enabled: boolean) => {
    setCorporateMode(enabled)
    if (enabled) {
      setLevels(current => {
        if (!(current.length === 1 && current[0] === 4)) {
          previousLevelsRef.current = current
        }
        return [4]
      })
      recordActivity('地图设置', '企业 4F 开启')
    } else {
      setLevels(previousLevelsRef.current.length ? previousLevelsRef.current : [1, 2])
      recordActivity('地图设置', '企业 4F 关闭')
    }
  }, [])

  useEffect(() => {
    levelsState.current = levels
    rendererRef.current?.setLevels(levels)
  }, [levels])

  useEffect(() => {
    hallState.current = { halls, transforms }
    rendererRef.current?.setHalls(halls, transforms, defaultHallDisplay, null)
  }, [halls, transforms])

  const attachLayer = useCallback((map: BasemapRenderer): BasemapLayer => {
    const routeCanvas = routeCanvasRef.current
    const boothImageCanvas = boothImageCanvasRef.current
    if (!routeCanvas) throw new Error('路线画布尚未就绪')
    if (!boothImageCanvas) throw new Error('摊位图片画布尚未就绪')
    let dragging = false
    const renderer = new ComiketMapLayer(map, routeCanvas, boothImageCanvas, data, (label, canClick, hit, colour, corpHit) => {
      setHoverLabel(label)
      if (!dragging) map.canvas.style.cursor = canClick ? 'pointer' : 'grab'
      setMapHover(previous => {
        if (dragging || !hit) return null
        if (previous && mapBoothKey(previous.hit) === mapBoothKey(hit)) {
          return previous.colour === colour ? previous : { hit: previous.hit, colour }
        }
        return { hit, colour }
      })
      setCorporateHover(previous => {
        if (dragging || !corpHit) return null
        if (previous && previous.hit.id === corpHit.id) {
          return previous.colour === colour ? previous : { hit: previous.hit, colour }
        }
        return { hit: corpHit, colour }
      })
    }, stops => {
      routeStopsRef.current = stops
      setRouteStops(stops)
      setReorderError(null)
      if (!stops.length) setInspectedStop(null)
    })
    const state = hallState.current
    renderer.setHalls(state.halls, state.transforms, defaultHallDisplay, null)
    renderer.setLevels(levelsState.current)
    renderer.setCorporateMap(corporateMapState.current)
    renderer.setCorporateFavorites(corporateFavoritesState.current)
    renderer.setCorporateBoothImages(corporateImageUrlsState.current, boothImagesEnabledState.current)
    renderer.setBoothData(boothState.current)
    renderer.setBoothImages(boothImageState.current.rows, boothImageState.current.reportError)
    renderer.setFavoriteHighlights(favoriteState.current)
    renderer.setGenreDisplay(genreState.current.enabled, genreState.current.selected)
    renderer.setIslandKanaAnnotation(annotationState.current)
    renderer.setPdfImages(pdfState.current)
    renderer.setRoutesVisible(routesState.current)
    renderer.setSelectedRoutes(selectedRoutesState.current)
    renderer.setRoutePulsesEnabled(routePulsesState.current)
    rendererRef.current = renderer
    return {
      resize: (width, height) => renderer.resize(width, height),
      initialViewport: (size, rotation) => renderer.initialViewport(size, rotation),
      fitBounds: () => renderer.fitBounds(),
      prepare: frame => {
        const pass = renderer.prepare(frame)
        const point = renderer.plannedStopAnchor()
        if (point) tooltipRef.current?.move(point.x, point.y)
        const visible = renderer.visiblePlannedBooths(12)
        for (const item of visible) {
          autoTooltipRefs.current.get(item.stop.id)?.move(item.anchor.x, item.anchor.y)
        }
        const key = visible.map(item => item.stop.id).join(',')
        if (key !== autoVisibleKeyRef.current) {
          autoVisibleKeyRef.current = key
          setAutoVisibleStops(visible.map((item, idx) => ({
            stop: item.stop,
            anchor: item.anchor,
            zIndexOffset: visible.length - idx,
          })))
        }
        return pass
      },
      pointer: point => {
        dragging = point?.dragging ?? false
        if (!point || dragging) { setMapHover(null); setCorporateHover(null) }
        if (point) {
          tooltipRef.current?.move(point.screen.x, point.screen.y)
          corporateTooltipRef.current?.move(point.client.x, point.client.y)
        }
        renderer.setPointer(point?.screen ?? null)
      },
      click: point => {
        if (!point.altKey) {
          const corpHit = renderer.pickCorporateBooth(point.screen)
          if (corpHit) {
            corporateClickHandler.current?.(corpHit)
            return
          }
        }
        const hit = renderer.pickBooth(point.screen)
        if (point.altKey) { altClickHandler.current(hit, point); return }
        if (hit) clickHandler.current(hit)
      },
      keyDown: event => {
        if (routeKeyHandler.current(event)) { event.preventDefault(); return }
        if (event.defaultPrevented || event.repeat || event.isComposing
          || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
          || (event.target instanceof HTMLElement
            && (event.target.isContentEditable || event.target.closest('input, textarea, select, button, a, [role="combobox"]')))) return
        if (event.code === 'Space') {
          if (!renderer.selectNavigationPoint()) return
        } else if (event.key.toLowerCase() === 'x' && renderer.hasNavigationSelection()) {
          renderer.clearNavigation()
          setPlannerIssue(null)
        } else return
        event.preventDefault()
      },
      dispose: () => {
        renderer.dispose()
        rendererRef.current = null
        routeStopsRef.current = []
        setRouteStops([])
        setInspectedStop(null)
        autoVisibleKeyRef.current = ''
        setAutoVisibleStops([])
        setMapHover(null)
      },
    }
  }, [data])

  return (
      <OsmBasemap data={data} mapStyle={comiketStyle} attachLayer={attachLayer} onError={onError}
        chromeHidden={chromeHidden}
        onDoubleClick={onDoubleClick}
        onContextMenu={event => {
          const { left, top } = event.currentTarget.getBoundingClientRect()
          const point = { x: event.clientX - left, y: event.clientY - top }
          const corpHit = rendererRef.current?.pickCorporateBooth(point)
          if (corpHit) {
            openCorporateColourMenu(event, corpHit)
            return
          }
          const hit = rendererRef.current?.pickBooth(point)
          if (hit) openColourMenu(event, hit)
        }}>
        {(_, { navControls, satelliteControl }) => <>
        <Box sx={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 1 }}>
          {!currentMenu && boothData && autoVisibleStops.map(item => {
            const hitKey = mapBoothKey(item.stop.hit)
            if (hoverHit && mapBoothKey(hoverHit) === hitKey) return null
            if (inspectedStop?.kind === 'booth' && mapBoothKey(inspectedStop.hit) === hitKey) return null
            const stopKey = savedStopKey({ ...item.stop.hit, suffix: item.stop.suffix })
            return (
              <CompactBoothPreview
                key={item.stop.id}
                ref={handle => {
                  if (handle) autoTooltipRefs.current.set(item.stop.id, handle)
                  else autoTooltipRefs.current.delete(item.stop.id)
                }}
                stop={item.stop}
                planItem={planItemByStopKey.get(stopKey) ?? null}
                initialPosition={item.anchor}
                zIndexOffset={item.zIndexOffset}
                load={loadBooth}
                onSelect={onBoothClick}
              />
            )
          })}
          <BoothHoverPreview ref={tooltipRef} hit={currentMenu ? null : inspectedStop?.kind === 'booth' ? inspectedStop.hit
            : inspectedStop ? null : (boothData ? hoverHit ?? null : null)}
            colour={inspectedStop?.kind === 'booth' ? inspectedStop.colour : mapHover?.colour}
            zIndexOffset={20}
            load={loadBooth} />
        </Box>
        <CorporateBoothHoverPreview
          ref={corporateTooltipRef}
          hit={corporateMenu ? null : corporateHover?.hit ?? null}
          booth={corporateHover
            ? (corporateBoothLookup.get(corporateHover.hit.id) ?? corporateBoothLookup.get(corporateHover.hit.label) ?? null)
            : null}
          colour={corporateHover?.colour}
        />
        <canvas ref={boothImageCanvasRef} aria-hidden="true"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
        <canvas ref={routeCanvasRef} aria-hidden="true"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
        {currentMenu && (() => {
          const targetSuffix = currentMenu.suffix ?? currentMenu.hit.suffix
          const menuRouteIndex = routeStops.findIndex(stop => stop.kind === 'booth'
            && stop.hit.hallGroup === currentMenu.hit.hallGroup
            && stop.hit.island.normalize('NFKC') === currentMenu.hit.island.normalize('NFKC')
            && stop.hit.number.padStart(2, '0') === currentMenu.hit.number.padStart(2, '0')
            && (stop.suffix === 'ab' || targetSuffix === 'ab' || stop.suffix === targetSuffix))
          const canEditRoute = routeEnabled && routeLoad === 'ready' && hasRoute && Boolean(menuFavorite)
          const routeAction = canEditRoute ? {
            label: menuRouteIndex >= 0 ? '从当前路线移除' : '添加到当前路线',
            onClick: () => {
              const message = menuRouteIndex >= 0
                ? removeBoothFromRoute(menuRouteIndex)
                : addBoothToRoute(currentMenu.hit, currentMenu.suffix)
              if (!message) setColourMenu(null)
              else setColourMenu(menu => menu ? { ...menu, error: message } : null)
            },
          } : undefined
          return (
            <FavoriteColourMenu position={currentMenu} selected={menuFavorite?.colour}
              config={colourConfig} onClose={() => setColourMenu(null)} onRetry={retryColours}
              disabled={!favoritesReady || !currentMenu.booth}
              onSetGenreIcon={isAdmin ? imageIndex => { void chooseGenreIcon(imageIndex) } : undefined}
              imageCount={currentMenu.imageCount}
              routeAction={routeAction}
              onSelect={colour => { void chooseFavouriteColour(colour) }} />
          )
        })()}
        {corporateMenu && <FavoriteColourMenu
          position={corporateMenu}
          selected={corporateFavorites.get(corporateMenu.hit.id) ?? corporateFavorites.get(corporateMenu.hit.label)}
          config={colourConfig}
          onClose={() => setCorporateMenu(null)}
          onRetry={retryColours}
          onSelect={colour => { void chooseCorporateFavouriteColour(colour) }}
        />}
        <MapOverlayLayout
          userId={userId}
          chromeHidden={chromeHidden}
          mobilePlannerOpen={mobilePlannerOpen}
          onToggleMobilePlanner={() => setMobilePlannerOpen(open => !open)}
          onCloseMobilePlanner={() => setMobilePlannerOpen(false)}
          routeStopCount={routeStops.filter(stop => stop.kind === 'booth').length}
          hasRouteStops={routeStops.length > 0}
          navControls={navControls}
          topBar={
            <MapTopBar
              isAdmin={isAdmin}
              days={days}
              weekday={weekday}
              onDayChange={onDayChange}
              corporateMode={corporateMode}
              onCorporateModeChange={handleCorporateModeChange}
              halls={halls}
              data={data}
              boothData={boothData}
              satelliteControl={satelliteControl}
              pdfVisible={pdfVisible}
              setPdfVisible={setPdfVisible}
              pdfImages={pdfImages}
              pdfError={pdfError}
              clearPdfError={clearPdfError}
              retryPdf={retryPdf}
              boothImagesEnabled={boothImagesEnabled}
              setBoothImagesEnabled={setBoothImagesEnabled}
              boothImagesLoading={boothImages.loading}
              boothImagesError={boothImages.error}
              retryBoothImages={boothImages.retry}
              routesVisible={routesVisible}
              setRoutesVisible={setRoutesVisible}
              selectedGenres={selectedGenres}
              setSelectedGenres={setSelectedGenres}
              onFocusGenre={key => { void focusGenre(key) }}
              genreFocus={currentGenreFocus}
              levels={levels}
              setLevels={setLevels}
              selectedRoutes={selectedRoutes}
              setSelectedRoutes={setSelectedRoutes}
              hoverLabel={hoverLabel}
              onRecalculateTransforms={onRecalculateTransforms}
              recalculatingHalls={recalculatingHalls}
              recalculateError={recalculateError}
            />
          }
          plannerPanel={
            <PlannerPanel
              routeList={routeStops.length > 0 && (
                <RouteList
                  stops={routeStops}
                  load={loadBoothDetails}
                  error={reorderError}
                  hoveredStopId={hoveredRouteStop?.id}
                  selectedStopId={selectedRouteStop ?? undefined}
                  planItemByStopKey={planItemByStopKey}
                  canEditPlan={Boolean(activePlan?.canEditItems)}
                  onUpdatePlanItem={handleUpdatePlanItem}
                  onOpenPlanEditor={(item, anchor) => setPlanEditor({ item, anchor })}
                  onContextMenu={(event, stop) => openColourMenu(event, stop.hit, stop.suffix)}
                  onInspect={inspectStop}
                  onFocusStop={focusStop}
                  onSelect={stop => onBoothClick(stop.hit, stop.suffix)}
                  onReorder={editRoute}
                  onRemoveWaypoint={removeWaypoint}
                  onRemoveBooth={index => { removeBoothFromRoute(index) }}
                />
              )}
              mobileRouteList={mobilePlannerOpen && userId && eventId ? (
                <MobileMapPlanList
                  userId={userId}
                  username={user?.username}
                  eventId={eventId}
                  weekday={weekday}
                  stops={routeStops}
                  planRevision={planRevision}
                  onSelectBooth={onBoothClick}
                  onFocusStop={focusStop}
                  onReorderRoute={editRoute}
                  onPlanChange={plan => setPlanState({ key: planScopeKey, plan })}
                  fallback={routeStops.length > 0 ? (
                    <RouteList
                      stops={routeStops}
                      load={loadBoothDetails}
                      error={reorderError}
                      hoveredStopId={hoveredRouteStop?.id}
                      selectedStopId={selectedRouteStop ?? undefined}
                      planItemByStopKey={planItemByStopKey}
                      canEditPlan={Boolean(activePlan?.canEditItems)}
                      onUpdatePlanItem={handleUpdatePlanItem}
                      onOpenPlanEditor={(item, anchor) => setPlanEditor({ item, anchor })}
                      onContextMenu={(event, stop) => openColourMenu(event, stop.hit, stop.suffix)}
                      onInspect={inspectStop}
                      onFocusStop={focusStop}
                      onSelect={stop => onBoothClick(stop.hit, stop.suffix)}
                      onReorder={editRoute}
                      onRemoveWaypoint={removeWaypoint}
                      onRemoveBooth={index => { removeBoothFromRoute(index) }}
                    />
                  ) : undefined}
                />
              ) : undefined}
              routeEnabled={routeEnabled}
              routeDisabled={!userId || !eventId || !weekday}
              onRouteChange={checked => { setRouteEnabled(checked); recordActivity('地图设置', `route ${checked ? '开启' : '关闭'}`) }}
              routePulsesEnabled={routePulsesEnabled}
              onRoutePulsesChange={checked => { setRoutePulsesEnabled(checked); recordActivity('地图设置', `route fx ${checked ? '开启' : '关闭'}`) }}
              routeLoad={routeLoad}
              routeLoadError={routeLoadError}
              onRetryLoad={() => setRouteAttempt(value => value + 1)}
              routeSaveErrors={[...routeSaveErrors.values()].filter(error => error.userId === userId)}
              onRetrySave={error => persistRoute(error.route, error.userId, error.eventId, error.weekday, error.scope, () => {
                if (error.scope === favoriteScope && routeLoad === 'error') setRouteAttempt(value => value + 1)
              })}
              userId={userId}
              colours={plannerColours}
              side={plannerSide}
              stops={routeStops}
              favorites={favorites}
              favoritesReady={favoritesReady}
              onSideChange={side => { setPlannerSide(side); setPlannerIssue(null); recordActivity('地图设置', `路线区域 ${side}`) }}
              calculationDisabled={calculationDisabled}
              hasRoute={hasRoute}
              onSyncRoute={syncRoute}
              onCalculate={() => {
                if (!routeEnabled) { setRouteEnabled(true); return }
                if (hasRoute) { setRecalculateScope(favoriteScope); return }
                if (calculateRoute()) { setRouteLoad('ready'); setRouteLoadError(null) }
              }}
              issue={plannerIssue?.favorites === favoriteHighlights && plannerIssue.transforms === transforms
                ? plannerIssue.message : undefined}
              onMobileClose={() => setMobilePlannerOpen(false)}
            />
          }
        />
        <RecalculateDialog open={recalculateScope !== null && recalculateScope === favoriteScope && routeEnabled}
          disabled={calculationDisabled || !hasRoute} onClose={() => setRecalculateScope(null)}
          onConfirm={() => {
            setRecalculateScope(null)
            if (calculateRoute()) { setRouteLoad('ready'); setRouteLoadError(null) }
          }} />
        {planEditor && activePlan && activePlan.canEditItems && (
          <PlanItemEditor
            key={`${activePlan.id}:${planEditor.item.id}`}
            planId={activePlan.id}
            canEditMemo={activePlan.isOwner}
            item={planEditor.item}
            anchor={planEditor.anchor}
            onChange={patch => {
              patchLocalPlanItem(planEditor.item.id, patch)
              setPlanEditor(previous => previous ? { ...previous, item: { ...previous.item, ...patch } } : null)
            }}
            onClose={() => setPlanEditor(null)}
          />
        )}
        </>}
      </OsmBasemap>
  )
}
