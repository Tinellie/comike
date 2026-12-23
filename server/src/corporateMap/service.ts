import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import { isLoginPage } from '../crawler/parser.js'
import {
  assembleManifest,
  DEFAULT_CORPORATE_MAP_URL,
  DEFAULT_MAP_ID,
  discoverAndFetchGrid,
  extractCssBackgroundUrl,
  fetchSpecificTileUrls,
  inferAxisOrder,
  inferTileStep,
  parseBoothPositions,
  parseTileUrl,
} from './tiles.js'
import type { FetchLike, ParsedTileUrl, TileSample } from './tiles.js'
import type {
  CorporateMapBoothLabel,
  CorporateMapCrawlStatus,
  CorporateMapJobStatus,
  CorporateMapManifest,
  CrawlCorporateMapRequest,
} from './types.js'

const TILE_FILE_PATTERN = /^(?:overlay-)?\d{1,3}-\d{1,3}\.(?:png|jpe?g|webp)$/i

export class CorporateMapConflictError extends Error {}
export class CorporateMapValidationError extends Error {}

export interface CorporateMapServiceOptions {
  launchBrowser?: () => Promise<Browser>
  fetchImpl?: FetchLike
  targetUrl?: string
  mapId?: string
}

export class CorporateMapService {
  private readonly mediaRoot: string
  private readonly stateDir: string
  private readonly targetUrl: string
  private readonly mapId: string
  private readonly launchBrowser: () => Promise<Browser>
  private readonly fetchImpl: FetchLike

  private jobStatus: CorporateMapJobStatus = 'idle'
  private action = '等待开始'
  private downloaded = 0
  private total = 0
  private error: string | null = null
  private manifestCache: CorporateMapManifest | null | undefined = undefined
  private running: Promise<void> | undefined
  private controller: AbortController | undefined

  constructor(mediaRoot: string, stateDir: string, options: CorporateMapServiceOptions = {}) {
    this.mediaRoot = mediaRoot
    this.stateDir = stateDir
    this.targetUrl = options.targetUrl ?? DEFAULT_CORPORATE_MAP_URL
    this.mapId = options.mapId ?? DEFAULT_MAP_ID
    this.launchBrowser = options.launchBrowser ?? (() => chromium.launch({ headless: true }))
    this.fetchImpl = options.fetchImpl ?? fetch
  }

  private get mapBaseDir() {
    return join(this.mediaRoot, 'corporate-map')
  }

  private get mapDir() {
    return join(this.mapBaseDir, this.mapId)
  }

  private get manifestPath() {
    return join(this.mapDir, 'manifest.json')
  }

  private get primarySessionFile() {
    return join(this.stateDir, 'corporate-auth.json')
  }

  private get fallbackSessionFile() {
    return join(this.stateDir, 'auth.json')
  }

  private get savedSessionPath(): string | undefined {
    if (existsSync(this.primarySessionFile)) return this.primarySessionFile
    if (existsSync(this.fallbackSessionFile)) return this.fallbackSessionFile
    return undefined
  }

  get active() {
    return Boolean(this.running)
  }

