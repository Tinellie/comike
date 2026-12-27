import { Router } from 'express'
import {
  CorporateMapConflictError,
  CorporateMapValidationError,
} from './service.js'
import type { CorporateMapService } from './service.js'
import type { CrawlCorporateMapRequest } from './types.js'

export function corporateMapRouter(service: CorporateMapService) {
  const router = Router()

  router.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    })
    next()
  })

  router.get('/status', async (_req, res, next) => {
    try {
      res.json(await service.status())
    } catch (error) {
      next(error)
    }
  })

  router.post('/crawl', async (req, res, next) => {
    const body: unknown = req.body ?? {}
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ message: '请求体无效' })
      return
    }
    const candidate = body as Record<string, unknown>
    if (
      (candidate.username !== undefined && typeof candidate.username !== 'string') ||
      (candidate.password !== undefined && typeof candidate.password !== 'string') ||
      (candidate.useSavedSession !== undefined && typeof candidate.useSavedSession !== 'boolean') ||
      (candidate.zoomMode !== undefined && candidate.zoomMode !== 'highest' && candidate.zoomMode !== 'page')
    ) {
      res.status(400).json({ message: '请求参数类型无效' })
      return
    }
    const request: CrawlCorporateMapRequest = {}
    if (candidate.username !== undefined) request.username = candidate.username as string
    if (candidate.password !== undefined) request.password = candidate.password as string
    if (candidate.useSavedSession !== undefined) request.useSavedSession = candidate.useSavedSession as boolean
    if (candidate.zoomMode !== undefined) request.zoomMode = candidate.zoomMode as 'highest' | 'page'
    try {
      await service.startCrawl(request)
      res.status(202).json(await service.status())
    } catch (error) {
      if (error instanceof CorporateMapValidationError) {
        res.status(400).json({ message: error.message })
      } else if (error instanceof CorporateMapConflictError) {
        res.status(409).json({ message: error.message })
      } else {
        next(error)
      }
    }
  })

  router.post('/stop', (_req, res) => {
    try {
      service.stop()
      res.status(202).json({ message: '正在停止采集' })
    } catch (error) {
      if (error instanceof CorporateMapConflictError) {
        res.status(409).json({ message: error.message })
      } else {
        throw error
      }
    }
  })

  router.post('/session/clear', async (_req, res, next) => {
    try {
      await service.clearSession()
      res.json(await service.status())
    } catch (error) {
      if (error instanceof CorporateMapConflictError) {
        res.status(409).json({ message: error.message })
      } else {
        next(error)
      }
    }
  })

  router.get('/manifest', async (_req, res, next) => {
    try {
      const manifest = await service.getManifest()
      if (!manifest) {
        res.status(404).json({ message: '尚未爬取企业馆地图' })
        return
      }
      res.json(manifest)
    } catch (error) {
      next(error)
    }
  })

  router.get('/tiles/:file', (req, res, next) => {
    const file = req.params.file
    if (typeof file !== 'string') {
      res.status(400).json({ message: '图格文件名无效' })
      return
    }
    const target = service.tileFilePath(file)
    if (!target) {
      res.status(400).json({ message: '图格文件名无效' })
      return
    }
    res.sendFile(target, error => {
      if (!error) return
      if (res.headersSent || res.destroyed) {
        next(error)
        return
      }
      if ('code' in error && error.code === 'ENOENT') {
        res.status(404).json({ message: '图格不存在' })
        return
      }
      next(error)
    })
  })

  return router
}
