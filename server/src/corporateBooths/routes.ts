import { Router } from 'express'
import type { Request } from 'express'
import type { AuthUser } from '../auth/repository.js'
import {
  CorporateBoothConflictError,
  CorporateBoothValidationError,
} from './service.js'
import type { CorporateBoothCrawlerService } from './service.js'
import type { CorporateBoothFavoritePatch, CrawlCorporateBoothsRequest } from './types.js'

export function corporateBoothsRouter(
  service: CorporateBoothCrawlerService,
  currentUser: (req: Request) => Promise<AuthUser | null> = async () => null,
) {
  const router = Router()

  router.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    })
    next()
  })

  router.get('/', async (req, res, next) => {
    try {
      const rawEventId = req.query.eventId
      if (rawEventId !== undefined && (typeof rawEventId !== 'string' || !/^\d{1,32}$/.test(rawEventId))) {
        res.status(400).json({ message: '活动 ID 无效' })
        return
      }
      res.json({ booths: await service.list(rawEventId) })
    } catch (error) {
      next(error)
    }
  })

  router.get('/favorites', async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store').vary('Cookie')
    try {
      const user = await currentUser(req)
      if (!user) {
        res.status(401).json({ message: '请先登录' })
        return
      }
      res.json({ favorites: await service.listFavorites(user.id) })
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

  router.patch('/:id/favorite', async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store').vary('Cookie')
    try {
      const user = await currentUser(req)
      if (!user) {
        res.status(401).json({ message: '请先登录' })
        return
      }
      const id = req.params.id
      if (typeof id !== 'string' || !/^\d{1,32}$/.test(id)) {
        res.status(400).json({ message: '企业摊位 ID 无效' })
        return
      }
      const body: unknown = req.body
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ message: '编辑内容无效' })
        return
      }
      const record = body as Record<string, unknown>
      const keys = Object.keys(record)
      if (
        !keys.length
        || keys.some(key => key !== 'colour' && key !== 'memo')
        || ('colour' in record && record.colour !== null && (typeof record.colour !== 'string' || !/^#[\dA-F]{6}$/.test(record.colour)))
        || ('memo' in record && (typeof record.memo !== 'string' || Buffer.byteLength(record.memo, 'utf8') > 65535))
      ) {
        res.status(400).json({ message: '颜色或 Memo 无效（Memo 最多 65535 UTF-8 字节）' })
        return
      }
      const patch: CorporateBoothFavoritePatch = {}
      if ('colour' in record && (typeof record.colour === 'string' || record.colour === null)) patch.colour = record.colour
      if ('memo' in record && typeof record.memo === 'string') patch.memo = record.memo
      res.json(await service.editFavorite(id, user.id, patch))
    } catch (error) {
      if (error instanceof CorporateBoothValidationError) {
        res.status(400).json({ message: error.message })
      } else {
        next(error)
      }
    }
  })

  router.get('/:id', async (req, res, next) => {
    const id = req.params.id
    if (typeof id !== 'string' || !/^\d+$/.test(id)) {
      res.status(400).json({ message: '企业摊位 ID 无效' })
      return
    }
    try {
      res.vary('Cookie')
      const booth = await service.findById(id)
      if (!booth) {
        res.status(404).json({ message: '未找到该企业摊位记录，请先在企业馆预览页爬取企业摊位数据' })
        return
      }
      const user = await currentUser(req)
      if (!user) {
        res.json(booth)
        return
      }
      const fav = await service.getFavorite(booth.id, user.id)
      res.json({ ...booth, colour: fav?.colour ?? null, memo: fav?.memo ?? '' })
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
