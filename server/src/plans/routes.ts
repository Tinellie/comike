import { Router } from 'express'
import type { ErrorRequestHandler, Request, RequestHandler } from 'express'
import type { AuthUser } from '../auth/repository.js'
import { PlanError } from './repository.js'
import type { PlanItemPatch, PlanStore } from './repository.js'
import type { PlanSharePermission } from '../db/schema.js'

const VALID_EVENT_ID = /^\d{1,32}$/
const VALID_WEEKDAY = /^[月火水木金土日]$/
const VALID_SHARE_TOKEN = /^[0-9a-f]{16,32}$/
const VALID_USERNAME = /^[a-zA-Z0-9_.-]{1,32}$/
const VALID_ID = /^[a-zA-Z0-9_-]{1,36}$/
const VALID_PERMISSIONS = new Set<PlanSharePermission>(['read', 'progress', 'edit'])

function parseSharePermission(value: unknown): PlanSharePermission | null {
  if (typeof value !== 'string') return null
  return VALID_PERMISSIONS.has(value as PlanSharePermission) ? (value as PlanSharePermission) : null
}

function parseShareName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 80) return null
  return trimmed
}

function parsePlanItemPatch(body: unknown): PlanItemPatch | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const rec = body as Record<string, unknown>
  const allowed = new Set(['enabled', 'purchased', 'budget', 'buy_new', 'buy_old', 'buy_old_count', 'buy_set', 'buy_other', 'buy_other_text'])
  const keys = Object.keys(rec)
  if (!keys.length || keys.some(k => !allowed.has(k))) return null

  const patch: PlanItemPatch = {}
  if ('enabled' in rec) {
    if (typeof rec.enabled !== 'boolean') return null
    patch.enabled = rec.enabled
  }
  if ('purchased' in rec) {
    if (typeof rec.purchased !== 'boolean') return null
    patch.purchased = rec.purchased
  }
  if ('budget' in rec) {
    if (rec.budget !== null && (typeof rec.budget !== 'number' || !Number.isInteger(rec.budget) || rec.budget < 0 || rec.budget > 10_000_000)) return null
    patch.budget = rec.budget
  }
  if ('buy_new' in rec) {
    if (typeof rec.buy_new !== 'boolean') return null
    patch.buy_new = rec.buy_new
  }
  if ('buy_old' in rec) {
    if (typeof rec.buy_old !== 'boolean') return null
    patch.buy_old = rec.buy_old
  }
  if ('buy_old_count' in rec) {
    if (typeof rec.buy_old_count !== 'number' || !Number.isInteger(rec.buy_old_count) || rec.buy_old_count < 1 || rec.buy_old_count > 999) return null
    patch.buy_old_count = rec.buy_old_count
  }
  if ('buy_set' in rec) {
    if (typeof rec.buy_set !== 'boolean') return null
    patch.buy_set = rec.buy_set
  }
  if ('buy_other' in rec) {
    if (typeof rec.buy_other !== 'boolean') return null
    patch.buy_other = rec.buy_other
  }
  if ('buy_other_text' in rec) {
    if (typeof rec.buy_other_text !== 'string' || rec.buy_other_text.length > 255) return null
    patch.buy_other_text = rec.buy_other_text
  }
  return patch
}

