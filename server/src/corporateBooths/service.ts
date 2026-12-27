import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import { catalogOrigin, isLoginPage, LoginRequiredError } from '../crawler/parser.js'
import { saveCorporateBoothImage } from './images.js'
import { corporateSyllabaryUrl, parseCorporateDetail, parseCorporateSyllabary } from './parser.js'
import type {
  CorporateBoothCrawlStatus,
  CorporateBoothFavorite,
  CorporateBoothFavoritePatch,
  CorporateBoothJobStatus,
  CorporateBoothRecord,
  CorporateBoothRepository,
  CrawlCorporateBoothsRequest,
} from './types.js'

const IMAGE_FILE_PATTERN = /^\d+\.(?:png|jpe?g|gif|webp)$/i

export class CorporateBoothConflictError extends Error {}
export class CorporateBoothValidationError extends Error {}

export interface CorporateBoothServiceOptions {
  fetchImpl?: typeof fetch
  launchBrowser?: () => Promise<Browser>
  concurrency?: number
}

interface SavedCookieEntry {
  name: string
  value: string
  domain?: string
}

async function readSavedCookieHeader(sessionFile: string): Promise<string> {
  const raw = await readFile(sessionFile, 'utf8')
  const parsed = JSON.parse(raw) as { cookies?: SavedCookieEntry[] }
  if (!Array.isArray(parsed.cookies)) return ''
  return parsed.cookies
    .filter(c => {
      if (!c.name || typeof c.value !== 'string') return false
      if (!c.domain) return true
      const domain = c.domain.toLowerCase().replace(/^\./, '')
      return domain === 'circle.ms' || domain.endsWith('.circle.ms')
    })
    .map(c => `${c.name}=${c.value}`)
    .join('; ')
}

export class CorporateBoothCrawlerService {
  private readonly repository: CorporateBoothRepository
  private readonly mediaRoot: string
  private readonly stateDir: string
  private readonly fetchImpl: typeof fetch
  private readonly launchBrowser: () => Promise<Browser>
  private readonly concurrency: number

  private jobStatus: CorporateBoothJobStatus = 'idle'
  private action = '等待开始'
  private total = 0
  private processed = 0
  private succeeded = 0
  private failed = 0
  private error: string | null = null
  private errors: Array<{ id: string; message: string }> = []
  private running: Promise<void> | undefined
  private controller: AbortController | undefined

