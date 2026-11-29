import { Router } from 'express'
import type { Request } from 'express'
import type { AuthUser } from '../auth/repository.js'
import type { TextService } from './service.js'
import type { Field } from './translation.js'
import { isSelection } from './translation.js'

export function textRouter(service: TextService, userFor: (req: Request) => AuthUser) {
  const router = Router()
  router.post('/:id', async (req, res) => {
    res.set('Cache-Control', 'private, no-store').vary('Cookie')
    const body: unknown = req.body
    if (!/^\d{1,32}$/.test(req.params.id) || Object.keys(req.query).length
      || !body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some(key => !['fields', 'language', 'retry'].includes(key))
      || !('fields' in body) || !Array.isArray(body.fields) || !body.fields.length || body.fields.length > 2
      || !body.fields.every((field: unknown): field is Field => field === 'tags' || field === 'circle_appeal')
      || new Set(body.fields).size !== body.fields.length
      || !('language' in body) || !isSelection(body.language)
      || ('retry' in body && typeof body.retry !== 'boolean')) {
      console.warn('Rejected invalid booth text translation parameters')
      res.status(400).json({ message: '文本翻译参数无效' }); return
    }
    try { res.json(await service.read(userFor(req).id, req.params.id, body.fields, body.language, 'retry' in body && body.retry === true)) }
    catch (error) {
      console.error('Booth text translations unavailable:', error)
      res.status(503).json({ message: '文本译文读取失败，请检查数据库迁移和服务端日志' })
    }
  })
  return router
}
