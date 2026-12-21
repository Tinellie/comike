import { recordActivityDetail, recordActivityError, recordUpstream } from '../../activity.js'
import { readErrorResponseBody } from '../../errorFormat.js'
import { validPixivId } from '../pixiv/source.js'
import { tweetApiAccountError, TwitterAccessError, TwitterTargetAccountError } from './errors.js'

const TWEETAPI_BASE = 'https://api.tweetapi.com'
const GETXAPI_BASE = 'https://api.getxapi.com'
const YEAR_MS = 365.25 * 24 * 60 * 60_000
const DEFAULT_TWEETAPI_INTERVAL_MS = 100
const DEFAULT_GETXAPI_INTERVAL_MS = 150

export const DEFAULT_MEDIA_WINDOW_YEARS = 10
export const DEFAULT_MEDIA_PAGES_PER_YEAR = 10

export interface MediaPhotoItem {
  id: string
  url: string
}

export interface MediaPhotoTweet {
  id: string
  text: string
  publishedAt: Date
  isRetweet: boolean
  isReply: boolean
  authorId?: string
  photos: MediaPhotoItem[]
}

export interface CrawlUserMediaOptions {
  username: string
  userId: string
  summary?: string | undefined
  now?: Date
  sinceDate?: Date | undefined
  windowYears?: number
  pagesPerYear?: number
  maxPages?: number
}

export interface CrawlUserMediaOutcome {
  provider: 'tweetapi' | 'getxapi'
  summary: string
  pagesCalled: number
  resultCount: number
  status: 'succeeded' | 'failed'
  errorMessage: string | null
}

export interface CrawlUserMediaResult {
  provider: 'tweetapi' | 'getxapi'
  tweets: MediaPhotoTweet[]
  pagesCalled: number
  truncated: boolean
  stoppedReason: string
}

export interface MediaCrawlerConfig {
  tweetApiKey?: string | undefined
  getXApiKey?: string | undefined
  minIntervalMs?: number | undefined
  fetchOptions: (signal: AbortSignal, headers?: Record<string, string>) => RequestInit
  request: typeof fetch
  onComplete?: (outcome: CrawlUserMediaOutcome) => Promise<void> | void
}

function waitWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined
}

function extractPhotoId(raw: Record<string, unknown>, tweetId: string, index: number): string {
  const direct = typeof raw.id_str === 'string' ? raw.id_str
    : typeof raw.id === 'string' ? raw.id
      : typeof raw.id === 'number' ? String(raw.id)
        : typeof raw.media_key === 'string' ? raw.media_key.replace(/^\d+_/, '')
          : ''
  if (validPixivId(direct)) return direct
  // Fallback: synthesize a deterministic numeric ID from tweetId + mediaIndex if upstream omits media id.
  return `${tweetId}${index}`
}

function normalizeRawTweet(entry: unknown): MediaPhotoTweet | null {
  const rec = asRecord(entry)
  if (!rec) return null
  const legacy = asRecord(rec.legacy)
  const id = String(rec.id_str ?? rec.id ?? rec.rest_id ?? rec.tweetId ?? legacy?.id_str ?? '').trim()
  if (!validPixivId(id)) return null

  const createdRaw = rec.createdAt ?? rec.created_at ?? legacy?.created_at
  if (typeof createdRaw !== 'string') return null
  const publishedAt = new Date(createdRaw)
  if (!Number.isFinite(publishedAt.getTime())) return null

  const text = String(rec.text ?? rec.full_text ?? legacy?.full_text ?? '')
  const isRetweet = Boolean(rec.isRetweet ?? rec.is_retweet ?? rec.retweeted_tweet ?? rec.retweetedTweet ?? text.startsWith('RT @'))
  const isReply = Boolean(rec.isReply ?? rec.is_reply ?? rec.in_reply_to_status_id ?? rec.inReplyToId ?? legacy?.in_reply_to_status_id_str)

  const author = asRecord(rec.author) ?? asRecord(rec.user)
  const authorIdRaw = author?.id_str ?? author?.id ?? author?.rest_id ?? rec.user_id ?? legacy?.user_id_str
  const authorId = authorIdRaw !== undefined && validPixivId(String(authorIdRaw)) ? String(authorIdRaw) : undefined

  const extended = asRecord(rec.extendedEntities) ?? asRecord(rec.extended_entities) ?? asRecord(legacy?.extended_entities)
  const entities = asRecord(rec.entities) ?? asRecord(legacy?.entities)
  const rawMedia = Array.isArray(rec.media) ? rec.media
    : Array.isArray(extended?.media) ? extended.media
      : Array.isArray(entities?.media) ? entities.media
        : []

  const photos: MediaPhotoItem[] = []
  for (const [index, item] of rawMedia.entries()) {
    const mediaRec = asRecord(item)
    if (!mediaRec) continue
    const type = typeof mediaRec.type === 'string' ? mediaRec.type.toLowerCase() : 'photo'
    if (type !== 'photo' && type !== 'image') continue
    const url = typeof mediaRec.media_url_https === 'string' ? mediaRec.media_url_https
      : typeof mediaRec.url === 'string' ? mediaRec.url
        : typeof mediaRec.mediaUrl === 'string' ? mediaRec.mediaUrl
          : ''
    if (!url || !url.startsWith('https://pbs.twimg.com/')) continue
    photos.push({ id: extractPhotoId(mediaRec, id, index), url })
  }

  return {
    id,
    text,
    publishedAt,
    isRetweet,
    isReply,
    ...(authorId ? { authorId } : {}),
    photos,
  }
}

