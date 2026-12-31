import { AsyncLocalStorage } from 'node:async_hooks'
import { Rettiwt } from 'rettiwt-api'
import { Dispatcher, getGlobalDispatcher, ProxyAgent, setGlobalDispatcher } from 'undici'
import { imageExtension } from '../../crawler/images.js'
import { recordActivityError, recordUpstream } from '../../activity.js'
import { readErrorResponseBody } from '../../errorFormat.js'
import { AutoProxy } from '../proxy.js'
import { roundUpCreditsToThousand } from '../../globalSettings.js'
import type { GlobalSettings, GlobalSettingsStore } from '../../globalSettings.js'
import { isTwitterAdmin, TwitterAccountUnavailableError, TwitterQuotaError } from './accounts.js'
import type { TwitterAccountPool } from './accounts.js'
import type { TwitterApiIoLogStore, TwitterApiIoMetrics, TwitterApiIoMetricsRange } from './apiIoLogs.js'
import { aggregateTwitterApiIoMetrics } from './apiIoLogs.js'
import { tweetApiAccountError, TwitterAccessError, TwitterTargetAccountError } from './errors.js'
import { UserMediaCrawler } from './mediaCrawler.js'
import type { CrawlUserMediaOptions, CrawlUserMediaOutcome, CrawlUserMediaResult } from './mediaCrawler.js'

export interface TwitterMediaTweet {
  id: string
  createdAt: string
  tweetBy: { id: string }
  retweetedTweet?: unknown
  raw: { legacy?: { extended_entities?: { media: { id_str: string; media_url_https: string; type?: string }[] } } }
}

export interface RettiwtClient {
  details(username: string): Promise<{ id: string; followingsCount?: number } | undefined>
  media(id: string, count: number, cursor?: string): Promise<{ list: TwitterMediaTweet[]; next: string }>
  following?(id: string, count: number, cursor?: string): Promise<{ list: { id: string; userName: string }[]; next: string }>
}

export interface TwitterApiIoMedia {
  id?: string | number
  id_str?: string
  media_url_https?: string
  type?: string
}

export interface TwitterApiIoTweet {
  id: string
  text: string
  createdAt: string
  isReply?: boolean
  isRetweet?: boolean
  inReplyToId?: string | null
  retweeted_tweet?: unknown
  author?: { id?: string; userName?: string } | null
  extendedEntities?: { media?: TwitterApiIoMedia[] | null } | null
  entities?: { media?: TwitterApiIoMedia[] | null } | null
}

export interface TwitterApiIoSearchOptions {
  query: string
  summary: string
  queryType?: 'Latest' | 'Top'
  maxPages?: number
  maxTweets?: number
  stopWhen?: (collected: TwitterApiIoTweet[]) => boolean
}

export interface TwitterApiIoCreditStatus {
  provider?: 'tweetapi' | 'twitterapi-io'
  configured: boolean
  credits: number | null
  maxCredits: number | null
  updatedAt: string | null
  periodEnd?: string | null
  usedUnits?: number | null
}

export interface TwitterToolkitOptions {
  apiKey?: string | undefined
  proxyUrl?: string | undefined
  accounts?: TwitterAccountPool | undefined
  twitterApiIoKey?: string | undefined
  tweetApiKey?: string | undefined
  getXApiKey?: string | undefined
  mediaMinIntervalMs?: number | undefined
  apiIoMinIntervalMs?: number | undefined
  globalSettings?: GlobalSettingsStore | undefined
  apiIoLogs?: TwitterApiIoLogStore | undefined
  now?: (() => Date) | undefined
}

const TWITTERAPI_IO_BASE = 'https://api.twitterapi.io'
const TWEETAPI_BASE = 'https://api.tweetapi.com'
const TWEETAPI_STATUS_REFRESH_MS = 30_000
const DEFAULT_FREE_API_IO_INTERVAL_MS = 5_500
const DEFAULT_PAID_API_IO_INTERVAL_MS = 250
const DEFAULT_API_IO_RETRY_DELAY_MS = 1_500

function waitWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function errorRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined
}

export function normalizeTwitterApiKey(apiKey: string): string {
  // Rettiwt's cookie parser treats whitespace after ";" as part of the cookie name.
  const cookies = Buffer.from(apiKey, 'base64').toString('ascii').split(';').map(cookie => cookie.trim()).filter(Boolean)
  return Buffer.from(`${cookies.join(';')};`, 'ascii').toString('base64')
}

const requestProxy = new AsyncLocalStorage<ProxyAgent>()
let scopedDispatcher: Dispatcher | undefined
function withProxy<T>(proxy: ProxyAgent | undefined, request: () => Promise<T>): Promise<T> {
  if (!proxy) return request()
  if (getGlobalDispatcher() !== scopedDispatcher) {
    const fallback = getGlobalDispatcher()
    // Rettiwt's transaction dependency uses native fetch, outside its configured HTTP client.
    scopedDispatcher = new class extends Dispatcher {
      dispatch(options: Dispatcher.DispatchOptions, handler: Dispatcher.DispatchHandler) {
        return (requestProxy.getStore() ?? fallback).dispatch(options, handler)
      }
    }()
    setGlobalDispatcher(scopedDispatcher)
  }
  return requestProxy.run(proxy, request)
}