export function planRouter(
  store: PlanStore,
  auth: {
    requireUser: RequestHandler
    currentUser: (req: Request) => Promise<AuthUser | null>
    userFor: (req: Request) => AuthUser
  },
  originCheck: RequestHandler,
) {
  const router = Router()
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store').vary('Cookie')
    next()
  })

  // Shared plan access via share token (accessible by anyone with link).
  router.get('/share/:token', async (req, res, next) => {
    try {
      const token = String(req.params.token ?? '')
      if (!VALID_SHARE_TOKEN.test(token)) {
        res.status(400).json({ message: '分享链接无效' }); return
      }
      const viewer = await auth.currentUser(req)
      const plan = await store.getByShareToken(token, viewer?.id)
      if (!plan) {
        res.status(404).json({ message: '未找到该分享 Plan' }); return
      }
      res.json({ plan })
    } catch (error) { next(error) }
  })

  router.patch('/share/:token/items/:boothId', originCheck, async (req, res, next) => {
    try {
      const token = String(req.params.token ?? '')
      const boothId = String(req.params.boothId ?? '')
      if (!VALID_SHARE_TOKEN.test(token) || !VALID_ID.test(boothId)) {
        res.status(400).json({ message: '参数无效' }); return
      }
      const patch = parsePlanItemPatch(req.body)
      if (!patch) {
        res.status(400).json({ message: 'Plan 条目更新参数无效' }); return
      }
      const viewer = await auth.currentUser(req)
      const updated = await store.updateSharedItem(token, boothId, patch, viewer?.id)
      if (!updated) {
        res.status(404).json({ message: '未找到对应的 Plan 摊位' }); return
      }
      res.status(204).end()
    } catch (error) { next(error) }
  })

  router.post('/share/:token/progress', originCheck, async (req, res, next) => {
    try {
      const token = String(req.params.token ?? '')
      if (!VALID_SHARE_TOKEN.test(token)) {
        res.status(400).json({ message: '分享链接无效' }); return
      }
      const body = req.body as { boothIds?: unknown; purchased?: unknown } | null
      if (!body || typeof body.purchased !== 'boolean'
        || !Array.isArray(body.boothIds) || !body.boothIds.every(id => typeof id === 'string' && VALID_ID.test(id))) {
        res.status(400).json({ message: '进度更新参数无效' }); return
      }
      const viewer = await auth.currentUser(req)
      await store.bulkSetSharedPurchased(token, body.boothIds, body.purchased, viewer?.id)
      res.status(204).end()
    } catch (error) { next(error) }
  })

  // Hub endpoints (placed before /:planId dynamic routes).
  router.get('/hub', auth.requireUser, async (req, res, next) => {
    try {
      const user = auth.userFor(req)
      const hub = await store.getHub(user.id)
      res.json(hub)
    } catch (error) { next(error) }
  })

  router.delete('/hub/received/:shareToken', auth.requireUser, originCheck, async (req, res, next) => {
    try {
      const shareToken = String(req.params.shareToken ?? '')
      if (!VALID_SHARE_TOKEN.test(shareToken)) {
        res.status(400).json({ message: '分享链接无效' }); return
      }
      const user = auth.userFor(req)
      await store.removeReceivedShare(user.id, shareToken)
      res.status(204).end()
    } catch (error) { next(error) }
  })

  router.patch('/shares/:shareId', auth.requireUser, originCheck, async (req, res, next) => {
    try {
      const shareId = String(req.params.shareId ?? '')
      if (!VALID_ID.test(shareId)) {
        res.status(400).json({ message: '分享 ID 无效' }); return
      }
      const body = req.body as Record<string, unknown> | null
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ message: '参数无效' }); return
      }
      const patch: { name?: string; permission?: PlanSharePermission; active?: boolean } = {}
      if ('name' in body) {
        const name = parseShareName(body.name)
        if (!name) { res.status(400).json({ message: '分享名称需为 1–80 个字符' }); return }
        patch.name = name
      }
      if ('permission' in body) {
        const permission = parseSharePermission(body.permission)
        if (!permission) { res.status(400).json({ message: '分享权限无效' }); return }
        patch.permission = permission
      }
      if ('active' in body) {
        if (typeof body.active !== 'boolean') { res.status(400).json({ message: '状态参数无效' }); return }
        patch.active = body.active
      }
      if (!Object.keys(patch).length) {
        res.status(400).json({ message: '没有需要更新的字段' }); return
      }
      const user = auth.userFor(req)
      const share = await store.updateShare(user.id, shareId, patch)
      if (!share) {
        res.status(404).json({ message: '未找到对应的分享记录' }); return
      }
      res.json({ share })
    } catch (error) { next(error) }
  })

  router.delete('/shares/:shareId', auth.requireUser, originCheck, async (req, res, next) => {
    try {
      const shareId = String(req.params.shareId ?? '')
      if (!VALID_ID.test(shareId)) {
        res.status(400).json({ message: '分享 ID 无效' }); return
      }
      const user = auth.userFor(req)
      const deleted = await store.deleteShare(user.id, shareId)
      if (!deleted) {
        res.status(404).json({ message: '未找到对应的分享记录' }); return
      }
      res.status(204).end()
    } catch (error) { next(error) }
  })

  // Reserved interface for accessing another user's plan by username (+ optional eventId).
  router.get('/users/:username', async (req, res, next) => {
    try {
      const username = String(req.params.username ?? '')
      const eventId = typeof req.query.eventId === 'string' ? req.query.eventId : ''
      if (!VALID_USERNAME.test(username) || (eventId && !VALID_EVENT_ID.test(eventId))) {
        res.status(400).json({ message: 'Plan 查询参数无效' }); return
      }
      const viewer = await auth.currentUser(req)
      const plan = await store.getByUsernameAndEvent(username, eventId, viewer?.id)
      if (!plan) {
        res.status(404).json({ message: '未找到该用户的 Plan' }); return
      }
      res.json({ plan })
    } catch (error) { next(error) }
  })

  router.get('/current', auth.requireUser, async (req, res, next) => {
    try {
      const eventId = typeof req.query.eventId === 'string' ? req.query.eventId : ''
      if (eventId && !VALID_EVENT_ID.test(eventId)) {
        res.status(400).json({ message: 'Plan 查询参数无效' }); return
      }
      const user = auth.userFor(req)
      const plan = await store.getOrGenerateByUserAndEvent(user.id, eventId)
      res.json({ plan })
    } catch (error) { next(error) }
  })

  router.get('/hidden-stops', auth.requireUser, async (req, res, next) => {
    try {
      const eventId = typeof req.query.eventId === 'string' ? req.query.eventId : ''
      const weekday = typeof req.query.weekday === 'string' ? req.query.weekday : ''
      if (!VALID_EVENT_ID.test(eventId) || !VALID_WEEKDAY.test(weekday)) {
        res.status(400).json({ message: '参数无效' }); return
      }
      const user = auth.userFor(req)
      const hiddenStopKeys = await store.listHiddenStopKeys(user.id, eventId, weekday)
      res.json({ hiddenStopKeys })
    } catch (error) { next(error) }
  })

  router.post('/generate', auth.requireUser, originCheck, async (req, res, next) => {
    try {
      const body = req.body as Record<string, unknown> | null
      const eventId = typeof body?.eventId === 'string' ? body.eventId : ''
      if (!VALID_EVENT_ID.test(eventId)) {
        res.status(400).json({ message: '生成参数无效' }); return
      }
      const user = auth.userFor(req)
      const plan = await store.generateFromRoute(user.id, eventId)
      res.json({ plan })
    } catch (error) { next(error) }
  })

  router.post('/:planId/shares', auth.requireUser, originCheck, async (req, res, next) => {
    try {
      const planId = String(req.params.planId ?? '')
      if (!VALID_ID.test(planId)) {
        res.status(400).json({ message: 'Plan ID 无效' }); return
      }
      const body = req.body as Record<string, unknown> | null
      const name = parseShareName(body?.name)
      const permission = parseSharePermission(body?.permission)
      if (!name || !permission) {
        res.status(400).json({ message: '分享名称或权限无效' }); return
      }
      const user = auth.userFor(req)
      const share = await store.createShare(user.id, planId, name, permission)
      res.status(201).json({ share })
    } catch (error) { next(error) }
  })

  router.patch('/:planId/items/:boothId', auth.requireUser, originCheck, async (req, res, next) => {
    try {
      const planId = String(req.params.planId ?? '')
      const boothId = String(req.params.boothId ?? '')
      if (!VALID_ID.test(planId) || !VALID_ID.test(boothId)) {
        res.status(400).json({ message: '参数无效' }); return
      }
      const patch = parsePlanItemPatch(req.body)
      if (!patch) {
        res.status(400).json({ message: 'Plan 条目更新参数无效' }); return
      }
      const user = auth.userFor(req)
      const updated = await store.updateItem(user.id, planId, boothId, patch)
      if (!updated) {
        res.status(404).json({ message: '未找到对应的 Plan 摊位' }); return
      }
      res.status(204).end()
    } catch (error) { next(error) }
  })

  router.post('/:planId/progress', auth.requireUser, originCheck, async (req, res, next) => {
    try {
      const planId = String(req.params.planId ?? '')
      if (!VALID_ID.test(planId)) {
        res.status(400).json({ message: 'Plan ID 无效' }); return
      }
      const body = req.body as { boothIds?: unknown; purchased?: unknown } | null
      if (!body || typeof body.purchased !== 'boolean'
        || !Array.isArray(body.boothIds) || !body.boothIds.every(id => typeof id === 'string' && VALID_ID.test(id))) {
        res.status(400).json({ message: '进度更新参数无效' }); return
      }
      const user = auth.userFor(req)
      const updated = await store.bulkSetPurchased(user.id, planId, body.boothIds, body.purchased)
      if (!updated) {
        res.status(404).json({ message: '未找到对应的 Plan' }); return
      }
      res.status(204).end()
    } catch (error) { next(error) }
  })

  router.put('/:planId/order', auth.requireUser, originCheck, async (req, res, next) => {
    try {
      const planId = String(req.params.planId ?? '')
      if (!VALID_ID.test(planId)) {
        res.status(400).json({ message: 'Plan ID 无效' }); return
      }
      const body = req.body as { boothIds?: unknown } | null
      if (!body || !Array.isArray(body.boothIds) || !body.boothIds.every(id => typeof id === 'string' && VALID_ID.test(id))) {
        res.status(400).json({ message: '排序数据无效' }); return
      }
      const user = auth.userFor(req)
      await store.reorderItems(user.id, planId, body.boothIds)
      res.status(204).end()
    } catch (error) { next(error) }
  })

  const errors: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent || res.destroyed) { next(error); return }
    if (error instanceof PlanError) {
      res.status(error.status).json({ message: error.message })
      return
    }
    console.error('Plan request failed:', error)
    res.status(503).json({ message: 'Plan 操作失败，请检查数据库迁移和服务端日志后重试' })
  }
  router.use(errors)
  return router
}