export class UserMediaCrawler {
  private readonly tweetApiKey: string | undefined
  private readonly getXApiKey: string | undefined
  private readonly fixedIntervalMs: number | undefined
  private readonly fetchOptions: MediaCrawlerConfig['fetchOptions']
  private readonly request: typeof fetch
  private readonly onComplete: MediaCrawlerConfig['onComplete']
  private paceQueue: Promise<void> = Promise.resolve()
  private nextRequestAt = 0

  constructor(config: MediaCrawlerConfig) {
    this.tweetApiKey = config.tweetApiKey?.trim() || undefined
    this.getXApiKey = config.getXApiKey?.trim() || undefined
    this.fixedIntervalMs = config.minIntervalMs
    this.fetchOptions = config.fetchOptions
    this.request = config.request
    this.onComplete = config.onComplete
  }

  hasSupport(): boolean {
    return Boolean(this.tweetApiKey || this.getXApiKey)
  }

  hasTweetApi(): boolean {
    return Boolean(this.tweetApiKey)
  }

  async fetchLatestPhotos(userId: string, signal: AbortSignal, maxPages = 5): Promise<MediaPhotoTweet[]> {
    signal.throwIfAborted()
    if (!this.tweetApiKey) throw new TwitterAccessError('获取 Twitter 图片列表需要配置 TWEET_API_KEY')
    const seenIds = new Set<string>()
    const seenCursors = new Set<string>()
    const tweets: MediaPhotoTweet[] = []
    let cursor: string | undefined
    let pagesCalled = 0
    let photoCount = 0
    let status: 'succeeded' | 'failed' = 'succeeded'
    let errorMessage: string | null = null

    try {
      for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
        signal.throwIfAborted()
        const page = await this.fetchPage('tweetapi', '', userId, cursor, signal)
        pagesCalled++
        if (!page.tweets.length) break

        let addedOnPage = 0
        for (const tweet of page.tweets) {
          if (seenIds.has(tweet.id)) continue
          seenIds.add(tweet.id)
          addedOnPage++
          if ((tweet.authorId && tweet.authorId !== userId) || tweet.isRetweet || !tweet.photos.length) continue
          tweets.push(tweet)
          photoCount += tweet.photos.length
        }

        if (photoCount >= 10 || addedOnPage === 0 || !page.nextCursor || seenCursors.has(page.nextCursor)) break
        seenCursors.add(page.nextCursor)
        cursor = page.nextCursor
      }
      return tweets
    } catch (error) {
      status = 'failed'
      errorMessage = error instanceof Error ? error.message : 'TweetAPI 图片列表获取失败'
      throw error
    } finally {
      if (pagesCalled > 0 && this.onComplete) {
        await this.onComplete({
          provider: 'tweetapi',
          summary: `获取用户 ${userId} 最新图片`,
          pagesCalled,
          resultCount: tweets.length,
          status,
          errorMessage,
        })
      }
    }
  }

  crawl(options: CrawlUserMediaOptions, signal: AbortSignal): Promise<CrawlUserMediaResult> {
    signal.throwIfAborted()
    return this.execute(options, signal)
  }

  // Reserve a spaced departure slot without serializing full multi-page crawls across concurrent booths.
  private acquireRequestSlot(intervalMs: number, signal: AbortSignal): Promise<void> {
    const slot = this.paceQueue.then(async () => {
      signal.throwIfAborted()
      const waitMs = this.nextRequestAt - Date.now()
      if (waitMs > 0) await waitWithSignal(waitMs, signal)
      this.nextRequestAt = Date.now() + intervalMs
    })
    this.paceQueue = slot.then(() => undefined, () => undefined)
    return slot
  }

  private async fetchPage(
    provider: 'tweetapi' | 'getxapi',
    username: string,
    userId: string,
    cursor: string | undefined,
    signal: AbortSignal,
  ): Promise<{ tweets: MediaPhotoTweet[]; nextCursor: string | null }> {
    const intervalMs = this.fixedIntervalMs ?? (provider === 'tweetapi' ? DEFAULT_TWEETAPI_INTERVAL_MS : DEFAULT_GETXAPI_INTERVAL_MS)
    const maxAttempts = 3

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      await this.acquireRequestSlot(intervalMs, signal)

      const url = provider === 'tweetapi'
        ? new URL('/tw-v2/user/photos', TWEETAPI_BASE)
        : new URL('/twitter/user/media', GETXAPI_BASE)
      if (provider === 'tweetapi') url.searchParams.set('userId', userId)
      else url.searchParams.set('userName', username)
      if (cursor) url.searchParams.set('cursor', cursor)

      const headers: Record<string, string> = provider === 'tweetapi'
        ? { 'X-API-Key': this.tweetApiKey!, Accept: 'application/json' }
        : { Authorization: `Bearer ${this.getXApiKey!}`, Accept: 'application/json' }

      recordUpstream('twitter', provider === 'tweetapi' ? '媒体页(TweetAPI)' : '媒体页(GetXAPI)')
      let response: Response
      try {
        response = await this.request(url, this.fetchOptions(signal, headers))
      } catch (error) {
        signal.throwIfAborted()
        const details = asRecord(error)
        const code = details?.code ?? asRecord(details?.cause)?.code
        const label = provider === 'tweetapi' ? 'TweetAPI' : 'GetXAPI'
        const err = typeof code === 'string'
          ? new Error(`${label} 网络请求失败（${code}），请检查网络或 TWITTER_PROXY_URL`)
          : new Error(`${label} 网络请求失败，请检查网络连接`)
        recordActivityError(err, { provider, username, attempt, cause: error })
        throw err
      }

      if (response.ok) {
        const data = asRecord(await response.json())
        if (!data) throw new Error(`${provider} 响应格式无效`)
        const rawList = provider === 'tweetapi'
          ? (Array.isArray(data.data) ? data.data : Array.isArray(data.tweets) ? data.tweets : [])
          : (Array.isArray(data.media) ? data.media : Array.isArray(data.tweets) ? data.tweets : [])
        const tweets = rawList.map(normalizeRawTweet).filter((item): item is MediaPhotoTweet => item !== null)
        const pagination = asRecord(data.pagination)
        const nextRaw = provider === 'tweetapi'
          ? (pagination?.nextCursor ?? data.nextCursor ?? null)
          : (data.has_more === false ? null : (data.next_cursor ?? null))
        const nextCursor = typeof nextRaw === 'string' && nextRaw.trim() ? nextRaw.trim() : null
        return { tweets, nextCursor }
      }

      const errorBody = await readErrorResponseBody(response)
      const isQuotaExhausted = response.status === 429 && typeof errorBody === 'string' && errorBody.includes('QUOTA_EXHAUSTED')
      if (([502, 503, 504].includes(response.status) || (response.status === 429 && !isQuotaExhausted)) && attempt < maxAttempts) {
        const delay = this.fixedIntervalMs === 0 ? 0 : 1500 * attempt
        await waitWithSignal(delay, signal)
        continue
      }

      const label = provider === 'tweetapi' ? 'TweetAPI' : 'GetXAPI'
      const accountError = provider === 'tweetapi' ? tweetApiAccountError(response.status, errorBody) : null
      const err = accountError ? new TwitterTargetAccountError(`${label} 请求失败（HTTP ${response.status}）：${accountError}`)
        : response.status === 401 ? new TwitterAccessError(`${label} 认证失败（HTTP 401），请检查 API 密钥`)
        : response.status === 402 || isQuotaExhausted ? new TwitterAccessError(`${label} 额度已耗尽（HTTP ${response.status}），请检查账户余额`)
          : response.status === 403 ? new TwitterAccessError(`${label} 访问被拒绝（HTTP 403）`)
            : response.status === 429 ? new TwitterAccessError(`${label} 请求受限流（HTTP 429），请稍后重试`)
              : new Error(`${label} 请求失败（HTTP ${response.status}）`)
      recordActivityError(err, { provider, status: response.status, username, attempt, ...(errorBody ? { body: errorBody } : {}) })
      throw err
    }

    throw new Error('媒体页抓取失败')
  }

  private async execute(options: CrawlUserMediaOptions, signal: AbortSignal): Promise<CrawlUserMediaResult> {
    const provider: 'tweetapi' | 'getxapi' = this.tweetApiKey ? 'tweetapi'
      : this.getXApiKey ? 'getxapi'
        : (() => { throw new TwitterAccessError('品书媒体页采集需要配置 TWEET_API_KEY 或 GET_X_API_KEY') })()

    const now = options.now ?? new Date()
    const windowYears = options.windowYears ?? DEFAULT_MEDIA_WINDOW_YEARS
    const pagesPerYear = options.pagesPerYear ?? DEFAULT_MEDIA_PAGES_PER_YEAR
    const maxPages = options.maxPages ?? windowYears * pagesPerYear

    const tenYearsCutoff = new Date(now.getTime())
    tenYearsCutoff.setUTCFullYear(tenYearsCutoff.getUTCFullYear() - windowYears)
    const isIncremental = Boolean(options.sinceDate && options.sinceDate > tenYearsCutoff)
    const cutoff = isIncremental ? options.sinceDate! : tenYearsCutoff

    const seenIds = new Set<string>()
    const seenCursors = new Set<string>()
    const tweets: MediaPhotoTweet[] = []
    let cursor: string | undefined
    let pagesCalled = 0
    let oldestNonPinned: Date | null = null
    let truncated = false
    let stoppedReason = ''
    let status: 'succeeded' | 'failed' = 'succeeded'
    let errorMessage: string | null = null

    try {
      for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
        signal.throwIfAborted()
        const page = await this.fetchPage(provider, options.username, options.userId, cursor, signal)
        pagesCalled++

        if (!page.tweets.length) {
          stoppedReason = 'empty_page'
          break
        }

        // On page 1, a pinned tweet at index 0 may be much older than index 1; skip it when tracking timeline depth.
        const firstIsPinned = pageIndex === 0 && page.tweets.length >= 2
          && page.tweets[0]!.publishedAt.getTime() < page.tweets[1]!.publishedAt.getTime()

        let addedOnPage = 0
        let reachedCutoff = false
        for (const [idx, tweet] of page.tweets.entries()) {
          if (seenIds.has(tweet.id)) continue
          seenIds.add(tweet.id)
          addedOnPage++

          const isPinned = firstIsPinned && idx === 0
          if (!isPinned && (!oldestNonPinned || tweet.publishedAt < oldestNonPinned)) {
            oldestNonPinned = tweet.publishedAt
          }
          if (tweet.publishedAt < cutoff) {
            if (!isPinned) reachedCutoff = true
            continue
          }
          tweets.push(tweet)
        }

        if (reachedCutoff) {
          stoppedReason = isIncremental ? 'reached_incremental_cutoff' : `reached_${windowYears}_years`
          break
        }
        if (addedOnPage === 0) {
          stoppedReason = 'duplicate_page'
          break
        }

        // Enforce per-year page quota: allowed pages = ceil(coveredYears) * pagesPerYear (capped at maxPages).
        const coveredYears = oldestNonPinned
          ? Math.max(1, Math.ceil((now.getTime() - oldestNonPinned.getTime()) / YEAR_MS))
          : 1
        const allowedPages = Math.min(maxPages, coveredYears * pagesPerYear)
        if (pagesCalled >= allowedPages) {
          truncated = true
          stoppedReason = `quota_limit_${allowedPages}_pages`
          break
        }

        if (!page.nextCursor || seenCursors.has(page.nextCursor)) {
          stoppedReason = page.nextCursor ? 'cursor_loop' : 'no_more_pages'
          break
        }
        seenCursors.add(page.nextCursor)
        cursor = page.nextCursor
      }

      if (!stoppedReason) {
        truncated = true
        stoppedReason = `hit_max_${maxPages}_pages`
      }

      recordActivityDetail(
        '[品书媒体页]',
        `@${options.username} (${provider}) 翻页 ${pagesCalled} 次，抓取 ${tweets.length} 条图贴，最旧=${oldestNonPinned?.toISOString().slice(0, 10) ?? '-'}，停止=${stoppedReason}`,
      )

      return { provider, tweets, pagesCalled, truncated, stoppedReason }
    } catch (error) {
      status = 'failed'
      errorMessage = error instanceof Error ? error.message : '媒体页抓取失败'
      throw error
    } finally {
      if (pagesCalled > 0 && this.onComplete) {
        await this.onComplete({
          provider,
          summary: options.summary ?? `采集 @${options.username} 近${windowYears}年媒体页`,
          pagesCalled,
          resultCount: tweets.length,
          status,
          errorMessage,
        })
      }
    }
  }
}
