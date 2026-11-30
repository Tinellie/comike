import { Router } from 'express'
import type { ErrorRequestHandler, Request } from 'express'
import type { AuthUser } from '../auth/repository.js'
import { remoteLoginRouter } from '../crawler/remoteLoginRoutes.js'
import { FavoritesService, ImportConflictError } from './service.js'
import type { TwitterFavoritesService } from './twitter.js'

export function twitterFavoritesRouter(service: TwitterFavoritesService, userFor: (req: Request) => AuthUser) {
  const router = Router()
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).vary('Cookie')
    if (Object.keys(req.query).length) {
      console.warn('Rejected Twitter import query parameters')
      res.status(400).json({ message: 'Twitter 导入不支持查询参数' })
      return
    }
    next()
  })
  router.get('/status', (req, res) => { res.json(service.status(userFor(req).id)) })
  router.post('/start', (req, res) => {
    const body: unknown = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1
      || !('username' in body) || typeof body.username !== 'string') {
      console.warn('Rejected invalid Twitter import input')
      res.status(400).json({ message: '请填写 Twitter 用户名' })
      return
    }
    const username = body.username.trim().replace(/^@/, '')
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(username)) {
      console.warn('Rejected invalid Twitter import username')
      res.status(400).json({ message: 'Twitter 用户名须为 1–15 个字母、数字或下划线' })
      return
    }
    res.status(202).json(service.start(userFor(req).id, username))
  })
  const errors: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent || res.destroyed) { next(error); return }
    console.error('Twitter import request failed:', error)
    res.status(error instanceof ImportConflictError ? 409 : 503)
      .json({ message: error instanceof ImportConflictError ? error.message : 'Twitter 导入服务不可用，请检查服务端日志' })
  }
  router.use(errors)
  return router
}

export function favoritesRouter(service: FavoritesService, userFor: (req: Request) => AuthUser) {
  const router = Router()
  router.use((_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' })
    next()
  })
  router.get('/status', async (req, res) => { res.json(await service.status(userFor(req).id)) })
  router.post('/start', (req, res) => {
    service.start(userFor(req).id)
    res.status(202).json({ message: '已开始导入，请登录自己的 Circle.ms 账号' })
  })
  router.post('/stop', (req, res) => {
    service.stop(userFor(req).id)
    res.status(202).json({ message: '正在停止并退出 Circle.ms' })
  })
  router.use('/login', remoteLoginRouter(req => {
    const id = userFor(req).id
    return {
      status: () => service.loginStatus(id),
      open: () => service.openLogin(id),
      confirm: () => service.confirmLogin(id),
      screenshot: () => service.screenshot(id),
      input: input => service.input(id, input),
    }
  }))
  const errors: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent || res.destroyed) { next(error); return }
    console.error('Favorites request failed:', error)
    res.status(error instanceof ImportConflictError ? 409 : 503)
      .json({ message: error instanceof ImportConflictError ? error.message : '导入服务不可用，请检查数据库迁移、浏览器及服务端日志后重试' })
  }
  router.use(errors)
  return router
}
