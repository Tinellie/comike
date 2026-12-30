import { Router } from 'express'
import type { ErrorRequestHandler, Request } from 'express'
import type { AuthUser } from '../auth/repository.js'
import type { SavedRoute } from '../db/schema.js'
import type { MapRouteStore } from './repository.js'

function validRoute(value: unknown): value is SavedRoute {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== 2 || !('side' in value) || !('stops' in value)
    || (value.side !== '東' && value.side !== '西南') || !Array.isArray(value.stops) || !value.stops.length) return false
  const keys = new Set<string>()
  return value.stops.every((stop: unknown) => {
    if (!stop || typeof stop !== 'object' || Array.isArray(stop)) return false
    if ('type' in stop && stop.type === 'waypoint') {
      if (Object.keys(stop).length !== 8 || !('id' in stop) || typeof stop.id !== 'string'
        || !/^[0-9a-f]{32}$/.test(stop.id)
        || !('x' in stop) || typeof stop.x !== 'number' || !Number.isFinite(stop.x) || Math.abs(stop.x) > 20037509
        || !('y' in stop) || typeof stop.y !== 'number' || !Number.isFinite(stop.y) || Math.abs(stop.y) > 20037509
        || !('anchorX' in stop) || typeof stop.anchorX !== 'number' || !Number.isFinite(stop.anchorX) || Math.abs(stop.anchorX) > 20037509
        || !('anchorY' in stop) || typeof stop.anchorY !== 'number' || !Number.isFinite(stop.anchorY) || Math.abs(stop.anchorY) > 20037509
        || !('level' in stop) || typeof stop.level !== 'number' || !Number.isFinite(stop.level) || Math.abs(stop.level) > 1000
        || !('insideHall' in stop) || typeof stop.insideHall !== 'boolean') return false
      const key = `waypoint:${stop.id}`
      if (keys.has(key)) return false
      keys.add(key)
      return true
    }
    if (Object.keys(stop).length !== 4
      || !('hallGroup' in stop) || typeof stop.hallGroup !== 'string' || !/^[東西南北]\d+$/.test(stop.hallGroup)
      || stop.hallGroup.length > 16 || !('island' in stop) || typeof stop.island !== 'string'
      || !stop.island || stop.island.length > 32 || !('number' in stop) || typeof stop.number !== 'string'
      || !/^\d{1,2}$/.test(stop.number) || !('suffix' in stop)
      || (stop.suffix !== 'a' && stop.suffix !== 'b' && stop.suffix !== 'ab')) return false
    const key = JSON.stringify([stop.hallGroup, stop.island.normalize('NFKC'), stop.number.padStart(2, '0'), stop.suffix])
    if (keys.has(key)) return false
    keys.add(key)
    return true
  })
}

export function mapRouteRouter(
  store: MapRouteStore,
  userFor: (req: Request) => AuthUser,
  onRouteSaved?: (userId: string, eventId: string, weekday: string) => Promise<void>,
) {
  const router = Router()
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store').vary('Cookie')
    if (req.get('X-Route-Owner') !== userFor(req).id) {
      console.warn('Rejected map route request with a different session owner')
      res.status(409).json({ message: '用户已切换，请重新加载路线' })
      return
    }
    const params = new URL(req.originalUrl, 'http://localhost').searchParams
    if ([...params.keys()].some(key => !['eventId', 'weekday'].includes(key) || params.getAll(key).length !== 1)
      || !/^\d{1,32}$/.test(params.get('eventId') ?? '') || !/^[月火水木金土日]$/.test(params.get('weekday') ?? '')) {
      console.warn('Rejected invalid map route query')
      res.status(400).json({ message: '路线参数无效' })
      return
    }
    next()
  })
  router.get('/', async (req, res) => {
    const params = new URL(req.originalUrl, 'http://localhost').searchParams
    res.json({ route: await store.get(userFor(req).id, params.get('eventId')!, params.get('weekday')!) })
  })
  router.put('/', async (req, res) => {
    const body: unknown = req.body
    if (!validRoute(body)) {
      console.warn('Rejected invalid map route')
      res.status(400).json({ message: '路线数据无效' })
      return
    }
    const params = new URL(req.originalUrl, 'http://localhost').searchParams
    const userId = userFor(req).id
    const eventId = params.get('eventId')!
    const weekday = params.get('weekday')!
    await store.save(userId, eventId, weekday, body)
    if (onRouteSaved) {
      await onRouteSaved(userId, eventId, weekday)
    }
    res.status(204).end()
  })
  const errors: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent || res.destroyed) { next(error); return }
    console.error('Map route request failed:', error)
    res.status(503).json({ message: '路线读取或保存失败，请检查数据库迁移和服务端日志后重试' })
  }
  router.use(errors)
  return router
}
