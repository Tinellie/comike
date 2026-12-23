import { Router } from 'express'
import {
  CorporateBoothConflictError,
  CorporateBoothValidationError,
} from './service.js'
import type { CorporateBoothCrawlerService } from './service.js'
import type { CrawlCorporateBoothsRequest } from './types.js'

export function corporateBoothsRouter(service: CorporateBoothCrawlerService) {
  const router = Router()

  router.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    })
    next()
  })

  router.get('/', async (_req, res, next) => {
    try {
      res.json({ booths: await service.list() })
    } catch (error) {
      next(error)
    }
  })

  router.get('/images/:file', (req, res, next) => {
    const file = req.params.file
    if (typeof file !== 'string') {
      res.status(400).json({ message: '图片文件名无效' })
      return
    }
    const target = service.imageFilePath(file)
    if (!target) {
      res.status(400).json({ message: '图片文件名无效' })
      return
    }
    res.sendFile(target, error => {
      if (!error) return
      if (res.headersSent || res.destroyed) {
        next(error)
        return
      }
      if ('code' in error && error.code === 'ENOENT') {
        res.status(404).json({ message: '图片不存在' })
        return
      }
      next(error)
    })
  })

  router.get('/status', async (_req, res, next) => {
    try {
      res.json(await service.status())
    } catch (error) {
      next(error)
    }
  })

  router.get('/:id', async (req, res, next) => {
    const id = req.params.id
    if (typeof id !== 'string' || !/^\d+$/.test(id)) {
      res.status(400).json({ message: '企业摊位 ID 无效' })
      return
    }
    try {
      const booth = await service.findById(id)
      if (!booth) {
        res.status(404).json({ message: '未找到该企业摊位记录，请先在企业馆预览页爬取企业摊位数据' })
        return
      }
      res.json(booth)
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
      (candidate.useSavedSession !== undefined && typeof candidate.useSavedSession !== 'boolean')
    ) {
      res.status(400).json({ message: '请求参数类型无效' })
      return
    }
    const request: CrawlCorporateBoothsRequest = {}
    if (candidate.username !== undefined) request.username = candidate.username as string
    if (candidate.password !== undefined) request.password = candidate.password as string
    if (candidate.useSavedSession !== undefined) request.useSavedSession = candidate.useSavedSession as boolean

    try {
      await service.startCrawl(request)
      res.status(202).json(await service.status())
    } catch (error) {
      if (error instanceof CorporateBoothValidationError) {
        res.status(400).json({ message: error.message })
      } else if (error instanceof CorporateBoothConflictError) {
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
      if (error instanceof CorporateBoothConflictError) {
        res.status(409).json({ message: error.message })
      } else {
        throw error
      }
    }
  })

  return router
}
