import type { OsmMapData } from './basemap/osm'
import { featureLevels, tagValues } from './basemap/osm'
import { fitViewport, rotatePoint, screenToWorld, viewportBounds, worldToScreen, pointInRing } from './basemap/viewport'
import type { Point, Size, Viewport } from './basemap/viewport'
import type { CorporateWorldMap } from './hall/corporatePlacement'
import { filteredLevelStyle, hallLabel, matchesLevels } from './style'
import { HallMapLayer, defaultHallDisplay, hallMetadata, hallRouteColor } from './hall/HallMapLayer'
import type { HallDisplay } from './hall/HallMapLayer'
import { hallMatrix, hallWorldBounds } from './hall/halls'
import { HallVisibility, intersectsBounds } from './hall/hallVisibility'
import type { HallPlacement, HallTransforms, MapHall } from './hall/halls'
import { outsideHallKey, projectHallPerimeter } from './hall/hallPerimeter'
import { areaRoutePoint, boothRoutePoint, buildNavigation, greedyBoothRoute, orderedBoothRoute, plannerRouteProgress, queueStart, reorderBoothRoute, shortestRoute, snapPathPoint } from './planner/navigation'
import type { PlannerSide, RoutePoint, RouteStep } from './planner/navigation'
import type { Bounds } from './basemap/viewport'
import type { HallRegistrationReport } from './hall/hallRegistration'
import { boothHover, BoothOccupancy } from './booth/boothOccupancy'
import type { GenreBoothLocation, MapBoothData, MapBoothImage } from '../booths/api'
import { boothImageMinCssPx, BoothImages } from './booth/boothImages'
import { drawGenreMarker, genreFocusTarget } from './booth/genreFocus'
import type { GenreMarker } from './booth/genreFocus'
import type { PreviewBooth } from '../preview/data'
import type { FavoriteHighlights } from './booth/favoriteHighlights'
import { localPath } from './basemap/BasemapRenderer'
import type { BasemapFrame, BasemapPass, BasemapRenderer, StyledFeature } from './basemap/BasemapRenderer'
import { savedStopKey } from './planner/savedRoute'
import type { SavedStop } from './planner/savedRoute'
import { drawRoutePulses, plannerGradient, plannerProgressColor } from './planner/routeDrawing'

export interface MapBoothHit {
  hallGroup: string
  island: string
  number: string
  suffix: 'a' | 'b'
}

export interface MapCorporateBoothHit {
  id: string
  label: string
}

export interface RouteListBooth {
  kind: 'booth'
  id: string
  hit: MapBoothHit
  suffix: 'a' | 'b' | 'ab'
  colour: string
}

export interface RouteListWaypoint {
  kind: 'waypoint'
  id: string
  point: Point
  anchor: Point
  level: number
  insideHall: boolean
}

export type RouteListStop = RouteListBooth | RouteListWaypoint
type PlannedBooth = RoutePoint & RouteListBooth & { hallIndex: number; bbox: PreviewBooth['bbox']; coefficient: number }
type PlannedStop = PlannedBooth | (RoutePoint & RouteListWaypoint)
type PlannedRoute = { queue: NonNullable<ReturnType<typeof queueStart>>; visited: PlannedStop[]; legs: RouteStep[][] }

function approachPoints({ origin, front, point }: RoutePoint): Point[] {
  if (!origin) return []
  return front ? [origin, front, point] : [origin, point]
}

function itemBaseLevel(levels: readonly number[]): number {
  return levels.length ? Math.min(...levels) : 0
}

export class ComiketMapLayer {
  private readonly map: BasemapRenderer
  private readonly data: OsmMapData
  private readonly routeContext: CanvasRenderingContext2D
  private readonly boothImageContext: CanvasRenderingContext2D
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  private routePulsesEnabled = true
  private routeFrame: number | null = null
  private genreMarker: GenreMarker | null = null
  private readonly levelsByFeature = new Map<StyledFeature, number[]>()
  private readonly namedRoutePaths: { id: string; member: StyledFeature; area: boolean; color: string; fill: string }[]
  private selectedRoutes: ReadonlySet<string> = new Set()
  private get size() { return this.map.size }
  private get view() { return this.map.view }
  private get pixelRatio() { return this.map.pixelRatio }
  private get origin() { return this.map.origin }
  private get metersPerUnit() { return this.map.metersPerUnit }
  private halls: MapHall[] = []
  private transforms: HallTransforms = { schemaVersion: 1, placements: [] }
  private hallDisplay: HallDisplay = defaultHallDisplay
  private annotateIslandKana = false
  private selectedHall: number | null = null
  private registrationReports: HallRegistrationReport[] = []
  private readonly hallLayer = new HallMapLayer()
  private selectedLevels = new Set<number>()
  private corporateMap: CorporateWorldMap | null = null
  private corporateFavorites: ReadonlyMap<string, string> = new Map()
  private corporateBoothImages: ReadonlyMap<string, string> = new Map()
  private corporateImagesEnabled = true
  private readonly corporateImageCache = new Map<string, HTMLImageElement | 'loading' | 'error'>()
  private corporateImageActive = 0
  private disposed = false
  private hoveredCorporateId: string | null = null
  private pointer: Point | null = null
  private readonly hitIndexes = new WeakMap<MapHall, HallVisibility>()
  private readonly onHover: (
    label: string,
    clickable: boolean,
    hit: MapBoothHit | null,
    colour?: string,
    corporateHit?: MapCorporateBoothHit | null,
  ) => void
  private readonly onPlannedRoute: (stops: RouteListStop[]) => void
  private hoverLabel = ''
  private hoverFrame: number | null = null
  private occupancy: BoothOccupancy | null = null
  private boothData: MapBoothData | null = null
  private boothImages: BoothImages | null = null
  private imageRows: readonly MapBoothImage[] | null = null
  private imageError: ((message: string) => void) | null = null
  private favoriteHighlights: FavoriteHighlights | null = null
  private readonly boothColours = new Map<PreviewBooth['bbox'], string>()
  private genreDisplay: { enabled: boolean; selected: ReadonlySet<string> | null } = { enabled: false, selected: null }

  setGenreDisplay(enabled: boolean, selected: string[] | null) {
    this.genreDisplay = { enabled, selected: selected ? new Set(selected) : null }
    if (!enabled) this.clearGenreMarker()
    this.requestDraw()
  }
  setIslandKanaAnnotation(enabled: boolean) {
    this.annotateIslandKana = enabled
    this.requestDraw()
  }

  setBoothImages(rows: readonly MapBoothImage[] | null, reportError: (message: string) => void) {
    if (rows === this.imageRows && reportError === this.imageError) return
    this.boothImages?.dispose()
    this.imageRows = rows
    this.imageError = reportError
    this.boothImages = rows ? new BoothImages(this.boothImageContext, rows, () => this.requestDraw(), reportError) : null
    this.boothImages?.setHalls(this.halls)
    this.requestDraw()
  }

  clearGenreMarker() {
    this.genreMarker = null
    this.updateRoutePulses()
  }

  focusGenre(locations: readonly GenreBoothLocation[], color: string, markFirst: boolean): string | null {
    if (!this.view) throw new Error('地图尚未就绪')
    const halls = this.halls.filter(hall => matchesLevels([hallMetadata(hall).level], this.selectedLevels)
      && this.transforms.placements.some(placement => placement.hallIndex === hall.index))
    const target = genreFocusTarget(halls, this.transforms, locations)
    this.map.centerOn(target.center)
    this.genreMarker = markFirst ? { corners: target.first, color, started: performance.now() } : null
    this.updateRoutePulses()
    return target.unmatched ? `${target.unmatched} 个该 Genre 摊位无法匹配地图，仅定位已匹配摊位` : null
  }
  private hover: { hallIndex: number; bbox: PreviewBooth['bbox'] } | null = null
  private pdfImages: ReadonlyMap<MapHall, HTMLImageElement> = new Map()
  private routesVisible = false
  private navigation: ReturnType<typeof buildNavigation> | null = null
  private routeStart: RoutePoint | null = null
  private routeEnd: RoutePoint | null = null
  private manualSegments: { line: Path2D; levels: readonly number[] }[] = []
  private manualApproaches: { path: Path2D; levels: readonly number[] }[] = []
  private plannedRoute: PlannedRoute | null = null
  private inspectedStop: PlannedStop | null = null
  private plannedSegments: { line: Path2D; start: Point; end: Point; from: number; to: number; levels: readonly number[] }[] = []
  private plannedApproaches: { path: Path2D; color: string; levels: readonly number[] }[] = []
  private plannedBoothFlashes: { corners: Point[]; distance: number; colour: string; levels: readonly number[] }[] = []
  private routeHover: { hallIndex: number; booth: PreviewBooth; bbox: PreviewBooth['bbox'] } | null = null

  hasNavigationSelection() { return this.routeStart !== null }

  clearNavigation() {
    if (this.plannedRoute) {
      this.plannedRoute = null
      this.inspectedStop = null
      this.onPlannedRoute([])
    }
    this.plannedSegments = []
    this.manualSegments = []
    this.manualApproaches = []
    this.updateRoutePulses()
    this.plannedApproaches = []
    this.plannedBoothFlashes = []
    this.routeStart = this.routeEnd = null
    this.requestDraw()
  }