  constructor(
    repository: CorporateBoothRepository,
    mediaRoot: string,
    stateDir: string,
    options: CorporateBoothServiceOptions = {},
  ) {
    this.repository = repository
    this.mediaRoot = mediaRoot
    this.stateDir = stateDir
    this.fetchImpl = options.fetchImpl ?? fetch
    this.launchBrowser = options.launchBrowser ?? (() => chromium.launch({ headless: true }))
    this.concurrency = options.concurrency ?? 5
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

  imageFilePath(filename: string): string | null {
    if (!IMAGE_FILE_PATTERN.test(filename)) return null
    return join(this.mediaRoot, 'corporate-booths', filename)
  }

  async list(eventId?: string): Promise<CorporateBoothRecord[]> {
    return this.repository.list(eventId)
  }

  async findById(id: string): Promise<CorporateBoothRecord | null> {
    return this.repository.findById(id)
  }

  async listFavorites(userId: string): Promise<CorporateBoothFavorite[]> {
    return this.repository.listFavorites(userId)
  }

  async getFavorite(id: string, userId: string): Promise<{ colour: string | null; memo: string } | null> {
    return this.repository.getFavorite(id, userId)
  }

  async editFavorite(
    id: string,
    userId: string,
    patch: CorporateBoothFavoritePatch,
  ): Promise<{ boothId: string; colour: string | null; memo: string }> {
    return this.repository.editFavorite(id, userId, patch)
  }

  async status(): Promise<CorporateBoothCrawlStatus> {
    let storedCount = 0
    try {
      storedCount = (await this.repository.list()).length
    } catch {
      storedCount = 0
    }
    return {
      status: this.jobStatus,
      action: this.action,
      total: this.total,
      processed: this.processed,
      succeeded: this.succeeded,
      failed: this.failed,
      error: this.error,
      errors: this.errors.slice(-10),
      hasSavedSession: Boolean(this.savedSessionPath),
      storedCount,
    }
  }

  async startCrawl(request: CrawlCorporateBoothsRequest): Promise<void> {
    if (this.running) {
      throw new CorporateBoothConflictError('企业摊位数据采集任务正在运行中')
    }
    const username = typeof request.username === 'string' ? request.username.trim() : ''
    const password = typeof request.password === 'string' ? request.password : ''
    const useSavedSession = request.useSavedSession === true

    if (!useSavedSession && (!username || !password)) {
      if (this.savedSessionPath) {
        // Allow empty credentials when a saved session exists
      } else {
        throw new CorporateBoothValidationError('请输入 Circle.ms 账号和密码，或先登录保存会话')
      }
    }
    if (useSavedSession && !this.savedSessionPath) {
      throw new CorporateBoothValidationError('未找到已保存的登录会话，请先输入账号和密码登录')
    }

    this.jobStatus = 'logging_in'
    this.action = '正在准备 Circle.ms 登录会话…'
    this.total = 0
    this.processed = 0
    this.succeeded = 0
    this.failed = 0
    this.error = null
    this.errors = []

    const controller = new AbortController()
    this.controller = controller

    this.running = this.executeCrawl({
      username,
      password,
      useSavedSession: useSavedSession || (!username && !password),
      signal: controller.signal,
    }).catch((error: unknown) => {
      if (controller.signal.aborted) {
        this.jobStatus = 'failed'
        this.action = '已停止采集'
        this.error = '任务已手动停止'
      } else {
        const message = error instanceof Error ? error.message : String(error)
        console.error('Corporate booth crawl failed:', message)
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
      throw new CorporateBoothConflictError('当前没有正在运行的企业摊位采集任务')
    }
    this.action = '正在停止…'
    this.controller.abort(new Error('用户停止采集'))
  }

  async close(): Promise<void> {
    if (this.controller) {
      this.controller.abort(new Error('Server shutting down'))
    }
    if (this.running) {
      await this.running.catch(() => {})
    }
  }

  private async fetchText(url: string, cookieHeader: string, signal: AbortSignal): Promise<string> {
    for (let attempt = 0; attempt <= 1; attempt++) {
      signal.throwIfAborted()
      const response = await this.fetchImpl(url, {
        redirect: 'follow',
        headers: {
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
          Referer: corporateSyllabaryUrl,
        },
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      })
      if ([401, 403].includes(response.status)) {
        await response.body?.cancel()
        throw new LoginRequiredError()
      }
      if (response.status >= 500 && attempt === 0) {
        await response.body?.cancel()
        continue
      }
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error(`HTTP ${response.status}`)
      }
      const html = await response.text()
      if (isLoginPage(response.url || url, html)) {
        throw new LoginRequiredError()
      }
      return html
    }
    throw new Error('请求重试失败')
  }

  private async ensureCookieHeader(
    username: string,
    password: string,
    useSavedSession: boolean,
    signal: AbortSignal,
  ): Promise<string> {
    if (useSavedSession && this.savedSessionPath) {
      const cookies = await readSavedCookieHeader(this.savedSessionPath)
      if (cookies) return cookies
    }
    if (!username || !password) {
      throw new Error('已保存的会话无效，请输入 Circle.ms 账号和密码重新登录')
    }
    return this.loginViaBrowser(username, password, signal)
  }

  private async loginViaBrowser(username: string, password: string, signal: AbortSignal): Promise<string> {
    await mkdir(this.stateDir, { recursive: true, mode: 0o700 })
    let browser: Browser | undefined
    const onAbort = () => {
      if (browser) void browser.close().catch(() => {})
    }
    signal.addEventListener('abort', onAbort, { once: true })
    try {
      browser = await this.launchBrowser()
      signal.throwIfAborted()
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      const page = await context.newPage()
      await page.goto(corporateSyllabaryUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 })
      if (isLoginPage(page.url(), await page.content())) {
        await this.dismissCookieBanner(page)
        const userInput = page
          .locator('input[name="Username"], input[name="UserName"], input[name="Email"], input[type="email"], input[type="text"]')
          .first()
        await userInput.fill(username)
        const passInput = page.locator('input[type="password"]').first()
        await passInput.fill(password)
        await this.dismissCookieBanner(page)
        const submit = page.locator('#loginbtn, button[type="submit"], input[type="submit"], form button').first()
        const navPromise = page.waitForLoadState('domcontentloaded', { timeout: 30_000 }).catch(() => {})
        await submit.click({ force: true, timeout: 15_000 }).catch(() => passInput.press('Enter'))
        await navPromise

        const deadline = Date.now() + 20_000
        while (Date.now() < deadline) {
          signal.throwIfAborted()
          if (!isLoginPage(page.url(), await page.content())) break
          await new Promise(resolve => setTimeout(resolve, 400))
        }
        if (isLoginPage(page.url(), await page.content())) {
          throw new Error('登录未成功，请检查账号密码或前往 /crawler 远程登录')
        }
      }
      const tempPath = `${this.primarySessionFile}.${randomUUID()}.tmp`
      await context.storageState({ path: tempPath })
      await chmod(tempPath, 0o600)
      await rename(tempPath, this.primarySessionFile)
      const cookies = await context.cookies(catalogOrigin)
      return cookies.map(c => `${c.name}=${c.value}`).join('; ')
    } finally {
      signal.removeEventListener('abort', onAbort)
      if (browser) await browser.close().catch(() => {})
    }
  }

  private async dismissCookieBanner(page: Page): Promise<void> {
    try {
      const overlay = page.locator('.cookie_grayL').first()
      if (await overlay.count() === 0 || !await overlay.isVisible().catch(() => false)) return
      const acceptButton = page
        .locator('.cookie_box button, .cookie_box a, .cookie_area button, [class*="cookie"] button, [id*="cookie"] button')
        .filter({ hasText: /同意|許可|Accept|OK|閉じる/i })
        .first()
      if (await acceptButton.count() > 0 && await acceptButton.isVisible().catch(() => false)) {
        await acceptButton.click({ timeout: 3_000 })
        await new Promise(resolve => setTimeout(resolve, 300))
      }
    } catch {
      // Best-effort dismissal
    }
  }

  private async executeCrawl(params: {
    username: string
    password: string
    useSavedSession: boolean
    signal: AbortSignal
  }): Promise<void> {
    const { username, password, useSavedSession, signal } = params
    let cookieHeader = await this.ensureCookieHeader(username, password, useSavedSession, signal)

    this.jobStatus = 'listing'
    this.action = `正在读取企业五十音列表 ${corporateSyllabaryUrl}…`
    let listHtml: string
    try {
      listHtml = await this.fetchText(corporateSyllabaryUrl, cookieHeader, signal)
    } catch (error) {
      if (error instanceof LoginRequiredError && username && password) {
        cookieHeader = await this.loginViaBrowser(username, password, signal)
        listHtml = await this.fetchText(corporateSyllabaryUrl, cookieHeader, signal)
      } else {
        throw error
      }
    }

    const ids = parseCorporateSyllabary(listHtml, corporateSyllabaryUrl)
    this.total = ids.length
    this.jobStatus = 'details'
    this.action = `已发现 ${ids.length} 个企业摊位，正在读取详情与图片…`

    const collected: CorporateBoothRecord[] = []
    let nextIndex = 0
    const workerCount = Math.min(this.concurrency, ids.length)

    const workers = Array.from({ length: workerCount }, async () => {
      while (true) {
        signal.throwIfAborted()
        const idx = nextIndex++
        if (idx >= ids.length) return
        const id = ids[idx]!
        try {
          const detailUrl = `${catalogOrigin}/Booth/${id}`
          const html = await this.fetchText(detailUrl, cookieHeader, signal)
          const { booth, imageUrl } = parseCorporateDetail(html, id)
          if (imageUrl) {
            try {
              booth.image = await saveCorporateBoothImage(
                id,
                imageUrl,
                this.mediaRoot,
                cookieHeader,
                signal,
                this.fetchImpl,
              )
            } catch (imgError) {
              if (imgError instanceof LoginRequiredError) throw imgError
              console.warn(`Corporate booth ${id} image download failed:`, imgError instanceof Error ? imgError.message : imgError)
            }
          }
          collected.push(booth)
          this.succeeded++
        } catch (error) {
          if (error instanceof LoginRequiredError) throw error
          if (signal.aborted) throw error
          const message = error instanceof Error ? error.message : String(error)
          this.failed++
          this.errors.push({ id, message })
          console.error(`Corporate booth ${id} failed:`, message)
        } finally {
          this.processed++
          this.action = `正在读取企业摊位详情：${this.processed}/${this.total}（成功 ${this.succeeded}，失败 ${this.failed}）`
        }
      }
    })

    await Promise.all(workers)
    signal.throwIfAborted()

    if (collected.length === 0) {
      throw new Error('未能成功读取任何企业摊位详情')
    }

    this.jobStatus = 'saving'
    this.action = `正在自动更新数据库（共 ${collected.length} 条记录）…`
    const savedCount = await this.repository.syncAll(collected)

    this.jobStatus = 'completed'
    this.error = null
    this.action = this.failed > 0
      ? `采集完成并已更新数据库：成功 ${savedCount} 条，失败 ${this.failed} 条`
      : `采集完成并已自动更新数据库：共 ${savedCount} 个企业摊位`
  }
}
