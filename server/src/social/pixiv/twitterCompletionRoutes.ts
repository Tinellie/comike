import { Router } from 'express'
import type { ErrorRequestHandler } from 'express'
import type { Request } from 'express'
import type { AuthUser } from '../../auth/repository.js'
import { TwitterCompletionConflictError } from './twitterCompletion.js'
import type { TwitterCompletionService } from './twitterCompletion.js'

export function twitterCompletionRouter(service: TwitterCompletionService, userFor: (req: Request) => AuthUser) {
  const router = Router()
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store').vary('Cookie')
    if ([...new URL(req.originalUrl, 'http://localhost').searchParams].length) {
      console.warn('Rejected invalid Twitter completion query')
      res.status(400).json({ message: 'Twitter 补全参数无效' }); return
    }
    next()
  })
  router.get('/status/:jobId', (req, res) => {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(req.params.jobId)) {
      console.warn('Rejected invalid Twitter completion job ID')
      res.status(400).json({ message: 'Twitter 补全任务 ID 无效' }); return
    }
    const result = service.status(req.params.jobId, userFor(req).id)
    if (!result) res.status(404).json({ message: 'Twitter 补全任务不存在或已过期' })
    else res.json(result)
  })
  router.post('/start', (req, res) => {
    const body: unknown = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1
      || !('boothIds' in body) || !Array.isArray(body.boothIds) || !body.boothIds.length || body.boothIds.length > 40
      || body.boothIds.some(id => typeof id !== 'string' || !/^\d{1,32}$/.test(id))
      || new Set(body.boothIds).size !== body.boothIds.length) {
      console.warn('Rejected invalid Twitter completion body')
      res.status(400).json({ message: 'Twitter 补全参数无效' }); return
    }
    const owner = userFor(req).id
    const jobId = service.start(owner, body.boothIds)
    res.status(202).json(service.status(jobId, owner))
  })
  const errors: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent || res.destroyed) { next(error); return }
    console.error('Twitter completion request failed:', error)
    res.status(error instanceof TwitterCompletionConflictError ? 409 : 503)
      .json({ message: error instanceof TwitterCompletionConflictError ? error.message : 'Twitter 补全服务不可用，请检查服务端日志' })
  }
  router.use(errors)
  return router
}