  clearPlannedRoute() {
    if (this.plannedRoute) this.clearNavigation()
  }

  reorderPlannedRoute(from: number, to: number): string | null {
    const route = this.plannedRoute
    if (!route || !this.navigation || !route.visited[from] || !route.visited[to]) return '路线已失效，请重新计算。'
    if (from === to) return null
    const reordered = reorderBoothRoute(this.navigation, route.queue.start, route, from, to)
    if (!reordered) return '按此顺序无法到达所有摊位，已保留原路线。'
    this.drawPlannedRoute({ queue: route.queue, ...reordered })
    return null
  }

  insertPlannedWaypoint(screen: Point, after: number): string | null {
    const route = this.plannedRoute
    const navigation = this.navigation
    if (!route || !navigation || !route.visited[after] || !this.view) return '路线已失效，请重新计算。'
    const origin = screenToWorld(screen, this.view, this.size)
    if (Math.abs(origin.x) > 20037509 || Math.abs(origin.y) > 20037509) return '途经点超出地图范围。'
    const area = areaRoutePoint(navigation, this.data.features, origin, this.selectedLevels)
    if (area && !area.target) return area.error
    const snapped = area?.target ? { target: area.target, level: area.level }
      : snapPathPoint(navigation, origin, this.selectedLevels)
    if (!snapped) return '附近没有可接入的导航路径。'
    if (Math.abs(snapped.target.point.x) > 20037509 || Math.abs(snapped.target.point.y) > 20037509) {
      return '吸附的路径点超出地图范围。'
    }
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('')
    const waypoint: PlannedStop = {
      kind: 'waypoint', id, edge: snapped.target.edge, point: snapped.target.point, anchor: origin,
      insideHall: Boolean(snapped.target.insideHall), level: snapped.level,
    }
    const visited = [...route.visited]
    visited.splice(after + 1, 0, waypoint)
    const updated = orderedBoothRoute(navigation, route.queue.start, visited)
    if (!updated) return '途经点无法连通当前路线，已保留原路线。'
    this.drawPlannedRoute({ queue: route.queue, ...updated })
    return null
  }

  removePlannedWaypoint(index: number): string | null {
    const route = this.plannedRoute
    if (!route || !this.navigation || route.visited[index]?.kind !== 'waypoint') return '路线已失效，请重新计算。'
    const updated = orderedBoothRoute(this.navigation, route.queue.start, route.visited.filter((_, i) => i !== index))
    if (!updated) return '删除途经点后路线无法连通，已保留原路线。'
    this.drawPlannedRoute({ queue: route.queue, ...updated })
    return null
  }

  addPlannedBooth(hit: MapBoothHit, suffix?: RouteListBooth['suffix']): string | null {
    const route = this.plannedRoute
    const navigation = this.navigation
    const favorites = this.favoriteHighlights
    if (!route || !navigation || !favorites) return '当前没有可编辑的路线。'
    const targetIsland = hit.island.normalize('NFKC')
    const targetNumber = hit.number.padStart(2, '0')
    const targetSuffix = suffix ?? hit.suffix
    let matched: {
      stop: typeof favorites.stops[number]
      hall: MapHall
      island: string
      resolvedSuffix: 'a' | 'b' | 'ab'
    } | null = null
    for (const stop of favorites.stops) {
      const hall = navigation.byHall.get(stop.hallIndex)?.hall
      if (!hall || hall.name !== hit.hallGroup) continue
      const island = stop.booth.islandId ? hall.islandCodes.get(stop.booth.islandId) : null
      if (!island || island.normalize('NFKC') !== targetIsland) continue
      if (!stop.booth.number || stop.booth.number.padStart(2, '0') !== targetNumber) continue
      const half = hall.page.halfBooths?.find(item => item.bbox === stop.bbox)?.suffix
      const resolvedSuffix: 'a' | 'b' | 'ab' = half === 'a' || half === 'b' ? half : 'ab'
      if (resolvedSuffix === 'ab' || targetSuffix === 'ab' || resolvedSuffix === targetSuffix) {
        matched = { stop, hall, island, resolvedSuffix }
        break
      }
    }
    if (!matched) return '该摊位未收藏或无法匹配当前地图。'
    const { stop, hall, island, resolvedSuffix } = matched
    const key = savedStopKey({
      hallGroup: hall.name!,
      island,
      number: stop.booth.number!,
      suffix: resolvedSuffix,
    })
    if (route.visited.some(item => item.kind === 'booth'
      && savedStopKey({ ...item.hit, suffix: item.suffix }) === key)) {
      return '该摊位已在当前路线中。'
    }
    const { target } = boothRoutePoint(navigation, stop.hallIndex, stop.booth, stop.bbox)
    if (!target) return '无法将该摊位接入当前路线。'
    const added: PlannedBooth = {
      ...target,
      kind: 'booth',
      coefficient: 1,
      hallIndex: stop.hallIndex,
      bbox: stop.bbox,
      suffix: resolvedSuffix,
      id: JSON.stringify([stop.hallIndex, stop.booth.id, resolvedSuffix]),
      colour: this.boothColours.get(stop.bbox) ?? stop.colours[0],
      hit: {
        hallGroup: hall.name!,
        island,
        number: stop.booth.number!,
        suffix: resolvedSuffix === 'b' ? 'b' : 'a',
      },
    }
    const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
    let bestIndex = route.visited.length
    let bestDelta = Infinity
    for (let i = 0; i <= route.visited.length; i++) {
      const prev = i === 0 ? route.queue.start.point : route.visited[i - 1]!.point
      const next = i === route.visited.length ? null : route.visited[i]!.point
      const delta = next
        ? dist(prev, added.point) + dist(added.point, next) - dist(prev, next)
        : dist(prev, added.point)
      if (delta < bestDelta) {
        bestDelta = delta
        bestIndex = i
      }
    }
    const visited = [...route.visited]
    visited.splice(bestIndex, 0, added)
    const updated = orderedBoothRoute(navigation, route.queue.start, visited)
    if (!updated) return '无法将该摊位接入当前路线，已保留原路线。'
    this.drawPlannedRoute({ queue: route.queue, ...updated })
    return null
  }

  removePlannedBooth(index: number): string | null {
    const route = this.plannedRoute
    if (!route || !this.navigation || route.visited[index]?.kind !== 'booth') return '路线已失效，请重新计算。'
    const remaining = route.visited.filter((_, i) => i !== index)
    if (!remaining.some(stop => stop.kind === 'booth')) return '路线中至少需要保留一个摊位。'
    const updated = orderedBoothRoute(this.navigation, route.queue.start, remaining)
    if (!updated) return '移除该摊位后路线无法连通，已保留原路线。'
    if (this.inspectedStop === route.visited[index]) this.inspectedStop = null
    this.drawPlannedRoute({ queue: route.queue, ...updated })
    return null
  }