  async getManifest(): Promise<CorporateMapManifest | null> {
    if (this.manifestCache !== undefined) return this.manifestCache
    try {
      const raw = await readFile(this.manifestPath, 'utf8')
      const parsed = JSON.parse(raw) as CorporateMapManifest
      if (parsed && parsed.schemaVersion === 1 && Array.isArray(parsed.tiles)) {
        this.manifestCache = parsed
        return parsed
      }
      return null
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        this.manifestCache = null
        return null
      }
      throw error
    }
  }

  tileFilePath(filename: string): string | null {
    if (!TILE_FILE_PATTERN.test(filename)) return null
    return join(this.mapDir, filename)
  }

  async status(): Promise<CorporateMapCrawlStatus> {
    const manifest = await this.getManifest()
    return {
      status: this.jobStatus,
      action: this.action,
      downloaded: this.downloaded,
      total: this.total,
      error: this.error,
      hasSavedSession: Boolean(this.savedSessionPath),
      hasManifest: manifest !== null,
      manifest,
    }
  }

  async startCrawl(request: CrawlCorporateMapRequest): Promise<void> {
    if (this.running) {
      throw new CorporateMapConflictError('企业馆地图采集任务正在运行中')
    }
    const username = typeof request.username === 'string' ? request.username.trim() : ''
    const password = typeof request.password === 'string' ? request.password : ''
    const useSavedSession = request.useSavedSession === true
    const zoomMode = request.zoomMode === 'page' ? 'page' : 'highest'

    if (!useSavedSession && (!username || !password)) {
      throw new CorporateMapValidationError('请输入 Circle.ms 账号和密码，或选择使用已保存会话')
    }
    if (useSavedSession && !this.savedSessionPath) {
      throw new CorporateMapValidationError('未找到已保存的登录会话，请先输入账号和密码登录')
    }

    this.jobStatus = 'logging_in'
    this.action = '正在启动浏览器…'
    this.downloaded = 0
    this.total = 0
    this.error = null

    const controller = new AbortController()
    this.controller = controller

    this.running = this.executeCrawl({
      username,
      password,
      useSavedSession,
      zoomMode,
      signal: controller.signal,
    }).catch((error: unknown) => {
      if (controller.signal.aborted) {
        this.jobStatus = 'failed'
        this.action = '已停止采集'
        this.error = '任务已手动停止'
      } else {
        const message = error instanceof Error ? error.message : String(error)
        console.error('Corporate map crawl failed:', message)
        this.jobStatus = 'failed'
        this.action = '采集失败'
        this.error = message
      }
    }).finally(() => {
      this.running = undefined
      this.controller = undefined
    })
  }

  stop(): void {
    if (!this.running || !this.controller) {
      throw new CorporateMapConflictError('当前没有正在运行的企业馆地图采集任务')
    }
    this.action = '正在停止…'
    this.controller.abort(new Error('用户停止采集'))
  }

  async clearSession(): Promise<void> {
    if (this.running) {
      throw new CorporateMapConflictError('请先停止采集任务再清除会话')
    }
    await rm(this.primarySessionFile, { force: true })
  }

  async close(): Promise<void> {
    if (this.controller) {
      this.controller.abort(new Error('Server shutting down'))
    }
    if (this.running) {
      await this.running.catch(() => {})
    }
  }

  private async executeCrawl(params: {
    username: string
    password: string
    useSavedSession: boolean
    zoomMode: 'highest' | 'page'
    signal: AbortSignal
  }): Promise<void> {
    const { username, password, useSavedSession, zoomMode, signal } = params
    await mkdir(this.stateDir, { recursive: true, mode: 0o700 })

    let browser: Browser | undefined
    const capturedUrls = new Map<string, ParsedTileUrl>()
    let boothPositionPayload: unknown = null
    const pendingBoothReads: Array<Promise<void>> = []
    const onAbort = () => {
      if (browser) void browser.close().catch(() => {})
    }
    signal.addEventListener('abort', onAbort, { once: true })

    try {
      browser = await this.launchBrowser()
      signal.throwIfAborted()

      const sessionFile = this.savedSessionPath
      const context = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        ...(sessionFile ? { storageState: sessionFile } : {}),
      })

      await context.route('**/*', async route => {
        const request = route.request()
        if (request.isNavigationRequest() && request.frame().parentFrame() === null) {
          try {
            const host = new URL(request.url()).hostname.toLowerCase()
            if (host !== 'circle.ms' && !host.endsWith('.circle.ms')) {
              await route.abort()
              return
            }
          } catch {
            await route.abort()
            return
          }
        }
        await route.fallback()
      })

      const page = await context.newPage()
      page.on('response', response => {
        const url = response.url()
        if (!response.ok()) return
        if (url.includes('/Map/GetBoothPosition')) {
          pendingBoothReads.push(
            response.json().then(data => {
              boothPositionPayload = data
            }).catch(() => {}),
          )
          return
        }
        const parsed = parseTileUrl(url)
        if (parsed && !capturedUrls.has(url)) {
          capturedUrls.set(url, parsed)
        }
      })

      this.jobStatus = 'logging_in'
      this.action = `正在打开目标页面 ${this.targetUrl}…`
      const initialResponse = await page.goto(this.targetUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 })
      if (initialResponse && initialResponse.status() >= 500) {
        throw new Error(`Circle.ms 暂时不可用（HTTP ${initialResponse.status()}）`)
      }
      signal.throwIfAborted()

      const needsLogin = isLoginPage(page.url(), await page.content())
      if (needsLogin) {
        if (useSavedSession && (!username || !password)) {
          throw new Error('已保存的登录会话已过期或无效，请输入 Circle.ms 账号和密码重新登录')
        }
        this.action = '正在使用提供的 Circle.ms 账号登录…'
        await this.performLogin(page, username, password, signal)

        // Save authenticated session atomically
        const tempSession = `${this.primarySessionFile}.${randomUUID()}.tmp`
        await context.storageState({ path: tempSession })
        await chmod(tempSession, 0o600)
        await rename(tempSession, this.primarySessionFile)

        // Ensure we land on the target corporate map page
        const currentUrl = new URL(page.url())
        const targetUrlObj = new URL(this.targetUrl)
        if (currentUrl.origin !== targetUrlObj.origin || currentUrl.pathname !== targetUrlObj.pathname) {
          await page.goto(this.targetUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 })
        }
      }

      if (isLoginPage(page.url(), await page.content())) {
        throw new Error('登录未成功，仍停留在登录页面，请检查账号和密码或先在 /crawler 远程登录窗口中完成登录')
      }

      signal.throwIfAborted()
      this.jobStatus = 'discovering'
      this.action = '等待企业馆地图图格加载…'

      await page.locator('#boothmap-container .boothmap-viewport, .boothmap-viewport').first().waitFor({
        state: 'attached',
        timeout: 30_000,
      })

      // If highest zoom is requested, click the map's "+" zoom button until disabled
      if (zoomMode === 'highest') {
        this.action = '正在放大地图以探测最高清晰度与叠加图层…'
        await this.zoomToMaximum(page, signal)
      }

      // Poll until at least one tile URL is captured from DOM or network
      let domInfo = await this.inspectDomTiles(page)
      const deadline = Date.now() + 25_000
      while (domInfo.samples.length === 0 && capturedUrls.size === 0 && Date.now() < deadline) {
        signal.throwIfAborted()
        await new Promise(resolve => setTimeout(resolve, 400))
        domInfo = await this.inspectDomTiles(page)
      }

      for (const sample of domInfo.urlSamples) {
        const parsed = parseTileUrl(sample.url)
        if (parsed && !capturedUrls.has(sample.url)) {
          capturedUrls.set(sample.url, parsed)
        }
      }

      if (capturedUrls.size === 0) {
        throw new Error('未能从页面中检测到任何地图图格 URL')
      }

      const allParsed = [...capturedUrls.values()]
      const baseCandidates = allParsed.filter(p => !p.mapSlug.startsWith('overlay-'))
      const overlayCandidates = allParsed.filter(p => p.mapSlug.startsWith('overlay-'))
      const sortByZoomDesc = (a: ParsedTileUrl, b: ParsedTileUrl) => b.zoom - a.zoom
      const template = (baseCandidates.sort(sortByZoomDesc)[0] ?? allParsed.sort(sortByZoomDesc)[0])!
      const overlayTemplate = overlayCandidates.sort(sortByZoomDesc)[0]

      const baseSamples = domInfo.samples.filter(s => !s.isOverlay && s.zoom === template.zoom)
      const axisSamples = baseSamples.length > 0 ? baseSamples : domInfo.samples
      const axisOrder = inferAxisOrder(axisSamples)
      const cookieHeader = (await context.cookies(this.targetUrl))
        .map(cookie => `${cookie.name}=${cookie.value}`)
        .join('; ')

      let fetchedResult
      if (template.isContainerSas) {
        this.jobStatus = 'downloading'
        fetchedResult = await discoverAndFetchGrid({
          template,
          overlayTemplate,
          axisOrder,
          zoomMode,
          hintCols: domInfo.hintCols,
          hintRows: domInfo.hintRows,
          fetchImpl: this.fetchImpl,
          signal,
          cookieHeader,
          onProgress: (downloaded, total, action) => {
            this.downloaded = downloaded
            this.total = total
            this.action = action
          },
        })
      } else {
        // Fallback: pan viewport to trigger loading all tile URLs
        this.action = '未检测到容器 SAS，正在滚动视口收集图格…'
        await this.panViewportToCollectTiles(page, capturedUrls, signal)
        this.jobStatus = 'downloading'
        const entries = [...capturedUrls.entries()].map(([url, parsed]) => ({ url, parsed }))
        fetchedResult = await fetchSpecificTileUrls({
          entries,
          axisOrder,
          fetchImpl: this.fetchImpl,
          signal,
          cookieHeader,
          onProgress: (downloaded, total, action) => {
            this.downloaded = downloaded
            this.total = total
            this.action = action
          },
        })
      }

      signal.throwIfAborted()

      // Release browser early before disk commit
      await Promise.allSettled(pendingBoothReads)
      await browser.close().catch(() => {})
      browser = undefined

      let booths = parseBoothPositions(boothPositionPayload, fetchedResult.zoom, this.mapId)
      if (booths.length === 0 && domInfo.booths.length > 0) {
        const scaleFactor = template.zoom > 0 ? fetchedResult.zoom / template.zoom : 1
        booths = domInfo.booths.map(booth => ({
          ...booth,
          x: Math.round(booth.x * scaleFactor),
          y: Math.round(booth.y * scaleFactor),
          width: Math.round(booth.width * scaleFactor),
          height: Math.round(booth.height * scaleFactor),
        }))
      }

      const originTile = fetchedResult.tiles.find(t => t.col === 0 && t.row === 0) ?? fetchedResult.tiles[0]!
      const { stepX, stepY } = inferTileStep(axisSamples, axisOrder, originTile.width, originTile.height)
      const matchedContentSize = fetchedResult.zoom === template.zoom
      const manifest = assembleManifest({
        mapId: this.mapId,
        sourceUrl: this.targetUrl,
        edition: template.edition,
        zoom: fetchedResult.zoom,
        availableZooms: fetchedResult.availableZooms,
        tiles: fetchedResult.tiles,
        booths,
        tileStepX: stepX,
        tileStepY: stepY,
        ...(matchedContentSize && domInfo.contentWidth > 0 ? { contentWidth: domInfo.contentWidth } : {}),
        ...(matchedContentSize && domInfo.contentHeight > 0 ? { contentHeight: domInfo.contentHeight } : {}),
      })

      // Write to staging directory and swap atomically
      this.action = '正在保存地图文件到本地…'
      await mkdir(this.mapBaseDir, { recursive: true })
      const stagingDir = join(this.mapBaseDir, `.staging-${randomUUID()}`)
      const backupDir = join(this.mapBaseDir, `.backup-${randomUUID()}`)
      try {
        await mkdir(stagingDir, { recursive: true })
        for (const tile of fetchedResult.tiles) {
          await writeFile(join(stagingDir, `${tile.col}-${tile.row}.${tile.ext}`), tile.buffer)
          if (tile.overlayBuffer) {
            await writeFile(
              join(stagingDir, `overlay-${tile.col}-${tile.row}.${tile.overlayExt ?? tile.ext}`),
              tile.overlayBuffer,
            )
          }
        }
        await writeFile(join(stagingDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')

        const hadPrevious = existsSync(this.mapDir)
        if (hadPrevious) {
          await rename(this.mapDir, backupDir)
        }
        try {
          await rename(stagingDir, this.mapDir)
        } catch (error) {
          if (hadPrevious && existsSync(backupDir)) {
            await rename(backupDir, this.mapDir).catch(() => {})
          }
          throw error
        }
        if (hadPrevious && existsSync(backupDir)) {
          await rm(backupDir, { recursive: true, force: true }).catch(() => {})
        }
      } catch (error) {
        await rm(stagingDir, { recursive: true, force: true }).catch(() => {})
        throw error
      }

      this.manifestCache = manifest
      this.downloaded = manifest.tileCount
      this.total = manifest.tileCount
      this.jobStatus = 'completed'
      this.error = null
      const overlayLabel = manifest.hasOverlay ? '（含编号叠加层）' : ''
      const boothText = manifest.boothCount > 0 ? `、${manifest.boothCount} 个摊位编号` : ''
      this.action = `采集完成：缩放 ${manifest.zoom}%${overlayLabel}，共 ${manifest.tileCount} 个图格${boothText}（${manifest.cols}×${manifest.rows}，${manifest.totalWidth}×${manifest.totalHeight}px）`
    } finally {
      signal.removeEventListener('abort', onAbort)
      if (browser) {
        await browser.close().catch(() => {})
      }
    }
  }

  private async dismissCookieBanner(page: Page): Promise<void> {
    try {
      const overlay = page.locator('.cookie_grayL').first()
      if (await overlay.count() === 0 || !await overlay.isVisible().catch(() => false)) return
      const acceptButton = page.locator(
        '.cookie_box button, .cookie_box a, .cookie_area button, .cookie_area a, [class*="cookie"] button, [class*="cookie"] input[type="button"], [id*="cookie"] button',
      ).filter({ hasText: /同意|許可|Accept|OK|閉じる/i }).first()
      if (await acceptButton.count() > 0 && await acceptButton.isVisible().catch(() => false)) {
        await acceptButton.click({ timeout: 3_000 })
        await new Promise(resolve => setTimeout(resolve, 300))
        return
      }
      // Fallback: click any visible button inside a cookie dialog container
      const anyCookieBtn = page.locator(
        '.cookie_box button, .cookie_area button, [class*="cookie"] button, [class*="cookie"] input[type="button"], [id*="cookie"] button',
      ).first()
      if (await anyCookieBtn.count() > 0 && await anyCookieBtn.isVisible().catch(() => false)) {
        await anyCookieBtn.click({ timeout: 3_000 })
        await new Promise(resolve => setTimeout(resolve, 300))
      }
    } catch {
      // Best-effort dismissal; proceed to form submission
    }
  }

  private async performLogin(page: Page, username: string, password: string, signal: AbortSignal): Promise<void> {
    await this.dismissCookieBanner(page)

    const usernameSelectors = [
      'input[name="Username"]',
      'input[name="UserName"]',
      'input[name="Email"]',
      'input[name="email"]',
      'input[name="username"]',
      'input[type="email"]',
      'input[type="text"]',
    ]
    let filledUser = false
    for (const selector of usernameSelectors) {
      const locator = page.locator(selector).first()
      if (await locator.count() > 0 && await locator.isVisible().catch(() => false)) {
        await locator.fill(username)
        filledUser = true
        break
      }
    }
    if (!filledUser) {
      throw new Error('无法在登录页面找到账号输入框')
    }

    const passwordInput = page.locator('input[type="password"]').first()
    if (await passwordInput.count() === 0) {
      throw new Error('无法在登录页面找到密码输入框')
    }
    await passwordInput.fill(password)

    signal.throwIfAborted()
    await this.dismissCookieBanner(page)
    const submitButton = page.locator('#loginbtn, button[type="submit"], input[type="submit"], form button').first()
    const navigationPromise = page.waitForLoadState('domcontentloaded', { timeout: 30_000 }).catch(() => {})
    if (await submitButton.count() > 0) {
      try {
        await submitButton.click({ force: true, timeout: 15_000 })
      } catch {
        await passwordInput.press('Enter')
      }
    } else {
      await passwordInput.press('Enter')
    }
    await navigationPromise

    // Wait briefly for possible redirect chain off login page
    const deadline = Date.now() + 20_000
    while (Date.now() < deadline) {
      signal.throwIfAborted()
      const html = await page.content()
      if (!isLoginPage(page.url(), html)) return
      const lower = html.toLowerCase()
      if (
        lower.includes('recaptcha') ||
        lower.includes('hcaptcha') ||
        lower.includes('turnstile') ||
        lower.includes('two-factor') ||
        lower.includes('2fa') ||
        lower.includes('二段階認証') ||
        lower.includes('認証コード')
      ) {
        throw new Error('检测到验证码或二次验证，请先前往 /crawler 的远程登录窗口手动完成登录后，再点击“使用已保存会话爬取”')
      }
      await new Promise(resolve => setTimeout(resolve, 400))
    }
  }

  private async zoomToMaximum(page: Page, signal: AbortSignal): Promise<void> {
    try {
      for (let i = 0; i < 5; i++) {
        signal.throwIfAborted()
        const plusButton = page.locator('.boothmap-controller-plus').first()
        if (await plusButton.count() === 0) break
        const cls = (await plusButton.getAttribute?.('class').catch(() => null)) ?? ''
        if (cls.includes('disabled')) break
        await plusButton.click({ timeout: 3_000 })
        await new Promise(resolve => setTimeout(resolve, 600))
      }
    } catch {
      // Best-effort zoom; fall back to container SAS probing
    }
  }

  private async inspectDomTiles(page: Page): Promise<{
    samples: Array<TileSample & { isOverlay: boolean; zoom: number }>
    urlSamples: Array<{ url: string }>
    booths: CorporateMapBoothLabel[]
    hintCols: number
    hintRows: number
    contentWidth: number
    contentHeight: number
  }> {
    const raw = await page.evaluate(() => {
      const viewport = document.querySelector('#boothmap-container .boothmap-viewport')
        ?? document.querySelector('.boothmap-viewport')
      const items: Array<{ bg: string; left: number; top: number; width: number; height: number }> = []
      const booths: Array<{ id: string; label: string; x: number; y: number; width: number; height: number }> = []
      let hintWidth = 0
      let hintHeight = 0
      if (viewport) {
        const inner = (viewport.querySelector('.boothmap-tiles') ?? viewport.firstElementChild) as HTMLElement | null
        if (inner) {
          hintWidth = Number.parseFloat(inner.style.width || '0') || inner.scrollWidth || inner.offsetWidth || 0
          hintHeight = Number.parseFloat(inner.style.height || '0') || inner.scrollHeight || inner.offsetHeight || 0
        }
        const tileNodes = viewport.querySelectorAll('div > div')
        for (const node of tileNodes) {
          const el = node as HTMLElement
          const style = window.getComputedStyle(el)
          const bg = el.style.backgroundImage || style.backgroundImage || ''
          if (!bg || bg === 'none' || !bg.includes('url(')) continue
          const left = Number.parseFloat(el.style.left || style.left || '0') || 0
          const top = Number.parseFloat(el.style.top || style.top || '0') || 0
          const width = el.offsetWidth || Number.parseFloat(style.width || '0') || 0
          const height = el.offsetHeight || Number.parseFloat(style.height || '0') || 0
          items.push({ bg, left, top, width, height })
        }
        const seenIds = new Set<string>()
        for (const node of viewport.querySelectorAll('.boothmap-clickable-area[id]')) {
          const el = node as HTMLElement
          const id = el.id.trim()
          if (!id || seenIds.has(id)) continue
          const span = el.querySelector('span')
          const label = (span?.textContent ?? el.textContent ?? '').trim()
          if (!label) continue
          const style = window.getComputedStyle(el)
          const x = Number.parseFloat(el.style.left || style.left || '0') || 0
          const y = Number.parseFloat(el.style.top || style.top || '0') || 0
          const width = Number.parseFloat(el.style.width || style.width || '0') || el.offsetWidth || 0
          const height = Number.parseFloat(el.style.height || style.height || '0') || el.offsetHeight || 0
          if (width <= 0 || height <= 0) continue
          seenIds.add(id)
          booths.push({ id, label, x, y, width, height })
        }
      }
      return { items, booths, hintWidth, hintHeight }
    })

    const samples: Array<TileSample & { isOverlay: boolean; zoom: number }> = []
    const urlSamples: Array<{ url: string }> = []
    let tileWidth = 0
    let tileHeight = 0
    for (const item of raw.items) {
      const extracted = extractCssBackgroundUrl(item.bg)
      if (!extracted) continue
      const parsed = parseTileUrl(extracted)
      if (!parsed) continue
      urlSamples.push({ url: extracted })
      samples.push({
        coordA: parsed.coordA,
        coordB: parsed.coordB,
        left: item.left,
        top: item.top,
        isOverlay: parsed.mapSlug.startsWith('overlay-'),
        zoom: parsed.zoom,
      })
      if (item.width > tileWidth) tileWidth = item.width
      if (item.height > tileHeight) tileHeight = item.height
    }

    const stepX = tileWidth === 513 ? 512 : tileWidth
    const stepY = tileHeight === 513 ? 512 : tileHeight
    const hintCols = stepX > 0 && raw.hintWidth > 0 ? Math.min(Math.ceil(raw.hintWidth / stepX), 64) : 0
    const hintRows = stepY > 0 && raw.hintHeight > 0 ? Math.min(Math.ceil(raw.hintHeight / stepY), 64) : 0

    return {
      samples,
      urlSamples,
      booths: Array.isArray(raw.booths) ? raw.booths : [],
      hintCols,
      hintRows,
      contentWidth: Math.round(raw.hintWidth),
      contentHeight: Math.round(raw.hintHeight),
    }
  }

  private async panViewportToCollectTiles(
    page: Page,
    capturedUrls: Map<string, ParsedTileUrl>,
    signal: AbortSignal,
  ): Promise<void> {
    const box = await page.locator('#boothmap-container .boothmap-viewport, .boothmap-viewport').first().boundingBox()
    if (!box) return
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    const step = 400
    for (let dx = -3; dx <= 3; dx++) {
      for (let dy = -3; dy <= 3; dy++) {
        signal.throwIfAborted()
        await page.mouse.move(cx, cy)
        await page.mouse.down()
        await page.mouse.move(cx + dx * step * 0.25, cy + dy * step * 0.25, { steps: 3 })
        await page.mouse.up()
        await new Promise(resolve => setTimeout(resolve, 250))
        const info = await this.inspectDomTiles(page)
        for (const sample of info.urlSamples) {
          const parsed = parseTileUrl(sample.url)
          if (parsed && !capturedUrls.has(sample.url)) capturedUrls.set(sample.url, parsed)
        }
      }
    }
  }
}
