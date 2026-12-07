import { eq } from 'drizzle-orm'
import { Router } from 'express'
import type { Request } from 'express'
import type { AuthUser } from '../../auth/repository.js'
import { db } from '../../db/index.js'
import { users } from '../../db/schema.js'
import type { TwitterAccountPool } from './accounts.js'
import type { TwitterToolkit } from './toolkit.js'

export function adminRouter(accounts: TwitterAccountPool, userFor: (request: Request) => AuthUser, toolkit?: TwitterToolkit) {
  const router = Router()
  router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next() })
  router.get('/twitter-accounts', async (req, res) => {
    res.json(await accounts.status(userFor(req).id))
  })
  router.put('/twitter-accounts/:id', async (req, res) => {
    const id = Number(req.params.id)
    const body: unknown = req.body
    if (!Number.isInteger(id) || id < 1 || id > 3 || !body || typeof body !== 'object' || Array.isArray(body)
      || !('enabled' in body) || typeof body.enabled !== 'boolean'
      || ('key' in body && (typeof body.key !== 'string' || body.key.length < 1 || body.key.length > 10000))
      || Object.keys(body).some(name => name !== 'enabled' && name !== 'key')) {
      res.status(400).json({ message: '账户设置无效' }); return
    }
    await accounts.update(id, 'key' in body && typeof body.key === 'string' ? body.key : undefined, body.enabled)
    res.status(204).end()
  })
  router.get('/twitterapi-io/status', async (_req, res) => {
    if (!toolkit) { res.json({ configured: false, credits: null, maxCredits: null, updatedAt: null }); return }
    res.json(await toolkit.creditStatus())
  })
  router.get('/twitterapi-io/metrics', async (req, res) => {
    const range = req.query.range === undefined ? '24h' : String(req.query.range)
    if (range !== '24h' && range !== '1h') {
      res.status(400).json({ message: '统计时间范围无效' }); return
    }
    if (!toolkit) { res.json({ range, totalCalls: 0, totalCredits: 0, buckets: [], recent: [] }); return }
    res.json(await toolkit.metrics(range))
  })
  router.get('/users', async (_req, res) => {
    if (!db) throw new Error('DATABASE_URL is not configured')
    res.json(await db.select({ id: users.id, username: users.username, permissionLevel: users.permission_level }).from(users))
  })
  router.put('/users/:id', async (req, res) => {
    const body: unknown = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body) || !('permissionLevel' in body)
      || ![0, 1, 2].includes(Number(body.permissionLevel)) || typeof body.permissionLevel !== 'number'
      || Object.keys(body).length !== 1 || req.params.id === userFor(req).id) {
      res.status(400).json({ message: '权限设置无效' }); return
    }
    if (!db) throw new Error('DATABASE_URL is not configured')
    const [result] = await db.update(users).set({ permission_level: body.permissionLevel }).where(eq(users.id, req.params.id))
    if (!result.affectedRows) { res.status(404).json({ message: '用户不存在' }); return }
    res.status(204).end()
  })
  return router
}