  syncFavoriteRoute(
    side: PlannerSide,
    coefficients: ReadonlyMap<string, number>,
    fallbackSavedStops?: readonly SavedStop[],
  ): { added: number; removed: number; skipped: number; error: string | null } {
    const favorites = this.favoriteHighlights
    if (!favorites || (!favorites.stops.length && !favorites.unmatched)) {
      return { added: 0, removed: 0, skipped: 0, error: '当天没有收藏摊位。' }
    }
    const navigation = this.navigation ??= buildNavigation(this.data, this.halls, this.transforms, hall => hallMetadata(hall).level)
    const eligibleByKey = new Map<string, PlannedBooth>()
    for (const stop of favorites.stops) {
      const coefficient = Math.max(...stop.colours.map(colour => coefficients.get(colour) ?? 1))
      if (coefficient === 0) continue
      const { target } = boothRoutePoint(navigation, stop.hallIndex, stop.booth, stop.bbox)
      const hall = navigation.byHall.get(stop.hallIndex)?.hall
      const island = stop.booth.islandId && hall?.islandCodes.get(stop.booth.islandId)
      if (!target || !hall?.name || !island || !stop.booth.number) continue
      const half = hall.page.halfBooths?.find(item => item.bbox === stop.bbox)?.suffix
      const suffix: 'a' | 'b' | 'ab' = half === 'a' || half === 'b' ? half : 'ab'
      const key = savedStopKey({ hallGroup: hall.name, island, number: stop.booth.number, suffix })
      eligibleByKey.set(key, {
        ...target,
        kind: 'booth',
        coefficient,
        hallIndex: stop.hallIndex,
        bbox: stop.bbox,
        suffix,
        id: JSON.stringify([stop.hallIndex, stop.booth.id, suffix]),
        colour: this.boothColours.get(stop.bbox) ?? stop.colours[0],
        hit: { hallGroup: hall.name, island, number: stop.booth.number, suffix: suffix === 'b' ? 'b' : 'a' },
      })
    }
    if (!eligibleByKey.size) {
      return { added: 0, removed: 0, skipped: 0, error: '没有符合条件的收藏摊位。' }
    }

    let queue: NonNullable<ReturnType<typeof queueStart>>
    const keptKeys = new Set<string>()
    const visited: PlannedStop[] = []
    let removed = 0

    if (this.plannedRoute) {
      queue = this.plannedRoute.queue
      for (const stop of this.plannedRoute.visited) {
        if (stop.kind === 'waypoint') {
          visited.push(stop)
          continue
        }
        const key = savedStopKey({ ...stop.hit, suffix: stop.suffix })
        const refreshed = eligibleByKey.get(key)
        if (refreshed && !keptKeys.has(key)) {
          keptKeys.add(key)
          visited.push(refreshed)
        } else {
          removed++
        }
      }
    } else if (fallbackSavedStops?.length) {
      const nextQueue = queueStart(this.data, navigation, side)
      if (!nextQueue) return { added: 0, removed: 0, skipped: 0, error: `无法接入${side}待機列。` }
      queue = nextQueue
      for (const stop of fallbackSavedStops) {
        if ('type' in stop) {
          const snapped = snapPathPoint(navigation, { x: stop.anchorX, y: stop.anchorY }, new Set([stop.level]), stop.insideHall)
          if (snapped) {
            visited.push({
              ...snapped.target,
              kind: 'waypoint',
              id: stop.id,
              anchor: { x: stop.anchorX, y: stop.anchorY },
              level: stop.level,
              insideHall: stop.insideHall,
            })
          }
          continue
        }
        const key = savedStopKey(stop)
        const refreshed = eligibleByKey.get(key)
        if (refreshed && !keptKeys.has(key)) {
          keptKeys.add(key)
          visited.push(refreshed)
        } else {
          removed++
        }
      }
    } else {
      return { added: 0, removed: 0, skipped: 0, error: '当前没有可更新的路线，请先生成路线。' }
    }

    const toAdd = [...eligibleByKey.entries()]
      .filter(([key]) => !keptKeys.has(key))
      .map(([, stop]) => stop)
    const reachableToAdd: PlannedBooth[] = []
    let skipped = 0
    for (const candidate of toAdd) {
      if (shortestRoute(navigation.nodes, navigation.edges, queue.start, candidate)) {
        reachableToAdd.push(candidate)
      } else {
        skipped++
      }
    }

    if (keptKeys.size === 0 && visited.length === 0) {
      if (!reachableToAdd.length) {
        return { added: 0, removed, skipped, error: `无法从${side}待機列到达收藏摊位。` }
      }
      const fresh = greedyBoothRoute(navigation, queue.start, reachableToAdd)
      if (!fresh.visited.length) {
        return { added: 0, removed, skipped, error: `无法从${side}待機列到达收藏摊位。` }
      }
      this.inspectedStop = null
      this.drawPlannedRoute({ queue, visited: fresh.visited, legs: fresh.legs })
      return {
        added: fresh.visited.length,
        removed,
        skipped: skipped + (reachableToAdd.length - fresh.visited.length),
        error: null,
      }
    }

    const remaining = [...reachableToAdd]
    let added = 0
    const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
    while (remaining.length > 0) {
      let bestItemIdx = 0
      let bestInsertIdx = visited.length
      let bestDelta = Infinity
      for (let r = 0; r < remaining.length; r++) {
        const candidate = remaining[r]!
        for (let i = 0; i <= visited.length; i++) {
          const prev = i === 0 ? queue.start.point : visited[i - 1]!.point
          const next = i === visited.length ? null : visited[i]!.point
          const delta = next
            ? dist(prev, candidate.point) + dist(candidate.point, next) - dist(prev, next)
            : dist(prev, candidate.point)
          if (delta < bestDelta) {
            bestDelta = delta
            bestItemIdx = r
            bestInsertIdx = i
          }
        }
      }
      const [chosen] = remaining.splice(bestItemIdx, 1)
      visited.splice(bestInsertIdx, 0, chosen!)
      added++
    }

    const updated = orderedBoothRoute(navigation, queue.start, visited)
    if (!updated) {
      return { added: 0, removed: 0, skipped, error: '更新后的路线无法在当前地图中连通，已保留原路线。' }
    }
    this.inspectedStop = null
    this.drawPlannedRoute({ queue, ...updated })
    return { added, removed, skipped, error: null }
  }

  inspectPlannedStop(stop: RouteListStop | null) {
    this.inspectedStop = this.plannedRoute?.visited.find(candidate => candidate === stop) ?? null
    const point = this.inspectedStop?.origin ?? this.inspectedStop?.point
    if (point && this.view) {
      const { x, y } = worldToScreen(point, this.view, this.size)
      const { width, height } = this.size
      if (x < 0 || x > width || y < 0 || y > height) {
        this.map.centerOn(point)
      }
    }
    this.requestDraw()
  }

  focusPlannedStop(stop: RouteListStop, visibleBottomRatio = 0) {
    this.inspectedStop = this.plannedRoute?.visited.find(candidate => candidate === stop) ?? null
    const point = this.inspectedStop?.origin ?? this.inspectedStop?.point
    if (point && this.view) {
      this.map.centerOn(point)
      if (visibleBottomRatio > 0) {
        this.map.pan(0, -this.size.height * (visibleBottomRatio / 2))
      }
    }
    this.requestDraw()
  }

  plannedStopAnchor(): Point | null {
    const point = this.inspectedStop?.origin ?? this.inspectedStop?.point
    if (!point || !this.view) return null
    return worldToScreen(point, this.view, this.size)
  }

  visiblePlannedBooths(maxCount = 12): Array<{ stop: RouteListBooth; anchor: Point; distToCenter: number }> {
    if (!this.plannedRoute || !this.navigation || !this.view
      || !this.hallDisplay.visible || !this.hallDisplay.boxes
      || this.view.scale < 7) return []
    const cx = this.size.width / 2
    const cy = this.size.height / 2
    const visible: Array<{ stop: RouteListBooth; anchor: Point; distToCenter: number }> = []
    for (const stop of this.plannedRoute.visited) {
      if (stop.kind !== 'booth') continue
      const hall = this.navigation.byHall.get(stop.hallIndex)?.hall
      if (!hall || !matchesLevels([hallMetadata(hall).level], this.selectedLevels)) continue
      const worldPoint = stop.origin ?? stop.point
      const screen = worldToScreen(worldPoint, this.view, this.size)
      if (screen.x < 0 || screen.x > this.size.width
        || screen.y < 0 || screen.y > this.size.height) continue
      visible.push({
        stop,
        anchor: screen,
        distToCenter: Math.hypot(screen.x - cx, screen.y - cy),
      })
    }
    visible.sort((a, b) => a.distToCenter - b.distToCenter)
    return visible.slice(0, maxCount)
  }

  planFavoriteRoute(side: PlannerSide, coefficients: ReadonlyMap<string, number>, savedStops?: readonly SavedStop[]): string | null {
    const favorites = this.favoriteHighlights
    if (!favorites || (!favorites.stops.length && !favorites.unmatched)) return '当天没有收藏摊位。'
    const eligible = favorites.stops.flatMap(stop => {
      const coefficient = Math.max(...stop.colours.map(colour => coefficients.get(colour) ?? 1))
      return coefficient === 0 && !savedStops ? [] : [{ ...stop, coefficient }]
    })
    let unmatched = 0
    for (const [colour, count] of favorites.unmatchedByColour) {
      if (coefficients.get(colour) !== 0) unmatched += count
    }
    if (!eligible.length) return unmatched ? '收藏摊位无法匹配当前地图。' : '没有参与路线规划的收藏摊位。'
    const navigation = this.navigation ??= buildNavigation(this.data, this.halls, this.transforms, hall => hallMetadata(hall).level)
    const queue = queueStart(this.data, navigation, side)
    if (!queue) return `无法接入${side}待機列。`
    const targets = eligible.flatMap(({ hallIndex, booth, bbox, coefficient, colours }): PlannedBooth[] => {
      const { target } = boothRoutePoint(navigation, hallIndex, booth, bbox)
      const hall = navigation.byHall.get(hallIndex)?.hall
      const island = booth.islandId && hall?.islandCodes.get(booth.islandId)
      if (!target || !hall?.name || !island || !booth.number) return []
      const half = hall.page.halfBooths?.find(half => half.bbox === bbox)?.suffix
      const suffix = half === 'a' || half === 'b' ? half : 'ab'
      return [{ ...target, kind: 'booth', coefficient, hallIndex, bbox, suffix, id: JSON.stringify([hallIndex, booth.id, suffix]),
        colour: this.boothColours.get(bbox) ?? colours[0],
        hit: { hallGroup: hall.name, island, number: booth.number, suffix: suffix === 'b' ? 'b' : 'a' } }]
    })
    if (savedStops) {
      const byKey = new Map(targets.map(stop => [savedStopKey({ ...stop.hit, suffix: stop.suffix }), stop]))
      const ordered = savedStops.map((stop): PlannedStop | undefined => {
        if (!('type' in stop)) return byKey.get(savedStopKey(stop))
        const snapped = snapPathPoint(navigation, { x: stop.anchorX, y: stop.anchorY }, new Set([stop.level]), stop.insideHall)
        return snapped ? { ...snapped.target, kind: 'waypoint', id: stop.id,
          anchor: { x: stop.anchorX, y: stop.anchorY }, level: stop.level, insideHall: stop.insideHall } : undefined
      })
      if (ordered.some(stop => !stop) || new Set(ordered).size !== ordered.length) {
        return '保存的路线包含已失效或未收藏的摊位，请检查收藏后重新规划。'
      }
      const route = orderedBoothRoute(navigation, queue.start, ordered.filter((stop): stop is PlannedStop => Boolean(stop)))
      if (!route) return '保存的路线无法在当前地图中连通，请重新规划。'
      this.inspectedStop = null
      this.drawPlannedRoute({ queue, ...route })
      return null
    }
    const { legs, visited } = greedyBoothRoute(navigation, queue.start, targets)
    if (!visited.length) return `无法从${side}待機列到达收藏摊位。`
    this.inspectedStop = null
    this.drawPlannedRoute({ queue, visited, legs })
    const skipped = eligible.length + unmatched - visited.length
    return skipped ? `${skipped} 个收藏摊位未能纳入路线。` : null
  }

