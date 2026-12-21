import { Router } from 'express'
import type { ErrorRequestHandler, Request } from 'express'
import { join } from 'node:path'
import type { AuthUser } from '../../auth/repository.js'
import { validPixivId } from '../pixiv/source.js'
import { PixivConflictError } from '../pixiv/service.js'
import type { TwitterService } from './service.js'
import { ImageTokenError } from '../liveImages.js'
import { previewImages } from '../previewImages.js'
import { ShinagakiForbiddenError } from './shinagaki.js'
import { TwitterAccessError } from './source.js'
import { TwitterQuotaError } from './accounts.js'
import { recordActivityError } from '../../activity.js'

export function twitterRouter(service: TwitterService, userFor: (request: Request) => AuthUser) {
  const router = Router()
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  router.use(previewImages((boothId, imageId, signal) => service.previewImage(boothId, imageId, signal)))
  router.get('/status', (req, res) => {
    res.set('Cache-Control', 'private, no-store').vary('Cookie')
    res.json(service.status(userFor(req).id))
  })
  router.post('/start', (req, res) => {
    const body: unknown = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body) || !('mode' in body)
      || !['refresh', 'missing'].includes(String(body.mode))
      || Object.keys(body).some(key => key !== 'mode') || Object.keys(req.query).length) {
      console.warn('Rejected invalid Twitter image job')
      res.status(400).json({ message: '图片任务参数无效' }); return
    }
    service.start(userFor(req).id, body.mode === 'missing')
    res.status(202).json(service.status(userFor(req).id))
  })
  router.get('/shinagaki/indicators', async (req, res) => {
    if (!service.shinagaki) { res.status(503).json({ message: '品书服务不可用' }); return }
    const rawEventId = req.query.eventId
    if (rawEventId !== undefined && (typeof rawEventId !== 'string' || !/^[a-z0-9-]{1,32}$/i.test(rawEventId))) {
      res.status(400).json({ message: '活动参数无效' }); return
    }
    res.set('Cache-Control', 'private, no-store').vary('Cookie')
    res.json(await service.shinagaki.indicators(userFor(req).id, rawEventId))
  })
  router.get('/shinagaki/status', (req, res) => {
    if (!service.shinagaki) { res.status(503).json({ message: '品书服务不可用' }); return }
    res.set('Cache-Control', 'private, no-store').vary('Cookie')
    res.json(service.shinagaki.status(userFor(req).id))
  })
  router.post('/shinagaki/start', (req, res) => {
    if (!service.shinagaki) { res.status(503).json({ message: '品书服务不可用' }); return }
    const body: unknown = req.body
    if (Object.keys(req.query).length || (body !== undefined
      && (body === null || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length))) {
      console.warn('Rejected invalid Shinagaki batch request')
      res.status(400).json({ message: '品书检测参数无效' }); return
    }
    service.shinagaki.start(userFor(req).id)
    res.status(202).json(service.shinagaki.status(userFor(req).id))
  })
  router.post('/shinagaki/cancel', (req, res) => {
    if (!service.shinagaki) { res.status(503).json({ message: '品书服务不可用' }); return }
    const body: unknown = req.body
    if (Object.keys(req.query).length || (body !== undefined
      && (body === null || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length))) {
      res.status(400).json({ message: '品书取消参数无效' }); return
    }
    res.status(202).json(service.shinagaki.cancel(userFor(req).id))
  })
  router.post('/shinagaki/history/clear', async (req, res) => {
    if (!service.shinagaki) { res.status(503).json({ message: '品书服务不可用' }); return }
    const body: unknown = req.body
    if (Object.keys(req.query).length || (body !== undefined
      && (body === null || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length))) {
      console.warn('Rejected invalid Shinagaki history clear request')
      res.status(400).json({ message: '清除历史品书参数无效' }); return
    }
    res.json(await service.shinagaki.clearHistory(userFor(req).id))
  })
  router.route('/shinagaki/booths/:id').get(async (req, res) => {
    if (!/^\d{1,32}$/.test(req.params.id)) { res.status(400).json({ message: '社团 ID 无效' }); return }
    if (!service.shinagaki) { res.status(503).json({ message: '品书服务不可用' }); return }
    const gallery = await service.shinagaki.gallery(userFor(req).id, req.params.id, false)
    if (!gallery) res.status(404).json({ message: '社团不存在' })
    else res.json(gallery)
  }).post(async (req, res) => {
    if (!/^\d{1,32}$/.test(req.params.id)) { res.status(400).json({ message: '社团 ID 无效' }); return }
    if (!service.shinagaki) { res.status(503).json({ message: '品书服务不可用' }); return }
    const gallery = await service.shinagaki.gallery(userFor(req).id, req.params.id, true)
    if (!gallery) res.status(404).json({ message: '社团不存在' })
    else res.json(gallery)
  })
  router.get('/shinagaki/images/:id/:name', (req, res, next) => {
    if (!service.shinagaki || !validPixivId(req.params.id) || !/^[1-9]\d{0,31}\.(png|jpe?g|gif|webp)$/i.test(req.params.name)) {
      res.status(400).json({ message: '图片路径无效' }); return
    }
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).vary('Cookie')
    res.sendFile(join(service.shinagaki.storage.directory(req.params.id), req.params.name), error => {
      if (!error) return
      if (!res.headersSent && !res.destroyed && 'code' in error && error.code === 'ENOENT') res.status(404).json({ message: '图片不存在' })
      else next(error)
    })
  })
  router.get('/live/booths/:id', async (req, res) => {
    res.set('Cache-Control', 'private, no-store').vary('Cookie')
    if (!/^\d{1,32}$/.test(req.params.id)) {
      console.warn('Rejected invalid live Twitter booth ID')
      res.status(400).json({ message: '社团 ID 无效' }); return
    }
    const controller = new AbortController()
    const cancel = () => controller.abort()
    res.once('close', cancel)
    try {
      const gallery = await service.liveGallery(req.params.id, controller.signal)
      if (res.destroyed) return
      if (!gallery) res.status(404).json({ message: '社团不存在' })
      else res.json(gallery)
    } finally { res.off('close', cancel) }
  })
  router.get('/live/images/:token', async (req, res) => {
    const image = await service.liveImage(req.params.token)
    if (res.destroyed) return
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).vary('Cookie')
    res.type(image.extension).send(image.body)
  })
  router.get('/booths/:id', async (req, res) => {
    if (!/^\d{1,32}$/.test(req.params.id)) {
      console.warn('Rejected invalid Twitter booth ID')
      res.status(400).json({ message: '社团 ID 无效' }); return
    }
    const gallery = await service.gallery(req.params.id)
    if (!gallery) res.status(404).json({ message: '社团不存在' })
    else res.json(gallery)
  })
  router.get('/images/:id/:name', (req, res, next) => {
    if (!validPixivId(req.params.id) || !/^[1-9]\d{0,31}\.(png|jpe?g|gif|webp)$/i.test(req.params.name)) {
      console.warn('Rejected invalid Twitter image path')
      res.status(400).json({ message: '图片路径无效' }); return
    }
    res.set({ 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' })
    res.sendFile(join(service.storage.directory(req.params.id), req.params.name), error => {
      if (!error) return
      if (!res.headersSent && !res.destroyed && 'code' in error && error.code === 'ENOENT') {
        console.warn('Twitter cached image missing')
        res.status(404).json({ message: '图片不存在' })
      } else next(error)
    })
  })
  const errors: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent || res.destroyed) { next(error); return }
    recordActivityError(error)
    if (error instanceof TwitterAccessError) console.warn('Twitter image request failed:', error.message)
    else console.error('Twitter image request failed:', error)
    if (error instanceof TwitterQuotaError) res.set('Retry-After', String(error.retryAfter))
    res.status(error instanceof TwitterQuotaError ? 429 : error instanceof ShinagakiForbiddenError ? 403 : error instanceof PixivConflictError ? 409 : error instanceof ImageTokenError ? 400 : 503)
      .json({ message: error instanceof TwitterQuotaError || error instanceof ShinagakiForbiddenError || error instanceof PixivConflictError || error instanceof ImageTokenError || error instanceof TwitterAccessError ? error.message : 'Twitter 图片服务不可用，请检查服务端日志' })
  }
  router.use(errors)
  return router
}
