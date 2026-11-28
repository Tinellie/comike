import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Checkbox, Dialog, DialogActions,
  DialogContent, DialogTitle, Divider, FormControlLabel, Chip, FormGroup, IconButton, LinearProgress, Paper, Popover,
  Slider, Switch, TextField, Typography,
} from '@mui/material'
import type { OsmMapData } from './osm'
import { ComiketMapLayer } from './ComiketMapLayer'
import type { MapBoothHit, RouteListBooth, RouteListStop } from './ComiketMapLayer'
import type { HallTransforms, MapHall } from './halls'
import { defaultHallDisplay, hallRouteColor } from './HallMapLayer'
import OsmBasemap from './basemap/OsmBasemap'
import type { BasemapRenderer, BasemapLayer, MapPointer } from './basemap/BasemapRenderer'
import { mapStyle, onewayTriangles } from './style'
import type { MapBoothData, MapBoothLocation, MapFavorite } from '../booths/api'
import { requestColours, saveColourCoefficient } from '../booths/colourApi'
import type { ColourPriority } from '../booths/colourApi'
import BoothHoverPreview from './BoothHoverPreview'
import type { BoothHoverHandle } from './BoothHoverPreview'
import { mapBoothKey } from './boothLookup'
import type { FavoriteHighlights } from './favoriteHighlights'
import type { PlannerSide } from './navigation'
import RouteList from './RouteList'
import { readSavedRoute, routeFromStops, saveRoute } from './savedRoute'
import type { SavedRoute } from './savedRoute'

const comiketStyle = {
  feature: mapStyle,
  arrows: (feature: OsmMapData['features'][number], metersPerUnit: number) =>
    onewayTriangles(feature.paths, feature.tags, metersPerUnit),
}

const controlSectionSx = {
  display: 'flex', flexDirection: 'column', gap: 0.75,
}
const controlDividerSx = { my: 1 }
const accordionSx = {
  '& .MuiAccordion-root::before': { display: 'none' },
  '& .MuiAccordionSummary-root': { minHeight: 30, px: 0.5 },
  '& .MuiAccordionSummary-content': { my: 0.5 },
}

interface ComiketMapProps {
  data: OsmMapData
  halls: MapHall[]
  transforms: HallTransforms
  onError: (message: string) => void
  onBoothClick: (hit: MapBoothHit, suffix?: RouteListBooth['suffix']) => void
  days: { weekday: string; label: string }[]
  weekday: string
  onDayChange: (weekday: string) => void
  boothData: MapBoothData | null
  favoriteHighlights: FavoriteHighlights
  favorites: MapFavorite[]
  favoriteScope: string
  eventId?: string
  favoritesReady: boolean
  onRecolourFavorite: (boothId: string, colour: string) => Promise<void>
  userId?: string
  loadBooth: (hit: MapBoothHit) => Promise<MapBoothLocation>
  loadBoothDetails: (hit: MapBoothHit) => Promise<MapBoothLocation>
}