  private drawPlannedRoute(route: PlannedRoute) {
    this.plannedRoute = route
    const { queue, visited, legs } = route
    const entry = queue.points.slice(1).map((end, i) => ({
      start: queue.points[i],
      end,
      levels: queue.entryLevels[i]?.length ? queue.entryLevels[i] : (queue.start.edge.levels ?? []),
    }))
    const progress = plannerRouteProgress([entry, ...legs])
    this.plannedSegments = progress.flat().filter(({ start, end }) => start.x !== end.x || start.y !== end.y)
      .map(step => ({ ...step, levels: step.levels ?? [], line: localPath([[step.start, step.end]], this.origin, false) }))
    this.plannedApproaches = visited.map((stop, index) => ({
      path: localPath([approachPoints(stop)], this.origin, false),
      color: plannerProgressColor(progress[index + 1].at(-1)?.to ?? 0),
      levels: stop.kind === 'waypoint'
        ? [stop.level]
        : [hallMetadata(this.navigation!.byHall.get(stop.hallIndex)!.hall).level],
    }))
    const legLength = (steps: readonly { start: Point; end: Point }[]) => steps.reduce((sum, { start, end }) =>
      sum + Math.hypot(end.x - start.x, end.y - start.y), 0)
    let distance = legLength(entry)
    this.plannedBoothFlashes = visited.flatMap((stop, index) => {
      distance += legLength(legs[index])
      if (stop.kind === 'waypoint') return []
      const { hallIndex, bbox, colour } = stop
      const { hall, toWorld } = this.navigation!.byHall.get(hallIndex)!
      const { x, y, width, height } = bbox
      // Leave room for the hall grid stroke, which is painted on the base canvas.
      const insetX = Math.min(2, width / 4), insetY = Math.min(2, height / 4)
      const corners = [
        { x: x + insetX, y: y + insetY }, { x: x + width - insetX, y: y + insetY },
        { x: x + width - insetX, y: y + height - insetY }, { x: x + insetX, y: y + height - insetY },
      ].map(toWorld)
      return [{ corners, distance, colour, levels: [hallMetadata(hall).level] }]
    })
    this.manualSegments = []
    this.manualApproaches = []
    this.routeStart = { ...queue.start, origin: queue.points[0] }
    this.routeEnd = visited[visited.length - 1]
    this.requestDraw()
    this.updateRoutePulses()
    this.onPlannedRoute(visited)
  }

  selectNavigationPoint() {
    this.updateHover()
    const hover = this.routeHover
    if (!hover && (!this.pointer || !this.view)) return false
    if (this.routeEnd) return true
    this.navigation ??= buildNavigation(this.data, this.halls, this.transforms, hall => hallMetadata(hall).level)
    const selection = hover ? boothRoutePoint(this.navigation, hover.hallIndex, hover.booth, hover.bbox)
      : this.pointer && this.view ? areaRoutePoint(this.navigation, this.data.features,
        screenToWorld(this.pointer, this.view, this.size), this.selectedLevels) : null
    if (!selection) return false
    if (!selection.target) {
      console.warn('Map navigation:', selection.error)
      return true
    }
    if (!this.routeStart) {
      this.routeStart = selection.target
      this.manualApproaches = [{ path: localPath([approachPoints(selection.target)], this.origin, false), levels: selection.target.edge.levels ?? [] }]
      this.requestDraw()
      return true
    }
    const route = shortestRoute(this.navigation.nodes, this.navigation.edges, this.routeStart, selection.target)
    if (!route) {
      console.warn('Map navigation: 起点无法到达该终点。')
      return true
    }
    this.routeEnd = selection.target
    this.manualSegments = route.steps.filter(({ start, end }) => start.x !== end.x || start.y !== end.y)
      .map(step => ({ line: localPath([[step.start, step.end]], this.origin, false), levels: step.levels ?? [] }))
    const startApproach = approachPoints(this.routeStart)
    const endApproach = approachPoints(this.routeEnd)
    this.manualApproaches = [
      { path: localPath([startApproach], this.origin, false), levels: this.routeStart.edge.levels ?? [] },
      { path: localPath([endApproach], this.origin, false), levels: this.routeEnd.edge.levels ?? [] },
    ]
    this.requestDraw()
    return true
  }
  private readonly perimeterPaths = new WeakMap<MapHall, {
    placement: HallPlacement; perimeter: Path2D; links: Path2D
  }>()

  private projectedPerimeter(hall: MapHall, placement: HallPlacement) {
    if (!hall.pathGraph) return null
    const key = outsideHallKey(hall.labels.map(label => label.code))
    const route = key ? this.data.outsideHallRoutes.get(key) : undefined
    if (!route?.length) return null
    const cached = this.perimeterPaths.get(hall)
    if (cached?.placement === placement) return cached
    const [a, b, c, d, e, f] = hallMatrix(hall, placement)
    const nodes = hall.pathGraph.nodes.map(({ x, y }) => ({ x: a * x + c * y + e, y: b * x + d * y + f }))
    const projection = projectHallPerimeter(nodes, hall.pathGraph.edges, route)
    if (projection.disconnected) {
      console.warn(`OSM outside-hall=${key}: ${projection.disconnected} 条框线边的投影位于不连通的路段，已跳过。`)
    }
    const paths = {
      placement, perimeter: localPath(projection.perimeter, this.origin, false),
      links: localPath(projection.links, this.origin, false),
    }
    this.perimeterPaths.set(hall, paths)
    return paths
  }

  setRoutesVisible(visible: boolean) {
    if (this.routesVisible === visible) return
    this.routesVisible = visible
    this.requestDraw()
  }

  setSelectedRoutes(routes: ReadonlySet<string>) {
    if (this.selectedRoutes === routes) return
    this.selectedRoutes = routes
    this.requestDraw()
  }

  setPdfImages(images: ReadonlyMap<MapHall, HTMLImageElement>) {
    this.pdfImages = images
    this.requestDraw()
  }

  setBoothData(data: MapBoothData | null) {
    if (this.boothData === data) return
    this.clearGenreMarker()
    this.boothData = data
    this.occupancy = data ? new BoothOccupancy(data) : null
    this.requestDraw()
  }

  setFavoriteHighlights(highlights: FavoriteHighlights | null, preserveRoute = false) {
    if (this.favoriteHighlights === highlights) return
    if (!preserveRoute) this.clearPlannedRoute()
    this.favoriteHighlights = highlights
    this.boothColours.clear()
    for (const groups of highlights?.byHall.values() ?? []) {
      for (const { colour, rectangles } of groups) {
        for (const rectangle of rectangles) this.boothColours.set(rectangle, colour)
      }
    }
    if (this.plannedRoute) {
      const visited = this.plannedRoute.visited.map(stop => {
        if (stop.kind === 'waypoint') return stop
        const colour = this.boothColours.get(stop.bbox)
        return colour && colour !== stop.colour ? { ...stop, colour } : stop
      })
      this.inspectedStop = visited.find(stop => stop.id === this.inspectedStop?.id) ?? null
      this.drawPlannedRoute({ ...this.plannedRoute, visited })
    }
    this.requestDraw()
  }

  constructor(
    map: BasemapRenderer,
    routeCanvas: HTMLCanvasElement,
    boothImageCanvas: HTMLCanvasElement,
    data: OsmMapData,
    onHover: (
      label: string,
      clickable: boolean,
      hit: MapBoothHit | null,
      colour?: string,
      corporateHit?: MapCorporateBoothHit | null,
    ) => void = () => {},
    onPlannedRoute: (stops: RouteListStop[]) => void = () => {},
  ) {
    this.map = map
    this.data = data
    this.onHover = onHover
    this.onPlannedRoute = onPlannedRoute
    const routeContext = routeCanvas.getContext('2d')
    if (!routeContext) throw new Error('浏览器无法创建 Canvas 2D 上下文')
    this.routeContext = routeContext
    const boothImageContext = boothImageCanvas.getContext('2d')
    if (!boothImageContext) throw new Error('浏览器无法创建摊位图片 Canvas 2D 上下文')
    this.boothImageContext = boothImageContext
    for (const item of map.features) this.levelsByFeature.set(item, featureLevels(item.feature.tags))
    const featurePaths = new Map(map.features.map(item => [item.feature.id, item]))
    this.namedRoutePaths = (data.namedRoutes ?? []).flatMap(({ id, hall, wayIds }) => {
      const color = hallRouteColor(hall)
      const tint = [1, 3, 5].map(offset => Math.round(255 * 0.7 + Number.parseInt(color.slice(offset, offset + 2), 16) * 0.3))
      const fill = `rgb(${tint.join(', ')})`
      return wayIds.flatMap(way => {
        const member = featurePaths.get(way)
        if (!member) return []
        const { feature } = member
        const [ring] = feature.paths
        // An explicitly tagged route area can also be a member of a separate multipolygon.
        const area = feature.area || (feature.polygonMember === true && tagValues(feature.tags, 'area').includes('yes')
          && feature.paths.length === 1 && ring.length >= 4 && ring[0] === ring.at(-1))
        return [{ id, member, area, color, fill }]
      })
    }).sort((a, b) => a.member.style.level - b.member.style.level)
    this.reducedMotion.addEventListener('change', this.updateRoutePulses)
  }

