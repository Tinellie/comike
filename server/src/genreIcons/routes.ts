import { Router } from 'express'
import { GenreIconSelectionError } from './service.js'
import type { GenreIconService } from './service.js'

export function genreIconRouter(service: GenreIconService) {
  const router = Router()
  router.put('/:boothId', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const body: unknown = req.body
    if (typeof req.params.boothId !== 'string' || !/^\d{1,32}$/.test(req.params.boothId)
      || [...new URL(req.originalUrl, 'http://localhost').searchParams].length
      || !body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some(key => key !== 'imageIndex')
      || ('imageIndex' in body && body.imageIndex !== 1 && body.imageIndex !== 2)) {
      console.warn('Rejected invalid manual genre icon parameters')
      res.status(400).json({ message: 'Genre 头图参数无效' })
      return
    }
    try { res.json(await service.selectBooth(req.params.boothId, 'imageIndex' in body && body.imageIndex === 2 ? 2 : 1)) }
    catch (error) {
      if (error instanceof GenreIconSelectionError) {
        console.warn('Manual genre icon rejected:', error.message)
        res.status(error.status).json({ message: error.message })
        return
      }
      console.error('Manual genre icon saving failed:', error)
      res.status(503).json({ message: 'Genre 头图保存失败，请检查服务端日志' })
    }
  })
  router.post('/', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const body: unknown = req.body
    if ([...new URL(req.originalUrl, 'http://localhost').searchParams].length
      || !body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some(key => key !== 'keys' && key !== 'refresh')
      || !('keys' in body) || !Array.isArray(body.keys) || !body.keys.length || body.keys.length > 500
      || !body.keys.every((key: unknown): key is string => typeof key === 'string' && key.length > 0 && Array.from(key).length <= 300)
      || new Set(body.keys).size !== body.keys.length
      || ('refresh' in body && typeof body.refresh !== 'boolean')) {
      console.warn('Rejected invalid genre icon parameters')
      res.status(400).json({ message: 'Genre 头图参数无效' })
      return
    }
    try { res.json(await service.load(body.keys, 'refresh' in body && body.refresh === true)) }
    catch (error) {
      console.error('Genre icons unavailable:', error)
      res.status(503).json({ message: 'Genre 头图生成失败，请检查图片文件和服务端日志' })
    }
  })
  return router
}
