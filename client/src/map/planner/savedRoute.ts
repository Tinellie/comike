import type { PlannerSide } from './navigation'
import type { RouteListStop } from '../ComiketMapLayer'

export interface SavedBooth {
  hallGroup: string
  island: string
  number: string
  suffix: 'a' | 'b' | 'ab'
}

export interface SavedWaypoint {
  type: 'waypoint'
  id: string
  x: number
  y: number
  anchorX: number
  anchorY: number
  level: number
  insideHall: boolean
}

export type SavedStop = SavedBooth | SavedWaypoint

export interface SavedRoute {
  side: PlannerSide
  stops: SavedStop[]
}

export function savedStopKey(stop: SavedBooth): string {
  return JSON.stringify([stop.hallGroup, stop.island.normalize('NFKC'), stop.number.padStart(2, '0'), stop.suffix])
}

export function routeFromStops(side: PlannerSide, stops: readonly RouteListStop[]): SavedRoute {
  return { side, stops: stops.map(stop => stop.kind === 'waypoint'
    ? { type: 'waypoint', id: stop.id, x: stop.point.x, y: stop.point.y,
      anchorX: stop.anchor.x, anchorY: stop.anchor.y, level: stop.level, insideHall: stop.insideHall }
    : { ...stop.hit, suffix: stop.suffix }) }
}

function isSavedRoute(value: unknown): value is SavedRoute {
  if (!value || typeof value !== 'object' || !('side' in value) || !('stops' in value)
    || (value.side !== '東' && value.side !== '西南') || !Array.isArray(value.stops) || !value.stops.length) return false
  return value.stops.every((stop: unknown) => stop !== null && typeof stop === 'object' && (
    ('type' in stop && stop.type === 'waypoint'
      && 'id' in stop && typeof stop.id === 'string'
      && 'x' in stop && typeof stop.x === 'number' && Number.isFinite(stop.x)
      && 'y' in stop && typeof stop.y === 'number' && Number.isFinite(stop.y)
      && 'anchorX' in stop && typeof stop.anchorX === 'number' && Number.isFinite(stop.anchorX)
      && 'anchorY' in stop && typeof stop.anchorY === 'number' && Number.isFinite(stop.anchorY)
      && 'level' in stop && typeof stop.level === 'number' && Number.isFinite(stop.level)
      && 'insideHall' in stop && typeof stop.insideHall === 'boolean')
    || ('hallGroup' in stop && typeof stop.hallGroup === 'string'
    && 'island' in stop && typeof stop.island === 'string'
    && 'number' in stop && typeof stop.number === 'string'
    && 'suffix' in stop && (stop.suffix === 'a' || stop.suffix === 'b' || stop.suffix === 'ab'))))
}

function routeUrl(eventId: string, weekday: string) {
  return `/api/planner-route?${new URLSearchParams({ eventId, weekday })}`
}

export async function readSavedRoute(userId: string, eventId: string, weekday: string, signal: AbortSignal): Promise<SavedRoute | null> {
  const response = await fetch(routeUrl(eventId, weekday), { signal, cache: 'no-store', headers: { 'X-Route-Owner': userId } })
  if (!response.ok) throw new Error(`路线读取失败（HTTP ${response.status}）`)
  const body: unknown = await response.json()
  if (!body || typeof body !== 'object' || !('route' in body) || (body.route !== null && !isSavedRoute(body.route))) {
    throw new Error('保存的路线数据无效')
  }
  return body.route
}

export async function saveRoute(userId: string, eventId: string, weekday: string, route: SavedRoute): Promise<void> {
  const response = await fetch(routeUrl(eventId, weekday), {
    method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Route-Owner': userId }, body: JSON.stringify(route),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`路线保存失败（HTTP ${response.status}）`)
}