  resize(width: number, height: number) {
    this.routeContext.canvas.width = width
    this.routeContext.canvas.height = height
    this.boothImageContext.canvas.width = width
    this.boothImageContext.canvas.height = height
  }

  setHalls(halls: MapHall[], transforms: HallTransforms, display: HallDisplay, selected: number | null) {
    if (halls !== this.halls) this.boothImages?.setHalls(halls)
    if (halls !== this.halls || transforms !== this.transforms) {
      this.clearGenreMarker()
      this.navigation = null
      this.clearNavigation()
    }
    this.halls = halls
    this.transforms = transforms
    this.hallDisplay = display
    this.selectedHall = selected
    this.requestDraw()
  }

  fitHall(index: number) {
    const hall = this.halls.find(h => h.index === index)
    const placement = this.transforms.placements.find(p => p.hallIndex === index)
    if (!hall || !placement) throw new Error('找不到 Hall 定位数据')
    this.map.fit(hallWorldBounds(hall, placement, this.pdfImages.has(hall)))
  }

  setRegistrationReports(reports: HallRegistrationReport[]) {
    this.registrationReports = reports
    this.requestDraw()
  }

  setLevels(levels: number[]) {
    this.selectedLevels = new Set(levels)
    this.clearGenreMarker()
    this.updateRoutePulses()
    this.requestDraw()
  }

  setCorporateMap(map: CorporateWorldMap | null) {
    if (this.corporateMap === map) return
    this.corporateMap = map
    this.hoveredCorporateId = null
    this.requestDraw()
  }

  setCorporateFavorites(favorites: ReadonlyMap<string, string>) {
    if (this.corporateFavorites === favorites) return
    this.corporateFavorites = favorites
    this.requestDraw()
  }

  setCorporateBoothImages(images: ReadonlyMap<string, string>, enabled: boolean) {
    if (this.corporateBoothImages === images && this.corporateImagesEnabled === enabled) return
    this.corporateBoothImages = images
    this.corporateImagesEnabled = enabled
    this.requestDraw()
  }

  private requestCorporateImage(url: string): HTMLImageElement | null {
    const cached = this.corporateImageCache.get(url)
    if (cached instanceof HTMLImageElement) return cached
    if (cached === 'loading' || cached === 'error') return null
    if (this.corporateImageActive >= 6 || this.disposed) return null
    this.corporateImageCache.set(url, 'loading')
    this.corporateImageActive++
    const img = new Image()
    img.onload = () => {
      this.corporateImageActive--
      if (this.disposed) return
      this.corporateImageCache.set(url, img)
      this.requestDraw()
    }
    img.onerror = () => {
      this.corporateImageActive--
      if (this.disposed) return
      this.corporateImageCache.set(url, 'error')
    }
    img.src = url
    return null
  }

  setPointer(point: Point | null) {
    this.pointer = point
    if (this.hoverFrame !== null) return
    this.hoverFrame = requestAnimationFrame(() => {
      this.hoverFrame = null
      this.updateHover()
    })
  }

  pickBooth(point: Point): MapBoothHit | null {
    this.pointer = point
    return this.updateHover()
  }

  pickCorporateBooth(point: Point): MapCorporateBoothHit | null {
    if (!this.corporateMap || !this.view || !matchesLevels([4], this.selectedLevels)) return null
    const world = screenToWorld(point, this.view, this.size)
    const b = this.corporateMap.bounds
    if (world.x < b.minX || world.x > b.maxX || world.y < b.minY || world.y > b.maxY) return null
    for (const booth of this.corporateMap.booths) {
      if (pointInRing(world, booth.corners)) {
        return { id: booth.id, label: booth.label }
      }
    }
    return null
  }

  private updateHover(redraw = true): MapBoothHit | null {
    this.routeHover = null
    let label = ''
    let selected: MapBoothHit | null = null
    let hover: typeof this.hover = null
    let colour: string | undefined
    let corpHit: string | null = null
    let corpHitObj: MapCorporateBoothHit | null = null
    if (this.pointer && this.view && this.hallDisplay.visible && this.hallDisplay.boxes
      && this.pointer.x >= 0 && this.pointer.y >= 0
      && this.pointer.x <= this.size.width && this.pointer.y <= this.size.height) {
      const world = screenToWorld(this.pointer, this.view, this.size)
      if (this.corporateMap && matchesLevels([4], this.selectedLevels)) {
        const b = this.corporateMap.bounds
        if (world.x >= b.minX && world.x <= b.maxX && world.y >= b.minY && world.y <= b.maxY) {
          for (const booth of this.corporateMap.booths) {
            if (pointInRing(world, booth.corners)) {
              corpHit = booth.id
              corpHitObj = { id: booth.id, label: booth.label }
              colour = this.corporateFavorites.get(booth.id) ?? this.corporateFavorites.get(booth.label)
              label = `企業 / ${booth.label}`
              break
            }
          }
        }
      }
      const query = { minX: world.x, maxX: world.x, minY: world.y, maxY: world.y }
      const candidates = corpHit ? [] : this.transforms.placements.flatMap(placement => {
        const hall = this.halls.find(item => item.index === placement.hallIndex)
        if (!hall || !hall.page.hallOutline) return []
        const level = hallMetadata(hall).level
        if (!matchesLevels([level], this.selectedLevels)
          || !intersectsBounds(query, hallWorldBounds(hall, placement))) return []
        return [{ hall, placement, level }]
      }).sort((a, b) => a.level - b.level).reverse()
      for (const { hall, placement } of candidates) {
        const [a, b, c, d, e, f] = hallMatrix(hall, placement)
        const determinant = a * d - b * c
        const dx = world.x - e, dy = world.y - f
        let index = this.hitIndexes.get(hall)
        if (!index) {
          index = new HallVisibility(hall.page)
          this.hitIndexes.set(hall, index)
        }
        const hit = index.hitTest({
          x: (d * dx - c * dy) / determinant, y: (a * dy - b * dx) / determinant,
        })
        if (!hit) continue
        const islandCode = hit.block.islandId === null ? null : hall.islandCodes.get(hit.block.islandId)
        const appearance = boothHover(hit, islandCode ?? null, this.occupancy)
        this.routeHover = { hallIndex: hall.index, booth: hit.booth, bbox: hit.half.bbox }
        hover = appearance.bbox ? { hallIndex: hall.index, bbox: appearance.bbox } : null
        if (hover) colour = this.boothColours.get(hover.bbox)
          ?? this.boothColours.get(hit.half.bbox) ?? this.boothColours.get(hit.booth.bbox)
        label = `${hall.name ?? `Hall ${hall.index + 1}`} / ${islandCode ?? hit.block.islandId ?? '?'} / ${hit.booth.number ?? '?'}${appearance.suffix}`
        if (appearance.bbox && hall.name && islandCode && hit.booth.number && (hit.half.suffix === 'a' || hit.half.suffix === 'b')) {
          selected = { hallGroup: hall.name, island: islandCode, number: hit.booth.number, suffix: hit.half.suffix }
        }
        break
      }
    }
    if (label !== this.hoverLabel) {
      this.hoverLabel = label
    }
    this.onHover(label, selected !== null || corpHit !== null, hover ? selected : null, colour, corpHitObj)
    const corpChanged = corpHit !== this.hoveredCorporateId
    this.hoveredCorporateId = corpHit
    if (corpChanged || hover?.hallIndex !== this.hover?.hallIndex || hover?.bbox !== this.hover?.bbox) {
      this.hover = hover
      if (redraw) this.requestDraw()
    }
    return selected
  }

  initialViewport(size: Size, rotation: number): Viewport {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const placement of this.transforms.placements) {
      const hall = this.halls.find(h => h.index === placement.hallIndex)
      if (!hall) continue
      const [a, b, c, d, e, f] = hallMatrix(hall, placement)
      const poly = hall.page.hallOutline?.polygon
      const points = poly?.length
        ? poly
        : [
            { x: hall.bounds.minX, y: hall.bounds.minY },
            { x: hall.bounds.maxX, y: hall.bounds.minY },
            { x: hall.bounds.maxX, y: hall.bounds.maxY },
            { x: hall.bounds.minX, y: hall.bounds.maxY },
          ]
      for (const p of points) {
        const world = { x: a * p.x + c * p.y + e, y: b * p.x + d * p.y + f }
        const rot = rotatePoint(world, rotation)
        minX = Math.min(minX, rot.x)
        minY = Math.min(minY, rot.y)
        maxX = Math.max(maxX, rot.x)
        maxY = Math.max(maxY, rot.y)
      }
    }
    if (!Number.isFinite(minX)) return fitViewport(this.fitBounds(), size, rotation)
    const rotW = Math.max(1, maxX - minX)
    const rotH = Math.max(1, maxY - minY)
    const center = rotatePoint({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, -rotation)
    const scale = Math.min(Math.max(1, size.width * 0.7) / rotW, Math.max(1, size.height * 0.7) / rotH)
    return { center, rotation, scale }
  }