export default function ComiketMap({ data, halls, transforms, onError, onBoothClick, days, weekday, onDayChange, boothData, favoriteHighlights, favorites, favoriteScope, eventId, favoritesReady, onRecolourFavorite, userId, loadBooth, loadBoothDetails }: ComiketMapProps) {
  const routeCanvasRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<ComiketMapLayer | null>(null)
  const hallState = useRef({ halls, transforms })
  const [levels, setLevels] = useState<number[]>([1, 2])
  const [hoverLabel, setHoverLabel] = useState('')
  const [mapHover, setMapHover] = useState<{ hit: MapBoothHit; colour?: string } | null>(null)
  const [genreEnabled, setGenreEnabled] = useState(false)
  const [selectedGenres, setSelectedGenres] = useState<string[] | null>(null)
  const [genreAnchor, setGenreAnchor] = useState<HTMLElement | null>(null)
  const genreState = useRef({ enabled: genreEnabled, selected: selectedGenres })
  const tooltipRef = useRef<BoothHoverHandle | null>(null)
  const [pdfVisible, setPdfVisible] = useState(false)
  const [routesVisible, setRoutesVisible] = useState(false)
  const routesState = useRef(routesVisible)
  const [selectedRoutes, setSelectedRoutes] = useState<ReadonlySet<string>>(() => new Set())
  const selectedRoutesState = useRef(selectedRoutes)
  const [plannerOpen, setPlannerOpen] = useState(true)
  const [plannerSide, setPlannerSide] = useState<PlannerSide>('東')
  const [routeStops, setRouteStops] = useState<RouteListStop[]>([])
  const routeStopsRef = useRef<RouteListStop[]>([])
  const [routeEnabled, setRouteEnabled] = useState(false)
  const [routeLoad, setRouteLoad] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [routeLoadError, setRouteLoadError] = useState<string | null>(null)
  const [routeAttempt, setRouteAttempt] = useState(0)
  const [hasRoute, setHasRoute] = useState(false)
  const [recalculateScope, setRecalculateScope] = useState<string | null>(null)
  const [routeSaveErrors, setRouteSaveErrors] = useState<ReadonlyMap<string, {
    scope: string; userId: string; eventId: string; weekday: string; route: SavedRoute; message: string
  }>>(() => new Map())
  const routeSaves = useRef(new Map<string, Promise<void>>())
  const routeHistory = useRef<{ entries: SavedRoute[]; index: number }>({ entries: [], index: -1 })
  const [selectedRouteStop, setSelectedRouteStop] = useState<string | null>(null)
  const routeUser = useRef(userId)
  const altClickHandler = useRef<(hit: MapBoothHit | null, point: MapPointer) => void>(() => {})
  const routeKeyHandler = useRef<(event: KeyboardEvent) => boolean>(() => false)
  const [inspectedStop, setInspectedStop] = useState<RouteListStop | null>(null)
  const [colourMenu, setColourMenu] = useState<{
    scope: string; boothId: string; left: number; top: number; saving?: boolean; error?: string
  } | null>(null)
  const currentMenu = colourMenu?.scope === favoriteScope ? colourMenu : null
  const menuFavorite = favorites.find(favorite => favorite.boothId === currentMenu?.boothId)
  const dayIndex = days.findIndex(day => day.weekday === weekday)
  const hoverHit = mapHover?.hit
  const hoveredRouteStop = hoverHit && (routeStops.find(stop => stop.kind === 'booth' && stop.suffix === hoverHit.suffix
    && mapBoothKey(stop.hit) === mapBoothKey(hoverHit))
    ?? routeStops.find(stop => stop.kind === 'booth' && stop.suffix === 'ab'
      && mapBoothKey({ ...stop.hit, suffix: hoverHit.suffix }) === mapBoothKey(hoverHit)))
  const [reorderError, setReorderError] = useState<string | null>(null)
  const [coefficientsOpen, setCoefficientsOpen] = useState(true)
  const [colourAttempt, setColourAttempt] = useState(0)
  const [plannerColours, setPlannerColours] = useState<{ userId: string; colours: ColourPriority[]; error?: string } | null>(null)
  const [coefficientDraft, setCoefficientDraft] = useState<{ userId: string; values: ReadonlyMap<string, string> } | null>(null)
  const [saveErrors, setSaveErrors] = useState<{ userId: string; values: ReadonlyMap<string, string> } | null>(null)
  const saveScope = useRef<AbortSignal | null>(null)
  const saves = useRef(new Map<string, Promise<void>>())
  const colourConfig = plannerColours?.userId === userId ? plannerColours : null
  const drafts = coefficientDraft?.userId === userId ? coefficientDraft?.values : undefined
  const invalidCoefficient = (value: string) => {
    const number = Number(value)
    return !value.trim() || !Number.isFinite(number) || (number !== 0 && (number < 0.01 || number > 1000))
  }
  const calculationDisabled = !userId || !eventId || !weekday || !favoritesReady
    || (routeEnabled && (routeLoad === 'loading' || (routeLoad === 'error' && !hasRoute)))
    || !colourConfig || Boolean(colourConfig.error)
    || colourConfig.colours.some(({ colour, coefficient }) => invalidCoefficient(drafts?.get(colour) ?? String(coefficient)))
  const [plannerIssue, setPlannerIssue] = useState<{ message: string; favorites: FavoriteHighlights; transforms: HallTransforms } | null>(null)
  const plannerColor = plannerSide === '東' ? hallRouteColor('東')
    : `linear-gradient(90deg, ${hallRouteColor('西')} 50%, ${hallRouteColor('南')} 50%)`
  const [pdfImages, setPdfImages] = useState<ReadonlyMap<MapHall, HTMLImageElement>>(new Map())
  const [pdfError, setPdfError] = useState<string | null>(null)
  const [pdfAttempt, setPdfAttempt] = useState(0)
  const pdfCache = useRef(new WeakMap<MapHall, HTMLImageElement>())
  const pdfState = useRef<ReadonlyMap<MapHall, HTMLImageElement>>(new Map())
  const levelsState = useRef(levels)
  const clickHandler = useRef(onBoothClick)
  const boothState = useRef(boothData)
  const favoriteState = useRef(favoriteHighlights)
  const previousFavoriteScope = useRef(favoriteScope)
  useEffect(() => { clickHandler.current = onBoothClick }, [onBoothClick])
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
      onSuccess?.()
    }, (reason: unknown) => {
      console.error('Map route saving failed:', reason)
      if (routeSaves.current.get(scope) !== pending) return
      routeSaves.current.delete(scope)
      setRouteSaveErrors(previous => new Map(previous).set(scope, { scope, userId: owner, eventId: event, weekday: day, route,
        message: reason instanceof Error ? reason.message : '路线保存失败' }))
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
    const matches = favorites.filter(favorite => favorite.hallGroup === hit.hallGroup
      && favorite.island.normalize('NFKC') === hit.island.normalize('NFKC')
      && favorite.number.padStart(2, '0') === hit.number.padStart(2, '0'))
    const favorite = matches.find(item => item.suffix === (suffix ?? hit.suffix))
      ?? (suffix === undefined ? matches.find(item => item.suffix === 'ab') : undefined)
    if (!favorite) return
    event.preventDefault()
    inspectStop(null)
    rendererRef.current?.setPointer(null)
    setMapHover(null)
    setColourMenu({ scope: favoriteScope, boothId: favorite.boothId, left: event.clientX, top: event.clientY })
  }

  async function chooseFavouriteColour(colour: string) {
    if (!currentMenu || currentMenu.saving) return
    const pending = { ...currentMenu, saving: true, error: undefined }
    setColourMenu(pending)
    try {
      await onRecolourFavorite(currentMenu.boothId, colour)
      setColourMenu(menu => menu === pending ? null : menu)
    } catch (reason) {
      console.error('Map favorite colour saving failed:', reason)
      setColourMenu(menu => menu === pending ? { ...currentMenu,
        error: reason instanceof Error ? reason.message : '收藏颜色保存失败' } : menu)
    }
  }

  function inspectStop(stop: RouteListStop | null) {
    const renderer = rendererRef.current
    renderer?.inspectPlannedStop(stop)
    const point = renderer?.plannedStopAnchor()
    if (point) tooltipRef.current?.move(point.x, point.y)
    setInspectedStop(stop)
  }

  useEffect(() => {
    const controller = new AbortController()
    saveScope.current = controller.signal
    return () => controller.abort()
  }, [userId])

  function persistCoefficient(owner: string, colour: string, coefficient: number) {
    const scope = saveScope.current
    const key = `${owner}:${colour}`
    async function save() {
      if (!scope || scope.aborted) return
      let error: string | undefined
      try {
        await saveColourCoefficient(colour, coefficient)
      } catch (reason) {
        console.error('Planner coefficient saving failed:', reason)
        error = reason instanceof Error ? reason.message : '颜色系数保存失败'
      }
      if (scope.aborted) return
      setSaveErrors(previous => {
        const values = new Map(previous?.userId === owner ? previous.values : [])
        if (error) values.set(colour, error)
        else values.delete(colour)
        return { userId: owner, values }
      })
    }
    const previous = saves.current.get(key)
    const pending = previous ? previous.then(save) : save()
    saves.current.set(key, pending)
    void pending.then(() => {
      if (saves.current.get(key) === pending) saves.current.delete(key)
    })
  }

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    void requestColours(controller.signal).then(entries => {
      if (!controller.signal.aborted) setPlannerColours({ userId, colours: entries })
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        console.error('Planner colour preferences loading failed:', reason)
        setPlannerColours({ userId, colours: [], error: reason instanceof Error ? reason.message : '颜色配置加载失败' })
      }
    })
    return () => controller.abort()
  }, [userId, colourAttempt])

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
    pdfState.current = pdfVisible ? pdfImages : new Map()
    rendererRef.current?.setPdfImages(pdfState.current)
  }, [pdfVisible, pdfImages])

  useEffect(() => {
    if (!pdfVisible) return
    const controller = new AbortController()
    const urls: string[] = []
    async function load() {
      try {
        const entries = await Promise.all(halls.map(async hall => {
          const cached = pdfCache.current.get(hall)
          if (cached) return [hall, cached] as const
          const pdf = hall.page.pdfPreview
          if (!pdf) throw new Error(`${hall.name ?? 'Hall'} 缺少 PDF 原图信息，请重新导出地图数据`)
          const response = await fetch(`/api/preview/${pdf.image}`, { signal: controller.signal, cache: 'no-store' })
          if (!response.ok) throw new Error(`PDF 原图加载失败（HTTP ${response.status}）`)
          const blob = await response.blob()
          if (controller.signal.aborted) throw controller.signal.reason
          const url = URL.createObjectURL(blob)
          urls.push(url)
          const image = new Image()
          image.src = url
          await image.decode()
          if (image.naturalWidth !== pdf.width || image.naturalHeight !== pdf.height) {
            throw new Error('PDF 原图尺寸与识别坐标不一致，请重新生成识别输出')
          }
          if (!controller.signal.aborted) pdfCache.current.set(hall, image)
          return [hall, image] as const
        }))
        if (controller.signal.aborted) return
        setPdfImages(new Map(entries))
        setPdfError(null)
      } catch (reason) {
        if (controller.signal.aborted) return
        controller.abort()
        console.error('Map PDF image loading failed:', reason)
        setPdfError(reason instanceof Error ? reason.message : 'PDF 原图加载失败')
      } finally {
        for (const url of urls) URL.revokeObjectURL(url)
      }
    }
    void load()
    return () => {
      controller.abort()
      for (const url of urls) URL.revokeObjectURL(url)
    }
  }, [halls, pdfVisible, pdfAttempt])

  useEffect(() => {
    boothState.current = boothData
    rendererRef.current?.setBoothData(boothData)
  }, [boothData])

  useEffect(() => {
    const previous = favoriteState.current
    const sameScope = previousFavoriteScope.current === favoriteScope
    const hadRoute = routeStopsRef.current.length > 0
    const preserveRoute = sameScope
      && previous.stops.length === favoriteHighlights.stops.length
      && previous.stops.every((stop, index) => stop.bbox === favoriteHighlights.stops[index].bbox
        && stop.hallIndex === favoriteHighlights.stops[index].hallIndex)
    favoriteState.current = favoriteHighlights
    previousFavoriteScope.current = favoriteScope
    rendererRef.current?.setFavoriteHighlights(favoriteHighlights, preserveRoute)
    if (!preserveRoute && sameScope && hadRoute) {
      setRouteLoadError('收藏摊位已改变，请重新加载或规划路线。')
      setRouteLoad('error')
    }
  }, [favoriteHighlights, favoriteScope])

  const applyLoadedRoute = useEffectEvent((route: SavedRoute | null) => {
    const renderer = rendererRef.current
    if (!renderer) throw new Error('地图尚未就绪')
    if (route) {
      setHasRoute(true)
      const message = renderer.planFavoriteRoute(route.side, new Map(), route.stops)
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

  useEffect(() => {
    setRecalculateScope(null)
    routeHistory.current = { entries: [], index: -1 }
    setHasRoute(false)
    setSelectedRouteStop(null)
    setRouteLoadError(null)
    rendererRef.current?.clearPlannedRoute()
    if (!routeEnabled) { setRouteLoad('idle'); return }
    if (!userId || !eventId || !weekday || !favoritesReady || !colourConfig) {
      setRouteLoad('loading')
      return
    }
    if (colourConfig.error) {
      setRouteLoad('error')
      setRouteLoadError('颜色配置加载失败，无法规划路线')
      return
    }
    if (hasUnsavedRoute()) {
      setRouteLoad('error')
      setRouteLoadError('当前路线尚未保存，请先重试保存。')
      return
    }
    const controller = new AbortController()
    setRouteLoad('loading')
    void (async () => {
      const pending = routeSaves.current.get(favoriteScope)
      if (pending) await pending
      const route = await readSavedRoute(userId, eventId, weekday, controller.signal)
      if (!controller.signal.aborted && isCurrentRouteScope(favoriteScope, userId)) applyLoadedRoute(route)
    })().catch((reason: unknown) => {
      if (controller.signal.aborted || !isCurrentRouteScope(favoriteScope, userId)) return
      console.error('Map route loading failed:', reason)
      setRouteLoad('error')
      setRouteLoadError(reason instanceof Error ? reason.message : '路线读取失败')
    })
    return () => controller.abort()
  }, [routeEnabled, userId, eventId, weekday, favoriteScope, favoritesReady, colourConfig, routeAttempt, halls, transforms])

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
    if (!routeCanvas) throw new Error('路线画布尚未就绪')
    let dragging = false
    const renderer = new ComiketMapLayer(map, routeCanvas, data, (label, canClick, hit, colour) => {
      setHoverLabel(label)
      if (!dragging) map.canvas.style.cursor = canClick ? 'pointer' : 'grab'
      setMapHover(previous => {
        if (dragging || !hit) return null
        if (previous && mapBoothKey(previous.hit) === mapBoothKey(hit)) {
          return previous.colour === colour ? previous : { hit: previous.hit, colour }
        }
        return { hit, colour }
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
    renderer.setBoothData(boothState.current)
    renderer.setFavoriteHighlights(favoriteState.current)
    renderer.setGenreDisplay(genreState.current.enabled, genreState.current.selected)
    renderer.setPdfImages(pdfState.current)
    renderer.setRoutesVisible(routesState.current)
    renderer.setSelectedRoutes(selectedRoutesState.current)
    rendererRef.current = renderer
    return {
      resize: (width, height) => renderer.resize(width, height),
      fitBounds: () => renderer.fitBounds(),
      prepare: frame => {
        const point = renderer.plannedStopAnchor()
        if (point) tooltipRef.current?.move(point.x, point.y)
        return renderer.prepare(frame)
      },
      pointer: point => {
        dragging = point?.dragging ?? false
        if (!point || dragging) setMapHover(null)
        if (point) tooltipRef.current?.move(point.client.x, point.client.y)
        renderer.setPointer(point?.screen ?? null)
      },
      click: point => {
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
        setMapHover(null)
      },
    }
  }, [data])

  return (
      <OsmBasemap data={data} mapStyle={comiketStyle} attachLayer={attachLayer} onError={onError}
        onContextMenu={event => {
          const { left, top } = event.currentTarget.getBoundingClientRect()
          const hit = rendererRef.current?.pickBooth({ x: event.clientX - left, y: event.clientY - top })
          if (hit) openColourMenu(event, hit)
        }}>
        {controls => <>
        <BoothHoverPreview ref={tooltipRef} hit={currentMenu ? null : inspectedStop?.kind === 'booth' ? inspectedStop.hit
          : inspectedStop ? null : (boothData ? hoverHit ?? null : null)}
          colour={inspectedStop?.kind === 'booth' ? inspectedStop.colour : mapHover?.colour} load={loadBooth} />
        <canvas ref={routeCanvasRef} aria-hidden="true"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
        {currentMenu && menuFavorite && <Popover open anchorReference="anchorPosition" anchorPosition={currentMenu}
          onClose={() => { if (!currentMenu.saving) setColourMenu(null) }}>
          <Box role="dialog" aria-label="收藏颜色" aria-busy={currentMenu.saving} sx={{ p: 1 }}>
            {!colourConfig && <LinearProgress aria-label="加载颜色配置" />}
            {colourConfig?.error && <Alert severity="error" action={<Button size="small" onClick={() => {
              setPlannerColours(null)
              setColourAttempt(attempt => attempt + 1)
            }}>重试</Button>}>{colourConfig.error}</Alert>}
            {colourConfig && !colourConfig.error && <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, maxWidth: 248 }}>
              {[...new Set([...colourConfig.colours.map(entry => entry.colour), menuFavorite.colour])].map(colour =>
                <IconButton key={colour} size="small" aria-label={colour} aria-pressed={menuFavorite.colour === colour}
                  disabled={currentMenu.saving} onClick={() => { void chooseFavouriteColour(colour) }}>
                  <Box sx={{ width: 18, height: 18, borderRadius: '50%', bgcolor: colour,
                    outline: menuFavorite.colour === colour ? '2px solid' : '1px solid', outlineOffset: 2,
                    outlineColor: menuFavorite.colour === colour ? 'text.primary' : 'divider' }} />
                </IconButton>)}
            </Box>}
            {currentMenu.error && <Alert severity="error" sx={{ mt: 0.5 }}>{currentMenu.error}</Alert>}
          </Box>
        </Popover>}
        <Paper elevation={4} sx={{
          position: 'absolute', right: 16, top: 58, width: 180, pt: 2.5, px: 2, pb: 2,
          maxHeight: 'calc(100% - 94px)', overflow: 'auto',
          display: 'flex', flexDirection: 'column',
          '& > *': { flexShrink: 0 },
          ...accordionSx,
        }}>
          <Box sx={controlSectionSx}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 0.5 }}>
              <Typography variant="body2">日期</Typography>
              {dayIndex >= 0 && <Typography variant="body2" sx={{ textAlign: 'right' }}>
                {days[dayIndex].label}（{days[dayIndex].weekday}）
              </Typography>}
            </Box>
            <Box sx={{ px: 1.5 }}>
              <Slider size="small" aria-label="日期" value={Math.max(dayIndex, 0)}
                min={0} max={Math.max(days.length - 1, 1)} step={null}
                marks={days.map((_, index) => ({ value: index }))}
                disabled={days.length <= 1 || dayIndex < 0}
                sx={{ '& .MuiSlider-mark': {
                  width: 6, height: 6, borderRadius: '50%', border: '1px solid',
                  borderColor: 'primary.dark', bgcolor: 'background.paper', opacity: 1,
                } }}
                getAriaValueText={value => {
                  const day = days[value]
                  return day ? `${day.label}（${day.weekday}）` : ''
                }}
                onChange={(_, value) => {
                  if (typeof value === 'number' && days[value] && value !== dayIndex) onDayChange(days[value].weekday)
                }} />
            </Box>
          </Box>
          <Divider sx={controlDividerSx} />
          <Box sx={controlSectionSx}>
          <FormControlLabel label="PDF 原图" sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
            control={<Switch size="small" checked={pdfVisible}
            onChange={(_, checked) => { setPdfVisible(checked); setPdfError(null) }} />} />
          {pdfVisible && !pdfError && halls.some(hall => !pdfImages.has(hall))
            && <LinearProgress aria-label="加载 PDF 原图" />}
          {pdfVisible && pdfError && <Alert severity="warning" action={<Button onClick={() => {
            setPdfError(null); setPdfAttempt(value => value + 1)
          }}>重试</Button>}>{pdfError}</Alert>}
          <FormControlLabel label="路径图" sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
            control={<Switch size="small" checked={routesVisible}
              disabled={!halls.some(hall => hall.pathGraph?.edges.length)}
              onChange={(_, checked) => setRoutesVisible(checked)} />} />
          </Box>
          <Divider sx={controlDividerSx} />
          <Box sx={controlSectionSx}>{controls}</Box>
          <Divider sx={controlDividerSx} />
          <Box sx={controlSectionSx}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Typography component={genreEnabled ? 'button' : 'span'} variant="body2"
              type={genreEnabled ? 'button' : undefined}
              aria-haspopup={genreEnabled ? 'dialog' : undefined}
              aria-expanded={genreEnabled ? genreAnchor !== null : undefined}
              aria-controls={genreAnchor ? 'map-genre-options' : undefined}
              onClick={genreEnabled ? (event: MouseEvent<HTMLElement>) => setGenreAnchor(event.currentTarget) : undefined}
              sx={{
                display: 'flex', alignItems: 'center', flex: 1, height: 30, px: 0.5,
                border: 0, borderRadius: 1, color: 'text.primary',
                bgcolor: genreEnabled ? 'action.hover' : 'transparent',
                ...(genreEnabled && { cursor: 'pointer', '&:hover': { bgcolor: 'action.selected' } }),
              }}>genre</Typography>
            <Checkbox size="small" checked={genreEnabled} sx={{ p: 0.5 }}
              slotProps={{ input: { 'aria-label': '启用 genre 上色' } }}
              onChange={(_, checked) => {
                setGenreEnabled(checked)
                if (!checked) setGenreAnchor(null)
              }} />
          </Box>
          <Popover open={genreEnabled && genreAnchor !== null} anchorEl={genreAnchor} onClose={() => setGenreAnchor(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
            slotProps={{ paper: { id: 'map-genre-options', role: 'dialog', 'aria-labelledby': 'map-genre-title',
              sx: { p: 1.5, maxWidth: 'min(560px, calc(100vw - 32px))', maxHeight: '65vh' } } }}>
            <Typography id="map-genre-title" variant="subtitle2">genre（社团数）</Typography>
            {!boothData?.genreReady ? (
              <Typography variant="caption" color="warning.main">请先在 Crawler 整理 genre 数据</Typography>
            ) : <>
              <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
                <Button size="small" onClick={() => setSelectedGenres(null)}>全部上色</Button>
                <Button size="small" onClick={() => setSelectedGenres([])}>全部取消</Button>
              </Box>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                {boothData.genres.map(genre => {
                  const active = selectedGenres === null || selectedGenres.includes(genre.key)
                  return <Chip key={genre.key} size="small" label={`${genre.name || '未分类'}（${genre.count}）`}
                    title={genre.code ? `genre code: ${genre.code}` : '无 genre code'}
                    aria-pressed={active} variant={active ? 'filled' : 'outlined'}
                    icon={<Box component="span" sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: genre.color }} />}
                    onClick={() => setSelectedGenres(previous => previous === null ? [genre.key]
                      : previous.includes(genre.key) ? previous.filter(key => key !== genre.key) : [...previous, genre.key])} />
                })}
              </Box>
            </>}
          </Popover>
          <Accordion disableGutters elevation={0}>
            <AccordionSummary aria-controls="map-level-options" id="map-level-label"
              expandIcon={<Box sx={{ width: 7, height: 7, borderRight: '1px solid', borderBottom: '1px solid',
                transform: 'rotate(45deg)' }} />}>
              <Typography variant="body2">level</Typography>
            </AccordionSummary>
            <AccordionDetails sx={{ p: 0 }}>
              <FormGroup row aria-labelledby="map-level-label" sx={{ '& .MuiFormControlLabel-root': { m: 0, minHeight: 28 },
                '& .MuiCheckbox-root': { p: 0.5 }, '& .MuiFormControlLabel-label': { fontSize: 13 } }}>
                {[1, 2, 3, 4].map(level => (
                  <FormControlLabel key={level} label={String(level)}
                    control={<Checkbox size="small" checked={levels.includes(level)} onChange={(_, checked) => {
                      setLevels(previous => checked ? [...previous, level] : previous.filter(value => value !== level))
                    }} />} />
                ))}
              </FormGroup>
            </AccordionDetails>
          </Accordion>
          {!!data.namedRoutes?.length && (
            <Accordion disableGutters elevation={0}>
              <AccordionSummary aria-controls="map-route-options" id="map-routes-label"
                expandIcon={<Box sx={{ width: 7, height: 7, borderRight: '1px solid', borderBottom: '1px solid',
                  transform: 'rotate(45deg)' }} />}>
                <Typography variant="body2">routes</Typography>
              </AccordionSummary>
              <AccordionDetails sx={{ p: 0 }}>
                <FormGroup aria-labelledby="map-routes-label" sx={{ '& .MuiFormControlLabel-root': { m: 0, minHeight: 28 },
                  '& .MuiCheckbox-root': { p: 0.5 }, '& .MuiFormControlLabel-label': { fontSize: 12 } }}>
                  {data.namedRoutes.map(({ id, name, hall }) => (
                    <FormControlLabel key={id} label={name}
                      control={<Checkbox size="small" checked={selectedRoutes.has(id)}
                        sx={{ '&.Mui-checked': { color: hallRouteColor(hall) } }}
                        onChange={(_, checked) => setSelectedRoutes(previous => {
                          const next = new Set(previous)
                          if (checked) next.add(id)
                          else next.delete(id)
                          return next
                        })} />} />
                  ))}
                </FormGroup>
              </AccordionDetails>
            </Accordion>
          )}
          <Typography variant="caption" component="div" sx={{
            color: 'text.secondary', overflowWrap: 'anywhere', minHeight: '1.5em',
          }}>
            {hoverLabel || '—'}
          </Typography>
          </Box>
        </Paper>
        <Box sx={{
          position: 'absolute', left: 16, right: 236, top: 58, bottom: 36, zIndex: 1,
          display: 'flex', alignItems: 'flex-start', pointerEvents: 'none',
          '@media (max-width: 700px)': { right: 16, alignItems: 'flex-end' },
        }}>
          {!!routeStops.length && <RouteList stops={routeStops} load={loadBoothDetails} error={reorderError}
            hoveredStopId={hoveredRouteStop?.id} selectedStopId={selectedRouteStop ?? undefined}
            onContextMenu={(event, stop) => openColourMenu(event, stop.hit, stop.suffix)}
            onInspect={inspectStop} onSelect={stop => onBoothClick(stop.hit, stop.suffix)}
            onReorder={editRoute} onRemoveWaypoint={removeWaypoint} />}
          <Paper id="map-planner-panel" elevation={4} sx={{
            display: plannerOpen ? 'block' : 'none', width: 180, flexShrink: 0, maxHeight: '100%',
            overflow: 'auto', p: 2, pointerEvents: 'auto',
            ...accordionSx,
            '@media (max-width: 700px)': { width: 'clamp(144px, 42vw, 180px)', maxHeight: '40%' },
          }}>
          <Box role="group" aria-labelledby="map-planner-label">
            <Typography id="map-planner-label" variant="body2" sx={{ px: 0.5 }}>planner</Typography>
            <FormControlLabel label="route" sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
              control={<Switch size="small" checked={routeEnabled} disabled={!userId || !eventId || !weekday}
                onChange={(_, checked) => setRouteEnabled(checked)} />} />
            {routeEnabled && routeLoad === 'loading' && <LinearProgress aria-label="加载路线" />}
            {routeEnabled && routeLoadError && <Alert severity="warning" action={<Button size="small"
              onClick={() => setRouteAttempt(value => value + 1)}>重试</Button>}>{routeLoadError}</Alert>}
            {[...routeSaveErrors.values()].filter(error => error.userId === userId).map(error => <Alert key={error.scope}
              severity="warning" action={<Button size="small"
              onClick={() => {
                persistRoute(error.route, error.userId, error.eventId, error.weekday, error.scope, () => {
                    if (error.scope === favoriteScope && routeLoad === 'error') setRouteAttempt(value => value + 1)
                  })
              }}>重试</Button>}>{error.message}（{error.weekday}）</Alert>)}
            <Divider sx={controlDividerSx} />
            <Box sx={controlSectionSx}>
            {userId && (
              <Accordion disableGutters elevation={0} expanded={coefficientsOpen}
                onChange={(_, expanded) => setCoefficientsOpen(expanded)}>
                <AccordionSummary aria-controls="map-planner-coefficients" id="map-planner-coefficients-label"
                  expandIcon={<Box sx={{ width: 7, height: 7, borderRight: '1px solid', borderBottom: '1px solid',
                    transform: 'rotate(45deg)' }} />}>
                  <Typography variant="body2">颜色系数</Typography>
                </AccordionSummary>
                <AccordionDetails sx={{ p: 0.5, display: 'grid', gap: 0.5 }}>
                  {!colourConfig && <LinearProgress aria-label="加载颜色系数" />}
                  {colourConfig?.error && (
                    <Alert severity="warning" action={<Button size="small" onClick={() => {
                      setPlannerColours(null)
                      setColourAttempt(value => value + 1)
                    }}>重试</Button>}>{colourConfig.error}</Alert>
                  )}
                  {colourConfig?.colours.map(({ colour, coefficient }) => {
                    const value = drafts?.get(colour) ?? String(coefficient)
                    const saveError = saveErrors?.userId === userId ? saveErrors?.values.get(colour) : undefined
                    return (
                      <Box key={colour}>
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                        <Box title={colour} sx={{ width: 18, height: 18, border: '1px solid', borderColor: 'divider', bgcolor: colour }} />
                        <TextField size="small" type="number" value={value} error={invalidCoefficient(value)}
                          sx={{ width: 84 }} slotProps={{ htmlInput: { 'aria-label': `${colour} 系数`, min: 0, max: 1000, step: 'any' } }}
                          onChange={event => {
                            const nextValue = event.target.value
                            setCoefficientDraft(previous => ({
                              userId, values: new Map([...(previous?.userId === userId ? previous.values : []), [colour, nextValue]]),
                            }))
                            if (!invalidCoefficient(nextValue)) persistCoefficient(userId, colour, Number(nextValue))
                          }} />
                      </Box>
                      {saveError && <Alert severity="warning" action={<Button size="small" disabled={invalidCoefficient(value)}
                        onClick={() => persistCoefficient(userId, colour, Number(value))}>重试</Button>}>{saveError}</Alert>}
                      </Box>
                    )
                  })}
                </AccordionDetails>
              </Accordion>
            )}
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5 }}>
              <Typography variant="body2" sx={{ fontWeight: plannerSide === '東' ? 700 : 400 }}>東</Typography>
              <Switch size="small" checked={plannerSide === '西南'}
                onChange={(_, checked) => {
                  setPlannerSide(checked ? '西南' : '東')
                  setPlannerIssue(null)
                }}
                slotProps={{ input: { role: 'switch', 'aria-label': 'planner：東 / 西南' } }}
                sx={{
                  '& .MuiSwitch-thumb': { background: plannerColor },
                  '& .MuiSwitch-track, & .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': {
                    background: plannerColor, opacity: 0.35,
                  },
                }} />
              <Typography variant="body2" sx={{ fontWeight: plannerSide === '西南' ? 700 : 400 }}>西南</Typography>
            </Box>
            <Button size="small" fullWidth disabled={calculationDisabled} onClick={() => {
              if (!routeEnabled) { setRouteEnabled(true); return }
              if (hasRoute) { setRecalculateScope(favoriteScope); return }
              if (calculateRoute()) { setRouteLoad('ready'); setRouteLoadError(null) }
            }}>{hasRoute ? 're-cal route' : 'cal route'}</Button>
            {plannerIssue?.favorites === favoriteHighlights && plannerIssue.transforms === transforms && (
              <Typography variant="caption" component="div" role="status" color="warning.dark" sx={{ px: 0.5 }}>
                {plannerIssue.message}
              </Typography>
            )}
            </Box>
          </Box>
          </Paper>
          <Button size="small" aria-label={plannerOpen ? '收起 planner' : '展开 planner'}
            aria-expanded={plannerOpen} aria-controls="map-planner-panel"
            onClick={() => setPlannerOpen(open => !open)}
            sx={{ minWidth: 24, width: 24, height: 48, mt: 1, p: 0, flexShrink: 0,
              borderRadius: '0 4px 4px 0', bgcolor: 'background.paper', color: 'text.primary',
              boxShadow: 4, pointerEvents: 'auto', '&:hover': { bgcolor: 'action.hover' },
              '@media (max-width: 700px)': { mt: 0, mb: 1 } }}>
            <Box sx={{ width: 8, height: 8, borderTop: '1.5px solid', borderRight: '1.5px solid',
              transform: plannerOpen ? 'rotate(-135deg)' : 'rotate(45deg)' }} />
          </Button>
        </Box>
        <Dialog open={recalculateScope !== null && recalculateScope === favoriteScope && routeEnabled}
          onClose={() => setRecalculateScope(null)} aria-labelledby="recalculate-route-title"
          aria-describedby="recalculate-route-warning">
          <DialogTitle id="recalculate-route-title">重新规划路线</DialogTitle>
          <DialogContent>
            <Alert severity="warning" id="recalculate-route-warning">重新规划将覆盖当前路线，包括途经点和调整后的顺序。</Alert>
          </DialogContent>
          <DialogActions>
            <Button autoFocus onClick={() => setRecalculateScope(null)}>取消</Button>
            <Button color="error" variant="contained" disabled={calculationDisabled || !hasRoute}
              onClick={() => {
                setRecalculateScope(null)
                if (calculateRoute()) { setRouteLoad('ready'); setRouteLoadError(null) }
              }}>确认重新规划</Button>
          </DialogActions>
        </Dialog>
        </>}
      </OsmBasemap>
  )
}