export class TwitterToolkit {
  private readonly autoProxy: AutoProxy
  private readonly client: RettiwtClient | undefined
  readonly accounts: TwitterAccountPool | undefined
  private readonly clients = new Map<string, RettiwtClient>()
  private readonly request: typeof fetch
  private readonly twitterApiIoKey: string | undefined
  private readonly tweetApiKey: string | undefined
  private readonly mediaMinIntervalMs: number | undefined
  private readonly fixedApiIoIntervalMs: number | undefined
  private paidTier = false
  private readonly globalSettings: GlobalSettingsStore | undefined
  private readonly apiIoLogs: TwitterApiIoLogStore | undefined
  private readonly now: () => Date
  private readonly mediaCrawler: UserMediaCrawler
  private tweetApiPlanMeta: { periodEnd: string | null; usedUnits: number | null; requestLimit: number | null } = {
    periodEnd: null,
    usedUnits: null,
    requestLimit: null,
  }
  private searchQueue: Promise<void> = Promise.resolve()
  private nextApiIoSearchAt = 0

  constructor(
    options: TwitterToolkitOptions = {},
    client?: RettiwtClient,
    request: typeof fetch = fetch,
  ) {
    this.autoProxy = new AutoProxy('Twitter', options.proxyUrl, 'TWITTER_PROXY_URL')
    this.request = (input, init = {}) => this.autoProxy.fetch(request, input, init, init.signal ?? undefined, 60_000)
    this.accounts = options.accounts
    this.twitterApiIoKey = options.twitterApiIoKey?.trim() || undefined
    this.tweetApiKey = options.tweetApiKey?.trim() || undefined
    this.mediaMinIntervalMs = options.mediaMinIntervalMs
    this.fixedApiIoIntervalMs = options.apiIoMinIntervalMs
    this.globalSettings = options.globalSettings
    this.apiIoLogs = options.apiIoLogs
    this.now = options.now ?? (() => new Date())
    this.mediaCrawler = new UserMediaCrawler({
      tweetApiKey: options.tweetApiKey,
      getXApiKey: options.getXApiKey,
      minIntervalMs: options.mediaMinIntervalMs,
      fetchOptions: (signal, headers) => this.fetchOptions(signal, headers),
      request: this.request,
      onComplete: outcome => this.recordMediaCrawlOutcome(outcome),
    })
    const makeClient = (key: string): RettiwtClient => {
      const rettiwt = new Rettiwt({
        apiKey: normalizeTwitterApiKey(key), timeout: 60_000, logging: false, proxy: this.autoProxy.activeProxyUrl ?? null,
        errorHandler: { handle(error: unknown) { throw error } },
      })
      return {
        details: name => { recordUpstream('twitter', '查询用户'); return rettiwt.user.details(name) },
        media: (id, count, cursor) => { recordUpstream('twitter', '查询媒体'); return rettiwt.user.media(id, count, cursor) },
        following: (id, count, cursor) => { recordUpstream('twitter', '查询关注'); return rettiwt.user.following(id, count, cursor) },
      }
    }
    this.client = client ?? (options.apiKey ? makeClient(options.apiKey) : undefined)
    if (this.accounts) this.getClient = key => {
      let existing = this.clients.get(key)
      if (!existing) {
        existing = makeClient(key)
        if (this.clients.size >= 3) {
          const oldest = this.clients.keys().next().value
          if (oldest !== undefined) this.clients.delete(oldest)
        }
        this.clients.set(key, existing)
      }
      return existing
    }
  }

  private getClient: (key: string) => RettiwtClient = () => { throw new Error('Twitter account pool is not configured') }