  fitBounds(): Bounds {
    const bounds = { ...this.data.bounds }
    if (this.hallDisplay.visible) {
      for (const placement of this.transforms.placements) {
        const hall = this.halls.find(h => h.index === placement.hallIndex)
        if (!hall) continue
        const b = hallWorldBounds(hall, placement, this.pdfImages.has(hall))
        bounds.minX = Math.min(bounds.minX, b.minX)
        bounds.minY = Math.min(bounds.minY, b.minY)
        bounds.maxX = Math.max(bounds.maxX, b.maxX)
        bounds.maxY = Math.max(bounds.maxY, b.maxY)
      }
    }
    return bounds
  }

  hallDragOffset(index: number, dx: number, dy: number, startOffset?: Point): Point {
    const placement = this.transforms.placements.find(p => p.hallIndex === index)
    if (!placement || !this.view) throw new Error('Hall 视口未就绪')
    const metersPerUnit = Math.cos(placement.anchor.latitude * Math.PI / 180)
    const offset = startOffset ?? placement.offset
    const delta = rotatePoint({ x: dx / this.view.scale, y: dy / this.view.scale }, -(this.view.rotation ?? 0))
    return {
      x: offset.x + delta.x * metersPerUnit,
      y: offset.y + delta.y * metersPerUnit,
    }
  }

  private requestDraw() { this.map.requestDraw() }

  prepare({ context: ctx, view, pixelRatio: dpr, overlaps }: BasemapFrame): BasemapPass {
    this.clearBoothImageCanvas()
    this.boothImages?.beginFrame()
    this.updateHover(false)
    const hallItems = this.transforms.placements.flatMap(placement => {
      const hall = this.halls.find(h => h.index === placement.hallIndex)
      if (!hall || !overlaps(hallWorldBounds(hall, placement, this.pdfImages.has(hall)))) return []
      const level = hallMetadata(hall).level
      return [{ hall, placement, level, filtered: !matchesLevels([level], this.selectedLevels) }]
    })
    hallItems.sort((a, b) => a.level - b.level)
    const occupiedCodes = new Map<number, Set<string>>()
    if (this.hallDisplay.visible) {
      for (const hall of this.halls) {
        const level = hallMetadata(hall).level
        if (!hall.page.hallOutline || !matchesLevels([level], this.selectedLevels)
          || !this.transforms.placements.some(placement => placement.hallIndex === hall.index)) continue
        let codes = occupiedCodes.get(level)
        if (!codes) {
          codes = new Set()
          occupiedCodes.set(level, codes)
        }
        for (const label of hall.labels) {
          if (label.code) codes.add(label.code)
        }
      }
    }
    const levelSelected = (item: StyledFeature) => matchesLevels(this.levelsByFeature.get(item) ?? [], this.selectedLevels)
    const selectedNamed = this.namedRoutePaths.filter(route => this.selectedRoutes.has(route.id))
    const activeNamed = selectedNamed.filter(route => levelSelected(route.member))
    const filteredNamed = selectedNamed.filter(route => !levelSelected(route.member))
    const stairArrows = activeNamed.filter(({ area, member }) => !area && member.style.lineDash.length)
    const highlightedAreas = new Set(activeNamed.filter(({ area }) => area).map(({ member }) => member.feature.id))
    const afterLevel = (level: number) => {
      for (const { hall, placement, filtered } of hallItems.filter(item => item.level === level)) {
        const inspected = this.inspectedStop?.kind === 'booth' ? this.inspectedStop : null
        this.hallLayer.draw(ctx, hall, placement, this.origin, this.hallDisplay,
          hall.index === this.selectedHall, view.rotation ?? 0, filtered, true, this.occupancy,
          (inspected ?? this.hover)?.hallIndex === hall.index ? (inspected ?? this.hover)!.bbox : null,
          this.pdfImages.get(hall), this.genreDisplay, this.annotateIslandKana, this.boothImages, dpr,
          this.favoriteHighlights?.byHall.get(hall.index))
        if (this.routesVisible && !filtered) {
          const projected = this.projectedPerimeter(hall, placement)
          if (projected) {
            ctx.save()
            ctx.strokeStyle = '#007b91'
            ctx.lineCap = 'round'
            ctx.lineWidth = 2 / view.scale
            ctx.stroke(projected.perimeter)
            ctx.setLineDash([4 / view.scale, 3 / view.scale])
            ctx.stroke(projected.links)
            ctx.restore()
          }
          this.hallLayer.drawRoutes(ctx, hall, placement, this.origin, dpr, !projected)
        }
      }
      this.drawFilteredNamedRoutesAtLevel(ctx, filteredNamed, level)
      this.drawFilteredRouteAtLevel(ctx, view.scale, level)
      if (level === 4 && this.corporateMap && matchesLevels([4], this.selectedLevels)) {
        this.drawCorporateMap(ctx, this.corporateMap, view.scale, view.rotation ?? 0)
      }
    }
    const levelsSet = new Set(hallItems.map(item => item.level))
    if (this.corporateMap) levelsSet.add(4)
    for (const route of filteredNamed) levelsSet.add(route.member.style.level)
    if (this.routeStart) {
      for (const seg of this.plannedSegments) {
        if (!matchesLevels(seg.levels, this.selectedLevels)) levelsSet.add(itemBaseLevel(seg.levels))
      }
      for (const seg of this.manualSegments) {
        if (!matchesLevels(seg.levels, this.selectedLevels)) levelsSet.add(itemBaseLevel(seg.levels))
      }
      for (const app of this.plannedApproaches) {
        if (!matchesLevels(app.levels, this.selectedLevels)) levelsSet.add(itemBaseLevel(app.levels))
      }
      for (const app of this.manualApproaches) {
        if (!matchesLevels(app.levels, this.selectedLevels)) levelsSet.add(itemBaseLevel(app.levels))
      }
      for (const marker of [this.routeStart, this.routeEnd]) {
        if (!marker) continue
        const levels = marker.edge.levels ?? []
        if (!matchesLevels(levels, this.selectedLevels)) levelsSet.add(itemBaseLevel(levels))
      }
      if (this.inspectedStop?.kind === 'waypoint' && !matchesLevels([this.inspectedStop.level], this.selectedLevels)) {
        levelsSet.add(this.inspectedStop.level)
      }
    }
    return {
      levels: [...levelsSet],
      featureStyle: item => highlightedAreas.has(item.feature.id) ? null : levelSelected(item) ? item.style
        : filteredLevelStyle({ ...item.style, hallLabel: null, lineDash: [...item.style.lineDash] }),
      showArrows: levelSelected,
      label: item => levelSelected(item) && 'hallLabel' in item.style && item.style.hallLabel
        ? hallLabel(item.feature.tags, occupiedCodes.get(item.style.level)) : null,
      afterLevel,
      afterFeatures: () => {
        this.boothImages?.endFrame()
        this.drawOverlays(ctx, view.scale, activeNamed, stairArrows)
      },
    }
  }

