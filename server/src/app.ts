import express from 'express'
import type { ErrorRequestHandler } from 'express'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { readFile, writeFile, rename, unlink, stat } from 'node:fs/promises'
import { promisify } from 'node:util'
import { gzip as gzipCallback } from 'node:zlib'
import { randomUUID } from 'node:crypto'

const gzipAsync = promisify(gzipCallback)

interface CachedMapAsset {
  mtimeMs: number
  size: number
  etag: string
  raw: Buffer
  gzipped: Buffer
}

const mapAssetCache = new Map<string, CachedMapAsset>()

async function sendMapAsset(
  req: express.Request,
  res: express.Response,
  file: string,
  contentType: string,
  cacheControl: string,
  notFoundMessage: string,
) {
  let info
  try {
    info = await stat(file)
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      res.status(404).type('json').json({ message: notFoundMessage })
      return
    }
    throw error
  }
  const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`
  let entry = mapAssetCache.get(file)
  if (!entry || entry.mtimeMs !== info.mtimeMs || entry.size !== info.size) {
    const raw = await readFile(file)
    const gzipped = await gzipAsync(raw, { level: 6 })
    entry = { mtimeMs: info.mtimeMs, size: info.size, etag, raw, gzipped }
    mapAssetCache.set(file, entry)
  }
  res.set({
    'Cache-Control': cacheControl,
    ETag: entry.etag,
    Vary: 'Accept-Encoding',
  })
  if (req.get('if-none-match') === entry.etag) {
    res.status(304).end()
    return
  }
  res.type(contentType)
  const acceptEncoding = req.get('accept-encoding') ?? ''
  if (/\bgzip\b/i.test(acceptEncoding)) {
    res.set('Content-Encoding', 'gzip').send(entry.gzipped)
  } else {
    res.send(entry.raw)
  }
}
import { validHallTransforms } from './hallTransforms.js'
import type { CrawlerService } from './crawler/service.js'
import { crawlerRouter } from './crawler/routes.js'
import { boothRouter } from './booths/routes.js'
import type { BoothStore } from './booths/repository.js'
import type { AuthStore } from './auth/repository.js'
import { createAuth, sameOrigin } from './auth/routes.js'
import type { FavoritesService } from './favorites/service.js'
import { favoritesRouter, twitterFavoritesRouter } from './favorites/routes.js'
import type { TwitterFavoritesService } from './favorites/twitter.js'
import type { ColourStore } from './colours/repository.js'
import { coloursRouter } from './colours/routes.js'
import type { MapRouteStore } from './mapRoutes/repository.js'
import { mapRouteRouter } from './mapRoutes/routes.js'
import type { PlanStore } from './plans/repository.js'
import { planRouter } from './plans/routes.js'
import { pixivRouter } from './social/pixiv/routes.js'
import type { PixivService } from './social/pixiv/service.js'
import type { TwitterService } from './social/twitter/service.js'
import { twitterRouter } from './social/twitter/routes.js'
import { genreRouter } from './genres/routes.js'
import type { GenreService } from './genres/service.js'
import { textRouter } from './boothTranslations/routes.js'
import type { TextService } from './boothTranslations/service.js'
import { genreIconRouter } from './genreIcons/routes.js'
import type { GenreIconService } from './genreIcons/service.js'
import type { TwitterCompletionService } from './social/pixiv/twitterCompletion.js'
import { twitterCompletionRouter } from './social/pixiv/twitterCompletionRoutes.js'
import { ActivityLog, activityMiddleware, recordActivityError } from './activity.js'
import { TwitterAccountPool } from './social/twitter/accounts.js'
import type { TwitterToolkit } from './social/twitter/toolkit.js'
import { adminRouter } from './social/twitter/adminRoutes.js'
import type { CorporateMapService } from './corporateMap/service.js'
import { corporateMapRouter } from './corporateMap/routes.js'
import type { CorporateBoothCrawlerService } from './corporateBooths/service.js'
import { corporateBoothsRouter } from './corporateBooths/routes.js'

const esriTiles = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile'

export interface AppOptions {
  checkDatabase: () => Promise<void>
  clientDirectory?: string
  recognitionDirectory?: string
  osmFile?: string
  hallTransformsFile?: string
  hallEditorOrigin?: string
  regeneratePreview?: () => Promise<void>
  crawler?: CrawlerService
  initializeDatabase?: () => Promise<void>
  authStore?: AuthStore
  secureCookie?: boolean
  trustProxy?: boolean
  boothStore?: BoothStore
  mediaRoot?: string
  favorites?: FavoritesService
  twitterFavorites?: TwitterFavoritesService
  colourStore?: ColourStore
  mapRouteStore?: MapRouteStore
  planStore?: PlanStore
  pixiv?: PixivService
  twitter?: TwitterService
  genres?: GenreService
  boothTranslations?: TextService
  genreIcons?: GenreIconService
  twitterCompletion?: TwitterCompletionService
  activity?: ActivityLog
  twitterAccounts?: TwitterAccountPool
  twitterToolkit?: TwitterToolkit
  corporateMap?: CorporateMapService
  corporateBooths?: CorporateBoothCrawlerService
}

export function createApp({
  checkDatabase, clientDirectory, recognitionDirectory, osmFile, hallTransformsFile, hallEditorOrigin,
  regeneratePreview,
  crawler, initializeDatabase, authStore, secureCookie, trustProxy,
  boothStore, mediaRoot, favorites, twitterFavorites, colourStore, mapRouteStore, planStore, pixiv, twitter, genres, boothTranslations, genreIcons, twitterCompletion, activity, twitterAccounts, twitterToolkit, corporateMap, corporateBooths,
}: AppOptions) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', trustProxy ? 1 : false)
  app.use('/api/planner-route', express.json({ limit: '1mb' }))
  app.use('/api/genre-icons', express.json({ limit: '1mb' }))
  app.use(express.json())
  const auth = createAuth(authStore, secureCookie,
    twitterAccounts ? ip => twitterAccounts.hashRegistrationIp(ip) : undefined)
  const originCheck = sameOrigin(hallEditorOrigin)
  if (activity) {
    app.use(activityMiddleware(activity, auth.currentUser))
    app.post('/api/activity/event', originCheck, async (req, res, next) => {
      const body: unknown = req.body
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || !('action' in body) || typeof body.action !== 'string'
        || !['访问网站', '切换页面', '查看详情', '地图设置', '网站设置'].includes(body.action)
        || !('detail' in body) || typeof body.detail !== 'string' || body.detail.length > 200
        || Object.keys(body).some(key => key !== 'action' && key !== 'detail')) {
        res.status(400).json({ message: '日志事件无效' }); return
      }
      try {
        if (activity.enabled) {
          const user = await auth.currentUser(req)
          activity.write(user?.username ?? '访客', `[${body.action}]`, body.detail)
        }
        res.status(204).end()
      } catch (error) { next(error) }
    })
    app.get('/api/activity', auth.requireAdmin, (req, res) => {
      const { before, after, user } = req.query
      if ((before !== undefined && (typeof before !== 'string' || !/^\d{1,15}$/.test(before)))
        || (after !== undefined && (typeof after !== 'string' || !/^\d{1,15}$/.test(after)))
        || (user !== undefined && (typeof user !== 'string' || !user.trim() || user.length > 64))
        || (before !== undefined && after !== undefined)) {
        res.status(400).json({ message: '日志位置无效' }); return
      }
      const users = activity.listUsers()
      const currentAdmin = auth.userFor(req).username
      const selectedUser = user ?? (users.includes(currentAdmin) ? currentAdmin : (users[0] ?? currentAdmin))
      const availableUsers = users.includes(selectedUser) ? users : [selectedUser, ...users].sort((a, b) => a.localeCompare(b))
      res.set('Cache-Control', 'private, no-store').json({
        enabled: activity.enabled,
        user: selectedUser,
        users: availableUsers,
        ...activity.read(before === undefined ? undefined : Number(before), after === undefined ? undefined : Number(after), selectedUser),
      })
    })
    app.put('/api/activity', auth.requireAdmin, originCheck, (req, res) => {
      const body: unknown = req.body
      if (!body || typeof body !== 'object' || Array.isArray(body) || !('enabled' in body)
        || typeof body.enabled !== 'boolean' || Object.keys(body).length !== 1) {
        res.status(400).json({ message: '日志开关无效' }); return
      }
      activity.setEnabled(body.enabled)
      res.json({ enabled: activity.enabled })
    })
  }
  if (twitterAccounts) {
    const identity = twitterAccounts.middleware(auth.currentUser)
    app.use('/api/social/twitter', identity)
    app.use('/api/import/twitter', identity)
    app.use('/api/admin', auth.requireAdmin, originCheck, adminRouter(twitterAccounts, auth.userFor, twitterToolkit))
  }
  if (twitterCompletion) app.use('/api/booths/twitter-completion', auth.requireUser,
    (req, res, next) => {
      if (req.method === 'GET' || req.method === 'HEAD') next()
      else originCheck(req, res, next)
    }, twitterCompletionRouter(twitterCompletion, auth.userFor))
  if (genreIcons) app.use('/api/genre-icons', (req, res, next) => {
    if (req.method === 'PUT') auth.requireAdmin(req, res, next)
    else next()
  }, originCheck, genreIconRouter(genreIcons))
  if (boothTranslations) app.use('/api/booth-translations', auth.requireUser, originCheck,
    textRouter(boothTranslations, auth.userFor))
  if (genres) app.use('/api/genres', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') next()
    else originCheck(req, res, next)
  }, genreRouter(genres))
  app.use('/api/auth', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') next()
    else originCheck(req, res, next)
  }, auth.router)
  app.use('/api/import', auth.requireUser, originCheck)
  if (twitterFavorites) app.use('/api/import/twitter', twitterFavoritesRouter(twitterFavorites, auth.userFor))
  if (favorites) app.use('/api/import', favoritesRouter(favorites, auth.userFor))
  app.use('/api/colours', auth.requireUser, originCheck)
  if (colourStore) app.use('/api/colours', coloursRouter(colourStore, auth.userFor))
  app.use('/api/planner-route', auth.requireUser, originCheck)
  if (mapRouteStore) {
    app.use('/api/planner-route', mapRouteRouter(
      mapRouteStore,
      auth.userFor,
      planStore ? async (userId, eventId) => { await planStore.syncFromRoute(userId, eventId) } : undefined,
    ))
  }
  if (planStore) app.use('/api/plans', planRouter(planStore, auth, originCheck))
  app.use('/api/social/pixiv', (req, res, next) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && /^\/(?:booths|images)\//i.test(req.path)) next()
    else auth.requireUser(req, res, next)
  }, (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') next()
    else originCheck(req, res, next)
  })
  if (pixiv) app.use('/api/social/pixiv', pixivRouter(pixiv, auth.userFor))
  app.use('/api/social/twitter', (req, res, next) => {
    if ((req.method === 'GET' || req.method === 'HEAD')
      && (/^\/(?:booths|images)\//i.test(req.path)
        || (twitterAccounts && /^\/live\/(?:booths|images)\//i.test(req.path)))) next()
    else auth.requireUser(req, res, next)
  }, (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') next()
    else originCheck(req, res, next)
  })
  if (twitter) app.use('/api/social/twitter', twitterRouter(twitter, auth.userFor))
  app.use('/api/preview', (req, res, next) => {
    // Map also uses the original PDF images; these read-only assets remain public.
    if ((req.method === 'GET' || req.method === 'HEAD') && /^\/page-\d{3}-pdf\.png$/.test(req.path)) next()
    else auth.requireAdmin(req, res, next)
  })
  app.use('/api/crawler', auth.requireAdmin)
  app.use('/api/corporate-map', (req, res, next) => {
    if ((req.method === 'GET' || req.method === 'HEAD')
      && (req.path === '/manifest' || /^\/tiles\/[^/]+$/.test(req.path))) next()
    else auth.requireAdmin(req, res, next)
  }, (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') next()
    else originCheck(req, res, next)
  })
  if (corporateMap) app.use('/api/corporate-map', corporateMapRouter(corporateMap))
  app.use('/api/corporate-booths', (req, res, next) => {
    if ((req.method === 'GET' || req.method === 'HEAD')
      && (req.path === '/' || /^\/\d+$/.test(req.path) || /^\/images\/[^/]+$/.test(req.path))) next()
    else if (((req.method === 'GET' || req.method === 'HEAD') && req.path === '/favorites')
      || (req.method === 'PATCH' && /^\/\d+\/favorite$/.test(req.path))) auth.requireUser(req, res, next)
    else auth.requireAdmin(req, res, next)
  }, (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') next()
    else originCheck(req, res, next)
  })
  if (corporateBooths) app.use('/api/corporate-booths', corporateBoothsRouter(corporateBooths, auth.currentUser))
  app.use('/api/map', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') next()
    else auth.requireAdmin(req, res, next)
  }, (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') next()
    else originCheck(req, res, next)
  })
  if (boothStore && mediaRoot) app.use('/api/booths', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') next()
    else auth.requireUser(req, res, next)
  }, (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') next()
    else originCheck(req, res, next)
  }, boothRouter(boothStore, mediaRoot, auth.currentUser))
  if (crawler && initializeDatabase) {
    app.use('/api/crawler', crawlerRouter(crawler, initializeDatabase, hallEditorOrigin))
  }

  let generation: { status: 'idle' | 'running' | 'succeeded' | 'failed'; message?: string } = { status: 'idle' }
  app.get('/api/preview/regenerate', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ ...generation, enabled: Boolean(regeneratePreview) })
  })
  app.post('/api/preview/regenerate', (req, res) => {
    const origin = req.get('origin')
    if ((origin && origin !== `${req.protocol}://${req.get('host')}` && origin !== hallEditorOrigin)
      || req.get('sec-fetch-site') === 'cross-site') {
      console.warn('Rejected cross-origin preview regeneration')
      res.status(403).json({ message: 'Cross-origin writes are not allowed' })
      return
    }
    if (!regeneratePreview) {
      res.status(503).json({ message: '此服务器未启用 PDF OCR，请在本地生成地图后上传，或使用完整 OCR 镜像' })
      return
    }
    if (generation.status === 'running') {
      res.status(409).json({ ...generation, message: 'PDF recognition is already running' })
      return
    }
    generation = { status: 'running' }
    void Promise.resolve().then(regeneratePreview).then(() => {
      generation = { status: 'succeeded' }
    }).catch((error: unknown) => {
      console.error('Preview regeneration failed:', error)
      generation = {
        status: 'failed',
        message: 'PDF 识别失败，请检查服务端日志和 Python 虚拟环境后重试。',
      }
    })
    res.status(202).json(generation)
  })

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' })
  })

  app.get('/api/health/db', async (_req, res) => {
    try {
      await checkDatabase()
      res.json({ status: 'ok' })
    } catch (error) {
      console.error('Database health check failed:', error)
      res.status(503).json({ status: 'error', message: 'Database unavailable' })
    }
  })

  app.get(/^\/api\/preview\/(result\.json|page-\d{3}(?:(?:-pdf)?\.png|-paths\.json))$/, (req, res, next) => {
    const name = req.params[0]
    if (!recognitionDirectory || !name) {
      res.status(404).json({ message: 'Recognition output is not configured' })
      return
    }
    res.set('Cache-Control', 'no-store')
    res.sendFile(join(recognitionDirectory, name), (error) => {
      if (!error) return
      if (res.headersSent || res.destroyed) {
        next(error)
        return
      }
      if ('code' in error && error.code === 'ENOENT') {
        console.warn(`Recognition asset missing: ${name}`)
        res.status(404).json({ message: 'Recognition output not found. Run the recognition script first.' })
        return
      }
      next(error)
    })
  })

  app.get('/api/map/imagery/:zoom/:row/:col', async (req, res) => {
    const parts = [req.params.zoom, req.params.row, req.params.col] as const
    const [zoom, row, col] = [Number(parts[0]), Number(parts[1]), Number(parts[2])]
    if (!parts.every(value => /^\d{1,6}$/.test(value)) || zoom > 19 || row >= 2 ** zoom || col >= 2 ** zoom) {
      res.status(400).json({ message: '卫星瓦片坐标无效' })
      return
    }
    try {
      const upstream = await fetch(`${esriTiles}/${zoom}/${row}/${col}`, {
        redirect: 'error',
        signal: AbortSignal.timeout(8_000),
      })
      if (!upstream.ok || upstream.headers.get('content-type')?.split(';')[0] !== 'image/jpeg') {
        await upstream.body?.cancel()
        throw new Error(`Esri tile response: HTTP ${upstream.status}, ${upstream.headers.get('content-type')}`)
      }
      const image = Buffer.from(await upstream.arrayBuffer())
      const cacheControl = upstream.headers.get('cache-control')
      if (cacheControl) res.set('Cache-Control', cacheControl)
      res.type('image/jpeg').set('X-Content-Type-Options', 'nosniff').send(image)
    } catch (reason) {
      console.warn(`Esri imagery tile unavailable (${zoom}/${row}/${col}):`, reason)
      res.set('Cache-Control', 'no-store').status(502).json({ message: '卫星瓦片暂时无法加载' })
    }
  })

  app.get('/api/map/osm-map.osm', async (req, res, next) => {
    const file = osmFile
    if (!file) {
      res.status(404).json({ message: 'OSM map is not configured' })
      return
    }
    try {
      await sendMapAsset(
        req,
        res,
        file,
        'application/xml',
        'public, max-age=3600, stale-while-revalidate=86400',
        'OSM map not found. Add ref/osm-map.osm first.',
      )
    } catch (error) {
      if (res.headersSent || res.destroyed) { next(error); return }
      next(error)
    }
  })

  app.get(/^\/api\/map\/(final\.json|hall-transforms\.json)$/, async (req, res, next) => {
    const isFinal = req.params[0] === 'final.json'
    const file = isFinal
      ? recognitionDirectory && join(recognitionDirectory, 'final.json')
      : hallTransformsFile
    if (!file) {
      res.status(404).json({ message: 'Hall data is not configured' })
      return
    }
    try {
      await sendMapAsset(
        req,
        res,
        file,
        'application/json',
        isFinal ? 'public, max-age=3600, stale-while-revalidate=86400' : 'no-cache',
        'Hall data file not found',
      )
    } catch (error) {
      if (res.headersSent || res.destroyed) { next(error); return }
      next(error)
    }
  })

  app.put('/api/map/hall-transforms.json', async (req, res, next) => {
    if (!hallTransformsFile || !recognitionDirectory) {
      res.status(404).json({ message: 'Hall data is not configured' })
      return
    }
    const origin = req.get('origin')
    if ((origin && origin !== `${req.protocol}://${req.get('host')}` && origin !== hallEditorOrigin)
      || req.get('sec-fetch-site') === 'cross-site') {
      console.warn('Rejected cross-origin Hall transform write')
      res.status(403).json({ message: 'Cross-origin writes are not allowed' })
      return
    }
    try {
      const final: { halls?: { name?: unknown }[] } = JSON.parse(
        await readFile(join(recognitionDirectory, 'final.json'), 'utf8'),
      )
      if (!Array.isArray(final.halls)) throw new Error('Invalid final Hall data')
      if (!validHallTransforms(req.body, final.halls.map(h => h.name))) {
        console.warn('Rejected invalid Hall transforms')
        res.status(400).json({ message: 'Invalid Hall transforms or mismatched final data' })
        return
      }
      const temporary = `${hallTransformsFile}.${randomUUID()}.tmp`
      try {
        await writeFile(temporary, JSON.stringify(req.body, null, 2) + '\n', 'utf8')
        await rename(temporary, hallTransformsFile)
      } finally {
        await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error
        })
      }
      res.json({ status: 'ok' })
    } catch (error) {
      next(error)
    }
  })

  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'API route not found' })
  })

  if (clientDirectory && existsSync(join(clientDirectory, 'index.html'))) {
    app.use('/assets', express.static(join(clientDirectory, 'assets'), { maxAge: '1y', immutable: true }))
    app.use(express.static(clientDirectory, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache')
      },
    }))
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.set('Cache-Control', 'no-cache').sendFile(join(clientDirectory, 'index.html'))
    })
  }

  const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.destroyed || _req.socket.destroyed) {
      if (error !== null && typeof error === 'object'
        && (('code' in error && error.code === 'ECONNABORTED') || ('name' in error && error.name === 'AbortError'))) {
        console.info('Request cancelled by client')
      } else console.warn('Request connection closed:', error)
      return
    }
    console.error('Request failed:', error)
    recordActivityError(error)
    if (res.headersSent) {
      next(error)
      return
    }
    const status = error instanceof SyntaxError && 'body' in error ? 400 : 500
    res.status(status).json({
      message: status === 400 ? 'Invalid JSON body' : 'Internal server error',
    })
  }
  app.use(errorHandler)

  return app
}
