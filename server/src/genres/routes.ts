import { Router } from 'express'
import type { GenreService } from './service.js'

export function genreRouter(service: GenreService) {
  const router = Router()
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  router.get('/', async (_req, res) => {
    try { res.json(await service.list()) } catch (error) {
      console.error('Genre translations unavailable:', error)
      res.status(503).json({ message: '类别译名读取失败，请检查数据库迁移和服务端日志' })
    }
  })
  router.post('/translate', (_req, res) => {
    const retryAfter = service.start()
    if (retryAfter) {
      res.set('Retry-After', String(retryAfter)).status(429)
        .json({ message: `翻译失败后请在 ${retryAfter} 秒后重试` })
      return
    }
    res.status(202).json({ message: '已检查类别译名' })
  })
  return router
}