  private drawCorporateMap(
    ctx: CanvasRenderingContext2D,
    corporate: CorporateWorldMap,
    scale: number,
    viewRotationDeg: number,
  ) {
    const ox = this.origin.x
    const oy = this.origin.y
    ctx.save()
    ctx.lineJoin = 'round'
    ctx.lineCap = 'square'

    // 1. Booth fills (default grey matching circle booths, overlaid with user favorite color)
    for (const booth of corporate.booths) {
      const [c0, c1, c2, c3] = booth.corners
      ctx.beginPath()
      ctx.moveTo(c0.x - ox, c0.y - oy)
      ctx.lineTo(c1.x - ox, c1.y - oy)
      ctx.lineTo(c2.x - ox, c2.y - oy)
      ctx.lineTo(c3.x - ox, c3.y - oy)
      ctx.closePath()
      ctx.fillStyle = 'rgba(128, 128, 128, 0.18)'
      ctx.fill()
      const favColour = this.corporateFavorites.get(booth.id) ?? this.corporateFavorites.get(booth.label)
      if (favColour) {
        ctx.save()
        ctx.globalAlpha = 0.7
        ctx.fillStyle = favColour
        ctx.fill()
        ctx.restore()
      }
    }

    const baseDeg = corporate.worldAngleRad * 180 / Math.PI
    const flipDeg = Math.round((baseDeg + viewRotationDeg) / 180) * 180
    const textWorldAngleRad = (baseDeg - flipDeg) * Math.PI / 180

    // 1.5. Zoomed-in corporate booth header images (matching doujin 24px threshold)
    const drawnImageIds = new Set<string>()
    if (this.corporateImagesEnabled && this.corporateBoothImages.size > 0 && this.view) {
      const minImagePx = boothImageMinCssPx(Math.min(this.size.width, this.size.height))
      const visible = viewportBounds(this.view, this.size, 64)
      for (const booth of corporate.booths) {
        if (booth.minSideWorld * scale < minImagePx) continue
        if (booth.center.x < visible.minX || booth.center.x > visible.maxX
          || booth.center.y < visible.minY || booth.center.y > visible.maxY) continue
        const url = this.corporateBoothImages.get(booth.id) ?? this.corporateBoothImages.get(booth.label)
        if (!url) continue
        const img = this.requestCorporateImage(url)
        if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) continue
        const [c0, c1, c2, c3] = booth.corners
        const widthWorld = Math.hypot(c1.x - c0.x, c1.y - c0.y)
        const heightWorld = Math.hypot(c3.x - c0.x, c3.y - c0.y)
        const pad = 1 / scale
        const availW = Math.max(0, widthWorld - pad * 2)
        const availH = Math.max(0, heightWorld - pad * 2)
        if (availW <= 0 || availH <= 0) continue
        const fit = Math.min(availW / img.naturalWidth, availH / img.naturalHeight)
        const dw = img.naturalWidth * fit
        const dh = img.naturalHeight * fit
        ctx.save()
        ctx.beginPath()
        ctx.moveTo(c0.x - ox, c0.y - oy)
        ctx.lineTo(c1.x - ox, c1.y - oy)
        ctx.lineTo(c2.x - ox, c2.y - oy)
        ctx.lineTo(c3.x - ox, c3.y - oy)
        ctx.closePath()
        ctx.clip()
        ctx.translate(booth.center.x - ox, booth.center.y - oy)
        ctx.rotate(textWorldAngleRad)
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh)
        ctx.restore()
        drawnImageIds.add(booth.id)
      }
    }

    // 2. Internal dividers in one stroke call
    if (corporate.dividers.length > 0) {
      ctx.beginPath()
      for (const edge of corporate.dividers) {
        ctx.moveTo(edge.start.x - ox, edge.start.y - oy)
        ctx.lineTo(edge.end.x - ox, edge.end.y - oy)
      }
      ctx.strokeStyle = '#444444'
      ctx.lineWidth = 0.16 / this.metersPerUnit
      ctx.stroke()
    }

    // 3. Merged outer borders in one stroke call
    if (corporate.outline.length > 0) {
      ctx.beginPath()
      for (const edge of corporate.outline) {
        ctx.moveTo(edge.start.x - ox, edge.start.y - oy)
        ctx.lineTo(edge.end.x - ox, edge.end.y - oy)
      }
      ctx.strokeStyle = '#222222'
      ctx.lineWidth = 0.34 / this.metersPerUnit
      ctx.stroke()
    }

    // 4. Hovered booth highlight (booth border only, not parent block outline)
    const hovered = this.hoveredCorporateId
      ? corporate.booths.find(b => b.id === this.hoveredCorporateId) ?? null
      : null
    if (hovered) {
      const [c0, c1, c2, c3] = hovered.corners
      ctx.beginPath()
      ctx.moveTo(c0.x - ox, c0.y - oy)
      ctx.lineTo(c1.x - ox, c1.y - oy)
      ctx.lineTo(c2.x - ox, c2.y - oy)
      ctx.lineTo(c3.x - ox, c3.y - oy)
      ctx.closePath()
      ctx.fillStyle = 'rgba(255, 213, 79, 0.5)'
      ctx.fill()
      ctx.strokeStyle = '#2563eb'
      ctx.lineWidth = 2.4 / scale
      ctx.stroke()
    }

    // 5. Booth number labels locked to hall axis, flipping 180° when upside-down
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const booth of corporate.booths) {
      if (drawnImageIds.has(booth.id)) continue
      const isHovered = booth.id === hovered?.id
      const sidePx = booth.minSideWorld * scale
      if (!isHovered && sidePx < 14) continue
      const fontPx = Math.max(9, Math.min(18, Math.round(sidePx * 0.42)))
      ctx.save()
      ctx.translate(booth.center.x - ox, booth.center.y - oy)
      ctx.rotate(textWorldAngleRad)
      ctx.scale(1 / scale, 1 / scale)
      ctx.font = `700 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, sans-serif`
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)'
      ctx.lineWidth = 2.5
      ctx.strokeText(booth.label, 0, 0)
      ctx.fillStyle = isHovered ? '#1e3a8a' : '#0f172a'
      ctx.fillText(booth.label, 0, 0)
      ctx.restore()
    }

    ctx.restore()
  }

  private drawFilteredNamedRoutesAtLevel(
    ctx: CanvasRenderingContext2D,
    filteredNamed: ComiketMapLayer['namedRoutePaths'],
    level: number,
  ) {
    const items = filteredNamed.filter(({ member }) => member.style.level === level)
    if (!items.length) return
    ctx.save()
    ctx.lineJoin = ctx.lineCap = 'round'
    const stairWidth = 2.6
    const strokeRoute = ({ path, style }: StyledFeature, casing = 0) => {
      ctx.lineWidth = ((style.lineDash.length ? stairWidth : 1.8) + casing) / this.metersPerUnit
      ctx.setLineDash(casing ? [] : style.lineDash.map(length => length / this.metersPerUnit))
      ctx.lineCap = style.lineDash.length ? 'butt' : 'round'
      ctx.stroke(path)
    }
    for (const { member, area } of items) {
      if (!area) continue
      ctx.fillStyle = 'rgba(203, 213, 225, 0.35)'
      ctx.fill(member.path, 'evenodd')
    }
    const lines = items.filter(({ area }) => !area)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)'
    for (const { member } of lines) strokeRoute(member, 1.2)
    ctx.save()
    ctx.setLineDash([])
    ctx.lineCap = 'butt'
    ctx.lineWidth = stairWidth / this.metersPerUnit
    ctx.globalAlpha = 0.5
    ctx.strokeStyle = '#9ca3af'
    for (const { member } of lines) {
      if (!member.style.lineDash.length) continue
      ctx.stroke(member.path)
    }
    ctx.restore()
    ctx.setLineDash([])
    ctx.lineCap = 'round'
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)'
    ctx.lineWidth = 1.2 / this.metersPerUnit
    for (const { member } of lines) ctx.stroke(member.arrows)
    ctx.strokeStyle = ctx.fillStyle = '#9ca3af'
    for (const { member } of lines) {
      strokeRoute(member)
      ctx.fill(member.arrows)
    }
    ctx.restore()
  }

  private drawFilteredRouteAtLevel(ctx: CanvasRenderingContext2D, scale: number, level: number) {
    if (!this.routeStart) return
    const matchFiltered = (levels: readonly number[]) =>
      !matchesLevels(levels, this.selectedLevels) && itemBaseLevel(levels) === level
    const planned = this.plannedSegments.filter(seg => matchFiltered(seg.levels))
    const manual = this.manualSegments.filter(seg => matchFiltered(seg.levels))
    const plannedApproaches = this.plannedApproaches.filter(app => matchFiltered(app.levels))
    const manualApproaches = this.manualApproaches.filter(app => matchFiltered(app.levels))
    const showStart = matchFiltered(this.routeStart.edge.levels ?? [])
    const showEnd = this.plannedRoute?.visited.at(-1)?.kind !== 'waypoint'
      && Boolean(this.routeEnd && matchFiltered(this.routeEnd.edge.levels ?? []))
    const stop = this.inspectedStop
    const showWaypoint = stop?.kind === 'waypoint' && matchFiltered([stop.level])

    if (!planned.length && !manual.length && !plannedApproaches.length && !manualApproaches.length
      && !showStart && !showEnd && !showWaypoint) return

    ctx.save()
    ctx.setLineDash([])
    ctx.lineJoin = ctx.lineCap = 'round'
    if (this.plannedSegments.length) {
      if (planned.length) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)'
        ctx.lineWidth = 5 / scale
        for (const { line } of planned) ctx.stroke(line)
        ctx.strokeStyle = '#9ca3af'
        ctx.lineWidth = 3 / scale
        for (const { line } of planned) ctx.stroke(line)
      }
    } else if (manual.length) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)'
      ctx.lineWidth = 8 / scale
      for (const { line } of manual) ctx.stroke(line)
      ctx.strokeStyle = '#9ca3af'
      ctx.lineWidth = 5 / scale
      for (const { line } of manual) ctx.stroke(line)
    }
    if (plannedApproaches.length || manualApproaches.length) {
      ctx.setLineDash([5 / scale, 4 / scale])
      ctx.lineWidth = 3 / scale
      ctx.strokeStyle = '#9ca3af'
      for (const { path } of (this.plannedSegments.length ? plannedApproaches : manualApproaches)) {
        ctx.stroke(path)
      }
      ctx.setLineDash([])
    }
    for (const marker of [showStart ? this.routeStart : null, showEnd ? this.routeEnd : null]) {
      if (!marker) continue
      ctx.beginPath()
      const point = marker.origin ?? marker.point
      ctx.arc(point.x - this.origin.x, point.y - this.origin.y, 6 / scale, 0, 2 * Math.PI)
      ctx.fillStyle = '#9ca3af'
      ctx.fill()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)'
      ctx.lineWidth = 2 / scale
      ctx.stroke()
    }
    if (showWaypoint && stop) {
      ctx.beginPath()
      ctx.arc(stop.point.x - this.origin.x, stop.point.y - this.origin.y, 5 / scale, 0, 2 * Math.PI)
      ctx.fillStyle = '#9ca3af'
      ctx.fill()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)'
      ctx.lineWidth = 2 / scale
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawOverlays(ctx: CanvasRenderingContext2D, scale: number,
    highlighted: ComiketMapLayer['namedRoutePaths'], stairArrows: ComiketMapLayer['namedRoutePaths']) {
    const report = this.hallDisplay.visible ? this.registrationReports.find(report => report.hallIndex === this.selectedHall) : undefined
    if (report) {
      ctx.save()
      ctx.lineWidth = 1.5 / scale
      ctx.strokeStyle = '#7b1fa2'
      ctx.setLineDash([6 / scale, 4 / scale])
      ctx.stroke(localPath([report.envelope], this.origin, true))
      if (report.alignment) {
        ctx.setLineDash([])
        ctx.strokeStyle = '#00a6bd'
        ctx.lineWidth = 3 / scale
        ctx.stroke(localPath([[report.alignment.target.start, report.alignment.target.end]], this.origin, false))
        ctx.strokeStyle = '#ef6c00'
        ctx.lineWidth = 2 / scale
        ctx.stroke(localPath([[report.alignment.source.start, report.alignment.source.end]], this.origin, false))
      }
      ctx.restore()
    }
    if (highlighted.length) {
      ctx.save()
      ctx.lineJoin = ctx.lineCap = 'round'
      const stairWidth = 2.6
      const strokeRoute = ({ path, style }: StyledFeature, casing = 0) => {
        ctx.lineWidth = ((style.lineDash.length ? stairWidth : 1.8) + casing) / this.metersPerUnit
        ctx.setLineDash(casing ? [] : style.lineDash.map(length => length / this.metersPerUnit))
        ctx.lineCap = style.lineDash.length ? 'butt' : 'round'
        ctx.stroke(path)
      }
      for (const level of new Set(highlighted.map(({ member }) => member.style.level))) {
        const items = highlighted.filter(({ member }) => member.style.level === level)
        for (const { member, area, fill } of items) {
          if (!area) continue
          ctx.fillStyle = fill
          ctx.fill(member.path, 'evenodd')
        }
        const lines = items.filter(({ area }) => !area)
        ctx.strokeStyle = '#fff'
        for (const { member } of lines) strokeRoute(member, 1.2)
        ctx.save()
        ctx.setLineDash([])
        ctx.lineCap = 'butt'
        ctx.lineWidth = stairWidth / this.metersPerUnit
        ctx.globalAlpha = 0.5
        for (const { member, color } of lines) {
          if (!member.style.lineDash.length) continue
          ctx.strokeStyle = color
          ctx.stroke(member.path)
        }
        ctx.restore()
        ctx.setLineDash([])
        ctx.lineCap = 'round'
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 1.2 / this.metersPerUnit
        for (const { member } of lines) {
          if (!member.style.lineDash.length) ctx.stroke(member.arrows)
        }
        for (const { member, color } of lines) {
          ctx.strokeStyle = ctx.fillStyle = color
          strokeRoute(member)
          if (!member.style.lineDash.length) ctx.fill(member.arrows)
        }
      }
      ctx.restore()
    }
    if (this.routeStart) {
      const visiblePlanned = this.plannedSegments.filter(seg => matchesLevels(seg.levels, this.selectedLevels))
      const visibleManual = this.manualSegments.filter(seg => matchesLevels(seg.levels, this.selectedLevels))
      const visiblePlannedApproaches = this.plannedApproaches.filter(app => matchesLevels(app.levels, this.selectedLevels))
      const visibleManualApproaches = this.manualApproaches.filter(app => matchesLevels(app.levels, this.selectedLevels))
      const markerVisible = (marker: RoutePoint | null) =>
        Boolean(marker && matchesLevels(marker.edge.levels ?? [], this.selectedLevels))
      ctx.save()
      ctx.setLineDash([])
      ctx.lineJoin = ctx.lineCap = 'round'
      if (this.plannedSegments.length) {
        if (visiblePlanned.length) {
          ctx.strokeStyle = '#fff'
          ctx.lineWidth = 5 / scale
          for (const { line } of visiblePlanned) ctx.stroke(line)
          ctx.lineWidth = 3 / scale
          for (const { line, start, end, from, to } of visiblePlanned) {
            if (from === to) {
              ctx.strokeStyle = plannerProgressColor(from)
            } else {
              const { x, y } = this.origin
              ctx.strokeStyle = plannerGradient(ctx, { x: start.x - x, y: start.y - y },
                { x: end.x - x, y: end.y - y }, from, to)
            }
            ctx.stroke(line)
          }
        }
      } else if (visibleManual.length) {
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 8 / scale
        for (const { line } of visibleManual) ctx.stroke(line)
        ctx.strokeStyle = '#df4913'
        ctx.lineWidth = 5 / scale
        for (const { line } of visibleManual) ctx.stroke(line)
      }
      if (visibleManualApproaches.length || visiblePlannedApproaches.length) {
        ctx.setLineDash([5 / scale, 4 / scale])
        ctx.lineWidth = 3 / scale
        if (!this.plannedSegments.length) {
          ctx.strokeStyle = '#df4913'
          for (const { path } of visibleManualApproaches) ctx.stroke(path)
        }
        for (const { path, color } of visiblePlannedApproaches) {
          ctx.strokeStyle = color
          ctx.stroke(path)
        }
        ctx.setLineDash([])
      }
      for (const [marker, color] of [
        [markerVisible(this.routeStart) ? this.routeStart : null,
          this.plannedSegments.length ? plannerProgressColor(0) : '#067348'],
        [this.plannedRoute?.visited.at(-1)?.kind === 'waypoint' || !markerVisible(this.routeEnd) ? null : this.routeEnd,
          this.plannedApproaches.at(-1)?.color ?? '#df4913'],
      ] as const) {
        if (!marker) continue
        ctx.beginPath()
        const point = marker.origin ?? marker.point
        ctx.arc(point.x - this.origin.x, point.y - this.origin.y, 6 / scale, 0, 2 * Math.PI)
        ctx.fillStyle = color
        ctx.fill()
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 2 / scale
        ctx.stroke()
      }
      const stop = this.inspectedStop
      if (stop?.kind === 'waypoint' && matchesLevels([stop.level], this.selectedLevels)) {
        ctx.beginPath()
        ctx.arc(stop.point.x - this.origin.x, stop.point.y - this.origin.y, 5 / scale, 0, 2 * Math.PI)
        ctx.fillStyle = '#1565c0'
        ctx.fill()
        ctx.strokeStyle = '#fff'
        ctx.lineWidth = 2 / scale
        ctx.stroke()
      }
      ctx.restore()
    }
    if (stairArrows.length) {
      ctx.save()
      ctx.setLineDash([])
      ctx.lineJoin = 'round'
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 1.2 / this.metersPerUnit
      for (const { member, color } of stairArrows) {
        ctx.stroke(member.arrows)
        ctx.fillStyle = color
        ctx.fill(member.arrows)
      }
      ctx.restore()
    }
  }

  setRoutePulsesEnabled(enabled: boolean) {
    if (this.routePulsesEnabled === enabled) return
    this.routePulsesEnabled = enabled
    this.updateRoutePulses()
  }

  private clearBoothImageCanvas() {
    const ctx = this.boothImageContext
    ctx.resetTransform()
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  }

  private get showRoutePulses() {
    return this.routePulsesEnabled && !this.reducedMotion.matches && this.plannedSegments.length > 0
  }

  private stopRoutePulses() {
    if (this.routeFrame !== null) cancelAnimationFrame(this.routeFrame)
    this.routeFrame = null
    const ctx = this.routeContext
    ctx.resetTransform()
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  }

  private updateRoutePulses = () => {
    if (!this.genreMarker && !this.showRoutePulses) {
      this.stopRoutePulses()
    } else if (this.routeFrame === null) {
      this.routeFrame = requestAnimationFrame(this.drawRoutePulses)
    }
  }

  private drawRoutePulses = (time: number) => {
    this.routeFrame = null
    const { routeContext: ctx, view, size, pixelRatio } = this
    if (!view) return
    const { metersPerUnit } = this
    const showRoutePulses = this.showRoutePulses
    drawRoutePulses(ctx, view, size, pixelRatio, metersPerUnit, time,
      showRoutePulses
        ? this.plannedSegments.map(seg => ({ ...seg, filtered: !matchesLevels(seg.levels, this.selectedLevels) }))
        : [],
      showRoutePulses
        ? this.plannedBoothFlashes.map(flash => ({ ...flash, filtered: !matchesLevels(flash.levels, this.selectedLevels) }))
        : [])
    if (this.genreMarker && !drawGenreMarker(ctx, view, size, this.genreMarker, time, this.reducedMotion.matches)) {
      this.genreMarker = null
    }
    this.updateRoutePulses()
  }

  dispose() {
    this.disposed = true
    this.corporateImageCache.clear()
    this.boothImages?.dispose()
    this.clearBoothImageCanvas()
    this.genreMarker = null
    this.reducedMotion.removeEventListener('change', this.updateRoutePulses)
    this.stopRoutePulses()
    if (this.hoverFrame !== null) cancelAnimationFrame(this.hoverFrame)
    this.hoverFrame = null
  }
}