  private async runRettiwt<T>(signal: AbortSignal, call: (client: RettiwtClient) => Promise<T>): Promise<T> {
    signal.throwIfAborted()
    if (!this.client && !this.accounts) throw new TwitterAccessError('Twitter 采集需要配置 TWITTER_API_KEY（Rettiwt 用户认证密钥）')
    try {
      const result = await withProxy(this.autoProxy.proxyAgent, () => this.accounts
        ? this.accounts.run(key => call(this.getClient(key)))
        : call(this.client!))
      signal.throwIfAborted()
      return result
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof TwitterQuotaError) throw error
      const details = errorRecord(error)
      const response = errorRecord(details?.response)
      const status = Number(response?.status ?? details?.status)
      const rawError = {
        ...(error instanceof Error ? { name: error.name, message: error.message } : {}),
        ...(details?.code !== undefined ? { code: details.code } : {}),
        ...(Number.isFinite(status) ? { status } : {}),
        ...(response ? {
          response: {
            ...(response.status !== undefined ? { status: response.status } : {}),
            ...(response.statusText !== undefined ? { statusText: response.statusText } : {}),
            ...(response.data !== undefined ? { data: response.data } : {}),
          },
        } : {}),
        ...(details?.data !== undefined ? { data: details.data } : {}),
        ...(details?.errors !== undefined ? { errors: details.errors } : {}),
        ...(details?.cause !== undefined ? { cause: details.cause } : {}),
      }
      recordActivityError(error, Object.keys(rawError).length ? rawError : error)
      if (this.accounts && !isTwitterAdmin()) {
        console.warn(`Twitter upstream request failed${Number.isInteger(status) && status >= 100 && status <= 599 ? ` (HTTP ${status})` : ''}`)
        throw new TwitterAccessError('Twitter 服务暂不可用，请稍后重试')
      }
      if (error instanceof TwitterAccountUnavailableError) throw new TwitterAccessError(error.message)
      if (status === 401) throw new TwitterAccessError('Twitter 认证被拒绝（HTTP 401），请检查 TWITTER_API_KEY 的 Cookie 格式、登录会话及 Rettiwt 接口兼容性')
      if (status === 403) throw new TwitterAccessError('Twitter 访问被拒绝（HTTP 403），请检查账号权限和访问限制')
      if (status === 429) throw new TwitterAccessError('Twitter 请求受到限流（HTTP 429），请稍后重试')
      const code = details?.code ?? errorRecord(details?.cause)?.code
      if (typeof code === 'string' && ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNABORTED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(code)) {
        throw new Error(`Twitter 网络请求失败（${code}），请检查 TWITTER_PROXY_URL；不会继承 Windows 系统代理或 PIXIV_PROXY_URL`)
      }
      if (typeof details?.code === 'string' && ['CLIENT_TRANSACTION_INITIALIZATION_ERROR', 'ONDEMAND_FILE_URL_RESOLUTION_ERROR',
        'KEY_BYTE_INDICES_EXTRACTION_ERROR', 'SITE_VERIFICATION_KEY_NOT_FOUND_ERROR', 'ANIMATION_FRAME_DATA_ERROR'].includes(details.code)) {
        throw new TwitterAccessError('Twitter 请求标识初始化失败，请检查网络及 Rettiwt 与当前 X 接口的兼容性')
      }
      // Rettiwt errors can contain request headers; never propagate their raw object to logs.
      throw new Error(`Twitter API 请求失败${Number.isInteger(status) && status >= 100 && status <= 599 ? `（HTTP ${status}）` : ''}，请检查网络、账号可见性及 Rettiwt 接口兼容性`)
    }
  }

  hasTweetApiSupport() {
    return this.mediaCrawler.hasTweetApi()
  }

  latestPhotos(userId: string, signal: AbortSignal) {
    return this.mediaCrawler.fetchLatestPhotos(userId, signal)
  }

  async tweetApiUserDetails(username: string, signal: AbortSignal): Promise<{ id: string; followingsCount?: number } | undefined> {
    signal.throwIfAborted()
    if (!this.tweetApiKey) throw new TwitterAccessError('解析 Twitter 用户需要配置 TWEET_API_KEY')
    const url = new URL('/tw-v2/user/by-username', TWEETAPI_BASE)
    url.searchParams.set('username', username)
    recordUpstream('twitter', '查询用户(TweetAPI)')
    let response: Response
    try {
      response = await this.request(url, this.fetchOptions(signal, {
        'X-API-Key': this.tweetApiKey,
        Accept: 'application/json',
      }))
    } catch (error) {
      signal.throwIfAborted()
      const details = errorRecord(error)
      const code = details?.code ?? errorRecord(details?.cause)?.code
      const err = typeof code === 'string'
        ? new Error(`TweetAPI 网络请求失败（${code}），请检查网络或 TWITTER_PROXY_URL`)
        : new Error('TweetAPI 网络请求失败，请检查网络连接')
      recordActivityError(err, { provider: 'tweetapi', username, cause: error })
      throw err
    }
    if (!response.ok) {
      const errorBody = await readErrorResponseBody(response)
      const accountError = tweetApiAccountError(response.status, errorBody)
      if (response.status === 404 && !accountError) return undefined
      const isQuotaExhausted = response.status === 429 && typeof errorBody === 'string' && errorBody.includes('QUOTA_EXHAUSTED')
      const err = accountError ? new TwitterTargetAccountError(`TweetAPI 请求失败（HTTP ${response.status}）：${accountError}`)
        : response.status === 401 ? new TwitterAccessError('TweetAPI 认证失败（HTTP 401），请检查 API 密钥')
        : response.status === 402 || isQuotaExhausted ? new TwitterAccessError(`TweetAPI 额度已耗尽（HTTP ${response.status}），请检查账户余额`)
          : response.status === 403 ? new TwitterAccessError('TweetAPI 访问被拒绝（HTTP 403）')
            : response.status === 429 ? new TwitterAccessError('TweetAPI 请求受限流（HTTP 429），请稍后重试')
              : new Error(`TweetAPI 请求失败（HTTP ${response.status}）`)
      recordActivityError(err, { provider: 'tweetapi', status: response.status, username, ...(errorBody ? { body: errorBody } : {}) })
      throw err
    }
    const body = errorRecord(await response.json())
    const data = errorRecord(body?.data) ?? body
    const rawId = data?.id_str ?? data?.id ?? data?.rest_id
    if (typeof rawId !== 'string' && typeof rawId !== 'number') return undefined
    const rawFollowingCount = data?.followingCount ?? data?.following_count ?? data?.friends_count
    const followingsCount = typeof rawFollowingCount === 'number' ? rawFollowingCount : undefined
    return {
      id: String(rawId),
      ...(followingsCount !== undefined ? { followingsCount } : {}),
    }
  }

  async tweetApiUserFollowing(
    userId: string,
    cursor: string | undefined,
    signal: AbortSignal,
  ): Promise<{ list: { id: string; userName: string }[]; next: string }> {
    signal.throwIfAborted()
    if (!this.tweetApiKey) throw new TwitterAccessError('获取 Twitter 关注列表需要配置 TWEET_API_KEY')
    const url = new URL('/tw-v2/user/following', TWEETAPI_BASE)
    url.searchParams.set('userId', userId)
    if (cursor) url.searchParams.set('cursor', cursor)

    const pageIntervalMs = this.mediaMinIntervalMs ?? 100
    if (cursor && pageIntervalMs > 0) await waitWithSignal(pageIntervalMs, signal)

    const maxAttempts = 3
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      signal.throwIfAborted()
      recordUpstream('twitter', '查询关注(TweetAPI)')
      let response: Response
      try {
        response = await this.request(url, this.fetchOptions(signal, {
          'X-API-Key': this.tweetApiKey,
          Accept: 'application/json',
        }))
      } catch (error) {
        signal.throwIfAborted()
        const details = errorRecord(error)
        const code = details?.code ?? errorRecord(details?.cause)?.code
        const err = typeof code === 'string'
          ? new Error(`TweetAPI 网络请求失败（${code}），请检查网络或 TWITTER_PROXY_URL`)
          : new Error('TweetAPI 网络请求失败，请检查网络连接')
        recordActivityError(err, { provider: 'tweetapi', userId, attempt, cause: error })
        throw err
      }
      if (response.ok) {
        const body = errorRecord(await response.json())
        const rawList = Array.isArray(body?.data) ? body.data
          : Array.isArray(body?.users) ? body.users
            : null
        if (!rawList) throw new Error('Twitter 关注列表格式无效')
        const list = rawList.map(entry => {
          const item = errorRecord(entry)
          const rawId = item?.id_str ?? item?.id ?? item?.rest_id
          const rawName = item?.username ?? item?.userName ?? item?.screen_name
          return {
            id: rawId !== undefined && rawId !== null ? String(rawId) : '',
            userName: typeof rawName === 'string' ? rawName : '',
          }
        })
        const pagination = errorRecord(body?.pagination)
        const nextRaw = pagination?.hasMore === false
          ? ''
          : (pagination?.nextCursor ?? body?.nextCursor ?? body?.next_cursor ?? '')
        const next = typeof nextRaw === 'string' ? nextRaw.trim() : ''
        return { list, next }
      }
      const errorBody = await readErrorResponseBody(response)
      const errorText = typeof errorBody === 'string' ? errorBody : JSON.stringify(errorBody ?? '')
      const isQuotaExhausted = response.status === 429 && errorText.includes('QUOTA_EXHAUSTED')
      if (([502, 503, 504].includes(response.status) || (response.status === 429 && !isQuotaExhausted)) && attempt < maxAttempts) {
        const delay = this.mediaMinIntervalMs === 0 ? 0 : 1500 * attempt
        await waitWithSignal(delay, signal)
        continue
      }
      const accountError = tweetApiAccountError(response.status, errorBody)
      const err = accountError ? new TwitterTargetAccountError(`TweetAPI 请求失败（HTTP ${response.status}）：${accountError}`)
        : response.status === 401 ? new TwitterAccessError('TweetAPI 认证失败（HTTP 401），请检查 API 密钥')
        : response.status === 402 || isQuotaExhausted ? new TwitterAccessError(`TweetAPI 额度已耗尽（HTTP ${response.status}），请检查账户余额`)
          : response.status === 403 ? new TwitterAccessError('TweetAPI 访问被拒绝（HTTP 403）')
            : response.status === 429 ? new TwitterAccessError('TweetAPI 请求受限流（HTTP 429），请稍后重试')
              : new Error(`TweetAPI 请求失败（HTTP ${response.status}）`)
      recordActivityError(err, { provider: 'tweetapi', status: response.status, userId, attempt, ...(errorBody ? { body: errorBody } : {}) })
      throw err
    }
    throw new Error('TweetAPI 关注列表获取失败')
  }

  userDetails(username: string, signal: AbortSignal) {
    return this.runRettiwt(signal, client => client.details(username))
  }

  userMedia(id: string, count: number, cursor: string | undefined, signal: AbortSignal) {
    return this.runRettiwt(signal, client => client.media(id, count, cursor))
  }

  userFollowing(id: string, count: number, cursor: string | undefined, signal: AbortSignal) {
    return this.runRettiwt(signal, client => {
      if (!client.following) throw new TwitterAccessError('Twitter 数据源不支持关注列表')
      return client.following(id, count, cursor)
    })
  }

  hasFollowingSupport() {
    return this.hasTweetApiSupport() || !this.client || !!this.client.following
  }

  recordTweetApiOutcome(outcome: Omit<CrawlUserMediaOutcome, 'provider'>): Promise<void> {
    return this.recordMediaCrawlOutcome({ provider: 'tweetapi', ...outcome })
  }

  private fetchOptions(signal: AbortSignal, headers?: Record<string, string>) {
    return {
      signal,
      ...(headers ? { headers } : {}),
    }
  }

  async downloadMedia(url: URL, signal: AbortSignal) {
    const maxAttempts = 3
    const retryableCodes = new Set(['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET'])
    const retryableStatuses = new Set([502, 503, 504])
    const limit = 20 * 1024 * 1024

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      signal.throwIfAborted()
      const options = {
        ...this.fetchOptions(signal),
        redirect: 'manual' as const,
      }
      recordUpstream('twitter', '下载图片')
      try {
        const response = await this.request(url, options)
        if (!response.ok) {
          if (retryableStatuses.has(response.status) && attempt < maxAttempts) {
            await waitWithSignal(400 * attempt, signal)
            continue
          }
          const errorBody = await readErrorResponseBody(response, 4096)
          const err = [401, 403, 429].includes(response.status)
            ? new TwitterAccessError(`Twitter 图片请求失败（HTTP ${response.status}）`)
            : new Error(`Twitter 图片请求失败（HTTP ${response.status}）`)
          recordActivityError(err, {
            status: response.status,
            statusText: response.statusText || undefined,
            url: url.href,
            ...(errorBody !== undefined ? { body: errorBody } : {}),
          })
          throw err
        }
        if (!response.body) throw new Error('Twitter 图片响应为空')
        if (Number(response.headers.get('content-length')) > limit) {
          await response.body.cancel(); throw new Error('Twitter 图片超过 20 MiB')
        }
        let size = 0
        const chunks: Buffer[] = []
        for await (const chunk of response.body) {
          size += chunk.length
          if (size > limit) throw new Error('Twitter 图片超过 20 MiB')
          chunks.push(Buffer.from(chunk))
        }
        const body = Buffer.concat(chunks)
        return { body, extension: imageExtension(body) }
      } catch (error) {
        signal.throwIfAborted()
        const details = errorRecord(error)
        const code = details?.code ?? errorRecord(details?.cause)?.code
        if (typeof code === 'string' && retryableCodes.has(code) && attempt < maxAttempts) {
          await waitWithSignal(400 * attempt, signal)
          continue
        }
        if (typeof code === 'string') {
          const err = new Error(`Twitter 图片下载失败（${code}），请检查网络或 TWITTER_PROXY_URL`)
          recordActivityError(err, { url: url.href, attempt, cause: error })
          throw err
        }
        throw error
      }
    }
    throw new Error('Twitter 图片下载失败')
  }

  private currentApiIoIntervalMs() {
    return this.fixedApiIoIntervalMs ?? (this.paidTier ? DEFAULT_PAID_API_IO_INTERVAL_MS : DEFAULT_FREE_API_IO_INTERVAL_MS)
  }

  private async fetchApiIoJson(path: string, signal: AbortSignal): Promise<Record<string, unknown>> {
    if (!this.twitterApiIoKey) {
      throw new TwitterAccessError('品书搜索需要配置 TWITTERAPI_IO_KEY（twitterapi.io API 密钥）')
    }
    const maxAttempts = 3
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let response: Response
      try {
        response = await this.request(new URL(path, TWITTERAPI_IO_BASE), this.fetchOptions(signal, {
          'X-API-Key': this.twitterApiIoKey,
          Accept: 'application/json',
        }))
      } catch (error) {
        signal.throwIfAborted()
        const details = errorRecord(error)
        const code = details?.code ?? errorRecord(details?.cause)?.code
        const err = typeof code === 'string'
          ? new Error(`TwitterAPI.io 网络请求失败（${code}），请检查网络或 TWITTER_PROXY_URL`)
          : new Error('TwitterAPI.io 网络请求失败，请检查网络连接')
        recordActivityError(err, { path, attempt, cause: error })
        throw err
      }
      if (response.ok) {
        const data: unknown = await response.json()
        const record = errorRecord(data)
        if (!record) {
          const err = new Error('TwitterAPI.io 响应格式无效')
          recordActivityError(err, { path, body: data })
          throw err
        }
        return record
      }
      const errorBody = await readErrorResponseBody(response)
      if ([502, 503, 504].includes(response.status) && attempt < maxAttempts) {
        const delay = this.fixedApiIoIntervalMs === 0 ? 0 : Math.max(DEFAULT_API_IO_RETRY_DELAY_MS, this.currentApiIoIntervalMs())
        console.warn(`TwitterAPI.io transient HTTP ${response.status} (attempt ${attempt}/${maxAttempts}), retrying...`, errorBody ?? '')
        await waitWithSignal(delay, signal)
        continue
      }
      if (response.status === 429 && attempt < maxAttempts) {
        const delay = this.fixedApiIoIntervalMs === 0 ? 0 : DEFAULT_FREE_API_IO_INTERVAL_MS
        console.warn(`TwitterAPI.io HTTP 429 (attempt ${attempt}/${maxAttempts}), backing off...`, errorBody ?? '')
        await waitWithSignal(delay, signal)
        continue
      }
      const err = response.status === 401 ? new TwitterAccessError('TwitterAPI.io 认证失败（HTTP 401），请检查 TWITTERAPI_IO_KEY')
        : response.status === 402 ? new TwitterAccessError('TwitterAPI.io 余额不足（HTTP 402），请检查账户 Credit 余量')
        : response.status === 403 ? new TwitterAccessError('TwitterAPI.io 访问被拒绝（HTTP 403），请检查账号权限')
        : response.status === 429 ? new TwitterAccessError('TwitterAPI.io 请求受限流（HTTP 429），请稍后重试')
        : response.status === 404 ? new TwitterAccessError('TwitterAPI.io 搜索接口不可用（HTTP 404），本轮检测已停止，请稍后重试')
        : response.status === 410 && errorRecord(errorBody)?.code === 'service_discontinued'
          ? new TwitterAccessError('TwitterAPI.io 已永久停服（HTTP 410），请检查数据源配置')
        : new Error(`TwitterAPI.io 请求失败（HTTP ${response.status}）`)
      recordActivityError(err, {
        status: response.status,
        statusText: response.statusText || undefined,
        path,
        attempt,
        ...(errorBody !== undefined ? { body: errorBody } : {}),
      })
      throw err
    }
    throw new Error('TwitterAPI.io 请求失败')
  }

  async fetchTwitterApiIoCredits(signal: AbortSignal = AbortSignal.timeout(30_000)): Promise<number> {
    const data = await this.fetchApiIoJson('/oapi/my/info', signal)
    const container = errorRecord(data.data) ?? data
    const rechargeRaw = container.recharge_credits
    const bonusRaw = container.total_bonus_credits
    if (rechargeRaw === undefined && bonusRaw === undefined) throw new Error('TwitterAPI.io 余量数据无效')
    const recharge = rechargeRaw === undefined ? 0 : Number(rechargeRaw)
    const bonus = bonusRaw === undefined ? 0 : Number(bonusRaw)
    if (!Number.isFinite(recharge) || recharge < 0 || !Number.isFinite(bonus) || bonus < 0) {
      throw new Error('TwitterAPI.io 余量数据无效')
    }
    this.paidTier = recharge > 0
    return Math.floor(recharge + bonus)
  }

  async fetchTweetApiUsage(signal: AbortSignal = AbortSignal.timeout(15_000)): Promise<{
    availableUnits: number
    maxUnits: number
    periodEnd: string | null
    usedUnits: number | null
  }> {
    if (!this.tweetApiKey) {
      throw new TwitterAccessError('需要配置 TWEET_API_KEY（TweetAPI 密钥）')
    }
    const response = await this.request(
      new URL('/tw-v2/account/usage', TWEETAPI_BASE),
      this.fetchOptions(signal, { 'X-API-Key': this.tweetApiKey, Accept: 'application/json' }),
    )
    if (!response.ok) {
      const errorBody = await readErrorResponseBody(response)
      throw new Error(`TweetAPI 额度查询失败（HTTP ${response.status}）${errorBody ? `: ${errorBody}` : ''}`)
    }
    const raw = errorRecord(await response.json())
    const data = errorRecord(raw?.data) ?? raw
    const available = Number(data?.availableUnits)
    if (!Number.isFinite(available) || available < 0) {
      throw new Error('TweetAPI 余量数据无效')
    }
    const plan = errorRecord(data?.plan)
    const requestLimit = plan?.requestLimit !== undefined && plan?.requestLimit !== null ? Number(plan.requestLimit) : null
    const usedUnits = plan?.usedUnits !== undefined && plan?.usedUnits !== null ? Number(plan.usedUnits) : null
    const periodEnd = typeof plan?.periodEnd === 'string' && plan.periodEnd.trim() ? plan.periodEnd.trim() : null
    const maxUnits = requestLimit && Number.isFinite(requestLimit) && requestLimit >= available
      ? Math.floor(requestLimit)
      : roundUpCreditsToThousand(Math.floor(available))
    this.tweetApiPlanMeta = {
      periodEnd,
      usedUnits: usedUnits !== null && Number.isFinite(usedUnits) ? Math.floor(usedUnits) : null,
      requestLimit: requestLimit !== null && Number.isFinite(requestLimit) ? Math.floor(requestLimit) : null,
    }
    return {
      availableUnits: Math.floor(available),
      maxUnits,
      periodEnd,
      usedUnits: this.tweetApiPlanMeta.usedUnits,
    }
  }

  private async recordMediaCrawlOutcome(outcome: CrawlUserMediaOutcome): Promise<void> {
    if (outcome.provider === 'tweetapi' && this.tweetApiKey && this.globalSettings) {
      try {
        const usage = await this.fetchTweetApiUsage(AbortSignal.timeout(15_000))
        await this.globalSettings.updateTwitterApiIoCredits(usage.availableUnits, usage.maxUnits, this.now())
      } catch (error) {
        console.warn('TweetAPI post-crawl usage sync failed:', error instanceof Error ? error.message : error)
      }
    }
    if (this.apiIoLogs) {
      try {
        await this.apiIoLogs.record({
          summary: `${outcome.summary} (${outcome.provider})`,
          createdAt: this.now(),
          creditsUsed: outcome.pagesCalled,
          status: outcome.status,
          resultCount: outcome.resultCount,
          errorMessage: outcome.errorMessage,
        })
      } catch (error) {
        console.error('TweetAPI crawl log record failed:', error)
      }
    }
  }

  async initializeTwitterApiIoCredits(): Promise<GlobalSettings | null> {
    if (!this.globalSettings) return null
    if (this.tweetApiKey) {
      const usage = await this.fetchTweetApiUsage()
      return this.globalSettings.updateTwitterApiIoCredits(usage.availableUnits, usage.maxUnits, this.now())
    }
    if (!this.twitterApiIoKey) return null
    const current = await this.globalSettings.read()
    const credits = await this.fetchTwitterApiIoCredits()
    const maxCredits = current.twitterApiIoMaxCredits !== null && credits <= current.twitterApiIoMaxCredits
      ? current.twitterApiIoMaxCredits
      : roundUpCreditsToThousand(credits)
    return this.globalSettings.updateTwitterApiIoCredits(credits, maxCredits, this.now())
  }

  async creditStatus(): Promise<TwitterApiIoCreditStatus> {
    if (this.tweetApiKey) {
      const now = this.now()
      if (!this.globalSettings) {
        try {
          const usage = await this.fetchTweetApiUsage()
          return {
            provider: 'tweetapi',
            configured: true,
            credits: usage.availableUnits,
            maxCredits: usage.maxUnits,
            updatedAt: now.toISOString(),
            periodEnd: usage.periodEnd,
            usedUnits: usage.usedUnits,
          }
        } catch {
          return { provider: 'tweetapi', configured: true, credits: null, maxCredits: null, updatedAt: null }
        }
      }
      let settings = await this.globalSettings.read()
      const stale = settings.twitterApiIoCreditsUpdatedAt === null
        || now.getTime() - settings.twitterApiIoCreditsUpdatedAt.getTime() > TWEETAPI_STATUS_REFRESH_MS
      if (stale || settings.twitterApiIoCredits === null || settings.twitterApiIoMaxCredits === null) {
        try {
          const usage = await this.fetchTweetApiUsage()
          settings = await this.globalSettings.updateTwitterApiIoCredits(usage.availableUnits, usage.maxUnits, now)
        } catch (error) {
          console.warn('TweetAPI credit status sync failed:', error instanceof Error ? error.message : error)
        }
      }
      return {
        provider: 'tweetapi',
        configured: true,
        credits: settings.twitterApiIoCredits,
        maxCredits: this.tweetApiPlanMeta.requestLimit ?? settings.twitterApiIoMaxCredits,
        updatedAt: settings.twitterApiIoCreditsUpdatedAt?.toISOString() ?? null,
        periodEnd: this.tweetApiPlanMeta.periodEnd,
        usedUnits: this.tweetApiPlanMeta.usedUnits,
      }
    }

    if (!this.globalSettings) {
      return { provider: 'twitterapi-io', configured: !!this.twitterApiIoKey, credits: null, maxCredits: null, updatedAt: null }
    }
    let settings = await this.globalSettings.read()
    if (this.twitterApiIoKey && (settings.twitterApiIoMaxCredits === null || settings.twitterApiIoCredits === null)) {
      try {
        const initialized = await this.initializeTwitterApiIoCredits()
        if (initialized) settings = initialized
      } catch (error) {
        console.warn('TwitterAPI.io initial credit sync failed:', error instanceof Error ? error.message : error)
      }
    }
    return {
      provider: 'twitterapi-io',
      configured: !!this.twitterApiIoKey,
      credits: settings.twitterApiIoCredits,
      maxCredits: settings.twitterApiIoMaxCredits,
      updatedAt: settings.twitterApiIoCreditsUpdatedAt?.toISOString() ?? null,
    }
  }

  async metrics(range: TwitterApiIoMetricsRange): Promise<TwitterApiIoMetrics> {
    const now = this.now()
    if (!this.apiIoLogs) return aggregateTwitterApiIoMetrics([], range, now, [])
    const windowMs = range === '24h' ? 24 * 60 * 60_000 : 60 * 60_000
    const [records, recent] = await Promise.all([
      this.apiIoLogs.since(new Date(now.getTime() - windowMs - 60 * 60_000)),
      this.apiIoLogs.recent(20),
    ])
    return aggregateTwitterApiIoMetrics(records, range, now, recent)
  }

  private enqueueSearch<T>(task: () => Promise<T>): Promise<T> {
    const next = this.searchQueue.then(task, task)
    this.searchQueue = next.then(() => undefined, () => undefined)
    return next
  }

  searchTweets(options: TwitterApiIoSearchOptions, signal: AbortSignal): Promise<TwitterApiIoTweet[]> {
    signal.throwIfAborted()
    return this.enqueueSearch(() => this.executeSearch(options, signal))
  }

  private async executeSearch(options: TwitterApiIoSearchOptions, signal: AbortSignal): Promise<TwitterApiIoTweet[]> {
    signal.throwIfAborted()
    if (!this.twitterApiIoKey) {
      throw new TwitterAccessError('品书搜索需要配置 TWITTERAPI_IO_KEY（twitterapi.io API 密钥）')
    }
    const maxPages = options.maxPages ?? 100
    const maxTweets = options.maxTweets
    const queryType = options.queryType ?? 'Latest'

    let beforeCredits: number | null = null
    if (this.globalSettings) {
      const settings = await this.globalSettings.read()
      if (settings.twitterApiIoCredits === null || settings.twitterApiIoMaxCredits === null) {
        try {
          const credits = await this.fetchTwitterApiIoCredits(signal)
          const updated = await this.globalSettings.updateTwitterApiIoCredits(
            credits, settings.twitterApiIoMaxCredits ?? roundUpCreditsToThousand(credits), this.now(),
          )
          beforeCredits = updated.twitterApiIoCredits
        } catch (error) {
          signal.throwIfAborted()
          console.warn('TwitterAPI.io pre-search credit read failed:', error instanceof Error ? error.message : error)
          beforeCredits = settings.twitterApiIoCredits
        }
      } else {
        beforeCredits = settings.twitterApiIoCredits
      }
    }

    const collected: TwitterApiIoTweet[] = []
    const cursors = new Set<string>()
    let cursor: string | undefined
    let pagesCalled = 0
    let totalReturned = 0
    let status: 'succeeded' | 'failed' = 'succeeded'
    let errorMessage: string | null = null

    try {
      for (let page = 0; page < maxPages; page++) {
        signal.throwIfAborted()
        const waitMs = this.nextApiIoSearchAt - Date.now()
        if (waitMs > 0) await waitWithSignal(waitMs, signal)
        this.nextApiIoSearchAt = Date.now() + this.currentApiIoIntervalMs()
        const params = new URLSearchParams({ query: options.query, queryType })
        if (cursor) params.set('cursor', cursor)
        recordUpstream('twitter', '搜索推文')
        pagesCalled++
        const data = await this.fetchApiIoJson(`/twitter/tweet/advanced_search?${params.toString()}`, signal)
        if (!Array.isArray(data.tweets)) throw new Error('TwitterAPI.io 推文列表格式无效')
        const pageTweets = data.tweets as TwitterApiIoTweet[]
        totalReturned += pageTweets.length
        for (const tweet of pageTweets) {
          collected.push(tweet)
          if (maxTweets !== undefined && collected.length >= maxTweets) break
        }
        const hasNext = Boolean(data.has_next_page)
        const nextCursor = typeof data.next_cursor === 'string' ? data.next_cursor : ''
        if ((maxTweets !== undefined && collected.length >= maxTweets) || options.stopWhen?.(collected)
          || !pageTweets.length || !hasNext || !nextCursor) break
        if (cursors.has(nextCursor)) throw new Error('Twitter 推文分页无进展')
        cursors.add(nextCursor)
        cursor = nextCursor
        if (page === maxPages - 1) throw new Error('Twitter 推文分页超过安全上限')
      }
      return collected
    } catch (error) {
      status = 'failed'
      errorMessage = error instanceof Error ? error.message : '搜索失败'
      throw error
    } finally {
      if (pagesCalled > 0) {
        let afterCredits: number | null = null
        try {
          afterCredits = await this.fetchTwitterApiIoCredits(AbortSignal.timeout(15_000))
          if (this.globalSettings) {
            await this.globalSettings.updateTwitterApiIoCredits(afterCredits, undefined, this.now())
          }
        } catch (creditError) {
          console.warn('TwitterAPI.io post-search credit sync failed:', creditError instanceof Error ? creditError.message : creditError)
        }
        const creditsUsed = beforeCredits !== null && afterCredits !== null
          ? Math.max(0, beforeCredits - afterCredits)
          : Math.max(pagesCalled * 15, totalReturned * 15)
        if (this.apiIoLogs) {
          try {
            await this.apiIoLogs.record({
              summary: options.summary,
              createdAt: this.now(),
              creditsUsed,
              status,
              resultCount: collected.length,
              errorMessage,
            })
          } catch (logError) {
            console.error('TwitterAPI.io log record failed:', logError)
          }
        }
      }
    }
  }

  hasMediaCrawlerSupport(): boolean {
    return this.mediaCrawler.hasSupport()
  }

  crawlUserPhotosMedia(options: CrawlUserMediaOptions, signal: AbortSignal): Promise<CrawlUserMediaResult> {
    return this.mediaCrawler.crawl(options, signal)
  }

  async close() {
    await this.autoProxy.close()
  }
}
