import { AsyncLocalStorage } from 'node:async_hooks'
import { Rettiwt } from 'rettiwt-api'
import { Dispatcher, getGlobalDispatcher, ProxyAgent, setGlobalDispatcher } from 'undici'
import { imageExtension } from '../../crawler/images.js'
import { validPixivId } from '../pixiv/source.js'
import { recordUpstream } from '../../activity.js'
import { isTwitterAdmin, TwitterAccountUnavailableError, TwitterQuotaError } from './accounts.js'
import type { TwitterAccountPool } from './accounts.js'
import { TwitterAccessError } from './errors.js'

export interface TwitterImage { id: string; url: string; tweetId: string; publishedAt: Date; mediaIndex: number }
export type ShinagakiPeriod = 'c108' | 'latest'
export const C108_SHINAGAKI_END = '2026-08-16T15:00:00Z'
export interface TwitterSource {
  resolve(username: string, signal: AbortSignal): Promise<string>
  latest(id: string, signal: AbortSignal): Promise<TwitterImage[]>
  download(url: string, signal: AbortSignal): Promise<{ body: Buffer; extension: string }>
  large?(url: string, signal: AbortSignal): Promise<{ body: Buffer; extension: string }>
  shinagaki?(username: string, id: string, signal: AbortSignal, period?: ShinagakiPeriod): Promise<TwitterImage[]>
  close?(): Promise<void>
}
export interface TwitterFollowingSource {
  following(username: string, signal: AbortSignal, progress?: (page: number, count: number, total: number) => void): Promise<string[]>
  close?(): Promise<void>
}
export { TwitterAccessError } from './errors.js'
interface TwitterMediaTweet {
  id: string
  createdAt: string
  tweetBy: { id: string }
  retweetedTweet?: unknown
  raw: { legacy?: { extended_entities?: { media: { id_str: string; media_url_https: string; type?: string }[] } } }
}
interface TwitterSearchTweet extends TwitterMediaTweet { fullText: string; replyTo?: string | null }
export interface TwitterClient {
  details(username: string): Promise<{ id: string; followingsCount?: number } | undefined>
  media(id: string, count: number, cursor?: string): Promise<{ list: TwitterMediaTweet[]; next: string }>
  following?(id: string, count: number, cursor?: string): Promise<{ list: { id: string; userName: string }[]; next: string }>
  search?(filter: {
    fromUsers: string[]; startDate: Date; endDate: Date; top: boolean
    includeWords: string[]; optionalWords: string[]; excludeWords: string[]; onlyOriginal: boolean
  }, count: number, cursor?: string): Promise<{ list: TwitterSearchTweet[]; next: string }>
}

function compareImages(a: TwitterImage, b: TwitterImage): number {
  return b.publishedAt.getTime() - a.publishedAt.getTime()
    || (a.tweetId === b.tweetId ? a.mediaIndex - b.mediaIndex : BigInt(a.tweetId) > BigInt(b.tweetId) ? -1 : 1)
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

export class RettiwtSource implements TwitterSource, TwitterFollowingSource {
  private readonly proxy: ProxyAgent | undefined
  private readonly client: TwitterClient | undefined
  private readonly accounts: TwitterAccountPool | undefined
  private readonly clients = new Map<string, TwitterClient>()
  private readonly request: typeof fetch
  constructor(
    options: { apiKey?: string | undefined; proxyUrl?: string | undefined; accounts?: TwitterAccountPool | undefined } = {},
    client?: TwitterClient,
    request: typeof fetch = fetch,
  ) {
    this.request = request
    this.accounts = options.accounts
    let proxyUrl: URL | undefined
    if (options.proxyUrl) {
      proxyUrl = new URL(options.proxyUrl)
      if (!['http:', 'https:'].includes(proxyUrl.protocol)) throw new Error('TWITTER_PROXY_URL 必须使用 HTTP/HTTPS')
      this.proxy = new ProxyAgent(proxyUrl.href)
    }
    const makeClient = (key: string): TwitterClient => {
      const rettiwt = new Rettiwt({
        apiKey: normalizeTwitterApiKey(key), timeout: 60_000, logging: false, proxy: proxyUrl?.href ?? null,
        errorHandler: { handle(error: unknown) { throw error } },
      })
      return {
        details: name => { recordUpstream('twitter', '查询用户'); return rettiwt.user.details(name) },
        media: (id, count, cursor) => { recordUpstream('twitter', '查询媒体'); return rettiwt.user.media(id, count, cursor) },
        following: (id, count, cursor) => { recordUpstream('twitter', '查询关注'); return rettiwt.user.following(id, count, cursor) },
        search: (filter, count, cursor) => { recordUpstream('twitter', '搜索推文'); return rettiwt.tweet.search(filter, count, cursor) },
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
  private getClient: (key: string) => TwitterClient = () => { throw new Error('Twitter account pool is not configured') }
  private async api<T>(signal: AbortSignal, call: (client: TwitterClient) => Promise<T>, operation?: 'search'): Promise<T> {
    signal.throwIfAborted()
    if (!this.client && !this.accounts) throw new TwitterAccessError('Twitter 采集需要配置 TWITTER_API_KEY（Rettiwt 用户认证密钥）')
    try {
      const result = await withProxy(this.proxy, () => this.accounts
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
      if (this.accounts && !isTwitterAdmin()) {
        console.warn(`Twitter upstream request failed${Number.isInteger(status) && status >= 100 && status <= 599 ? ` (HTTP ${status})` : ''}`)
        throw new TwitterAccessError('Twitter 服务暂不可用，请稍后重试')
      }
      if (error instanceof TwitterAccountUnavailableError) throw new TwitterAccessError(error.message)
      if (status === 401) throw new TwitterAccessError('Twitter 认证被拒绝（HTTP 401），请检查 TWITTER_API_KEY 的 Cookie 格式、登录会话及 Rettiwt 接口兼容性')
      if (status === 403) throw new TwitterAccessError('Twitter 访问被拒绝（HTTP 403），请检查账号权限和访问限制')
      if (status === 429) throw new TwitterAccessError('Twitter 请求受到限流（HTTP 429），请稍后重试')
      if (status === 404 && operation === 'search') {
        throw new TwitterAccessError('Twitter 搜索暂不可用（HTTP 404），可能是账号访问限制或接口兼容性问题；本轮检测已停止，请稍后重试')
      }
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
  async resolve(username: string, signal: AbortSignal) {
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(username)) throw new Error('Twitter 用户名无效')
    const user = await this.api(signal, client => client.details(username))
    if (!user || !validPixivId(user.id)) throw new Error('Twitter 用户不存在或未返回数字 ID')
    return user.id
  }
  async following(username: string, signal: AbortSignal, progress?: (page: number, count: number, total: number) => void) {
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(username)) throw new Error('Twitter 用户名无效')
    if (this.client && !this.client.following) throw new TwitterAccessError('Twitter 数据源不支持关注列表')
    const user = await this.api(signal, client => client.details(username))
    if (!user || typeof user.id !== 'string' || !validPixivId(user.id)) throw new Error('Twitter 用户不存在或未返回数字 ID')
    const total = user.followingsCount
    if (total === undefined || !Number.isSafeInteger(total) || total < 0) throw new Error('Twitter 关注总数无效，无法确认列表完整性')
    const users = new Map<string, string>()
    const cursors = new Set<string>()
    let cursor: string | undefined
    let page = 0
    for (;;) {
      const result = await this.api(signal, client => {
        if (!client.following) throw new Error('Twitter 数据源不支持关注列表')
        return client.following(user.id, 100, cursor)
      })
      if (!Array.isArray(result.list) || typeof result.next !== 'string') throw new Error('Twitter 关注列表格式无效')
      for (const entry of result.list) {
        if (!entry || typeof entry.id !== 'string' || !validPixivId(entry.id)
          || typeof entry.userName !== 'string' || !/^[a-zA-Z0-9_]{1,15}$/.test(entry.userName)) {
          throw new Error('Twitter 关注账号格式无效')
        }
        users.set(entry.id, entry.userName.toLowerCase())
      }
      progress?.(++page, users.size, total)
      if (!result.list.length || !result.next) {
        if (users.size !== total) console.warn(`Twitter 关注列表数量与公开总数不同（已读取 ${users.size} / ${total}），使用已读取的账号导入`)
        return [...new Set(users.values())]
      }
      if (cursors.has(result.next)) throw new Error('Twitter 关注分页无进展，未保存收藏')
      cursors.add(result.next)
      cursor = result.next
    }
  }
  async latest(id: string, signal: AbortSignal) {
    if (!validPixivId(id)) throw new Error('Twitter 数字 ID 无效')
    const images = new Map<string, TwitterImage>()
    const cursors = new Set<string>()
    let cursor: string | undefined
    for (let page = 0; page < 100; page++) {
      const cutoff = [...images.values()].sort(compareImages)[9]
      const result = await this.api(signal, client => client.media(id, 20, cursor))
      if (!Array.isArray(result.list)) throw new Error('Twitter 媒体列表格式无效')
      let beyondCutoff = !!cutoff && result.list.length > 0
      for (const tweet of result.list) {
        const publishedAt = new Date(tweet.createdAt)
        if (!validPixivId(tweet.id) || !Number.isFinite(publishedAt.getTime())) throw new Error('Twitter 推文发布时间或 ID 无效')
        if (cutoff && (publishedAt > cutoff.publishedAt || (publishedAt.getTime() === cutoff.publishedAt.getTime() && BigInt(tweet.id) > BigInt(cutoff.tweetId)))) {
          beyondCutoff = false
        }
        if (tweet.tweetBy.id !== id || tweet.retweetedTweet) continue
        const legacy = tweet.raw?.legacy
        if (!legacy) throw new Error('Twitter 媒体条目格式无效')
        if (legacy.extended_entities === undefined) continue
        const media = legacy.extended_entities.media
        if (!Array.isArray(media)) throw new Error('Twitter 媒体条目格式无效')
        for (const [mediaIndex, item] of media.entries()) {
          if (!validPixivId(item.id_str)) throw new Error('Twitter 媒体 ID 无效')
          const url = this.thumbnail(item.media_url_https)
          const image = { id: item.id_str, url: url.href, tweetId: tweet.id, publishedAt, mediaIndex }
          const previous = images.get(item.id_str)
          if (!previous || compareImages(image, previous) < 0) images.set(item.id_str, image)
        }
      }
      if (result.list.length && cursors.has(result.next)) throw new Error('Twitter 媒体分页无进展')
      // Confirm the time boundary on a following page; an old pinned post alone is not sufficient.
      // X can keep returning changing cursors on empty pages after the media stream ends.
      if (!result.list.length || !result.next || beyondCutoff) return [...images.values()].sort(compareImages).slice(0, 10)
      cursors.add(result.next); cursor = result.next
    }
    throw new Error('Twitter 媒体分页超过安全上限')
  }
  async shinagaki(username: string, id: string, signal: AbortSignal, period: ShinagakiPeriod = 'c108') {
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(username) || !validPixivId(id)) throw new Error('Twitter 账号无效')
    const start = new Date(period === 'c108' ? '2026-02-15T15:00:00Z' : '2026-09-30T15:00:00Z')
    const cutoff = new Date(period === 'c108' ? C108_SHINAGAKI_END : '2026-12-31T15:00:00Z')
    const seen = new Set<string>(), cursors = new Set<string>()
    const tweets: TwitterSearchTweet[] = []
    let cursor: string | undefined
    for (let page = 0; page < 100; page++) {
      const result = await this.api(signal, client => {
        if (!client.search) throw new Error('Twitter 数据源不支持推文搜索')
        return client.search({
          fromUsers: [username], startDate: start, endDate: cutoff, top: false,
          includeWords: ['filter:media'], optionalWords: ['お品書き', '品書き', 'お品書', '品書'],
          excludeWords: ['filter:retweets'], onlyOriginal: true,
        }, 20, cursor)
      }, 'search')
      if (!Array.isArray(result.list) || typeof result.next !== 'string') throw new Error('Twitter 推文列表格式无效')
      for (const tweet of result.list) {
        const publishedAt = new Date(tweet.createdAt)
        if (!validPixivId(tweet.id) || !Number.isFinite(publishedAt.getTime()) || typeof tweet.fullText !== 'string'
          || !tweet.tweetBy || typeof tweet.tweetBy.id !== 'string') throw new Error('Twitter 推文格式无效')
        if (tweet.tweetBy.id !== id || tweet.retweetedTweet || tweet.replyTo || publishedAt < start || publishedAt >= cutoff || seen.has(tweet.id)) continue
        const media = tweet.raw?.legacy?.extended_entities?.media
        if (media === undefined) continue
        if (!Array.isArray(media)) throw new Error('Twitter 媒体条目格式无效')
        if (!media.length) continue
        seen.add(tweet.id)
        tweets.push(tweet)
        if (tweets.length === 30) break
      }
      if (tweets.length === 30 || !result.list.length || !result.next) break
      if (cursors.has(result.next)) throw new Error('Twitter 推文分页无进展')
      cursors.add(result.next); cursor = result.next
      if (page === 99) throw new Error('Twitter 推文分页超过安全上限')
    }
    tweets.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
      || (a.id === b.id ? 0 : BigInt(a.id) > BigInt(b.id) ? -1 : 1))
    for (const tweet of tweets) {
      if (!tweet.fullText.includes('品書')) continue
      const media = tweet.raw?.legacy?.extended_entities?.media
      if (media === undefined) continue
      if (!Array.isArray(media)) throw new Error('Twitter 媒体条目格式无效')
      const photos = media.filter(item => item.type === 'photo')
      if (!photos.length) continue
      return photos.map((item, mediaIndex) => {
        if (!validPixivId(item.id_str)) throw new Error('Twitter 媒体 ID 无效')
        return { id: item.id_str, url: this.thumbnail(item.media_url_https).href, tweetId: tweet.id,
          publishedAt: new Date(tweet.createdAt), mediaIndex }
      })
    }
    return []
  }
  private thumbnail(value: string) {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.hostname !== 'pbs.twimg.com' || url.username || url.password || url.port) {
      throw new Error('Twitter 图片 URL 不受支持')
    }
    const match = /\.(jpg|jpeg|png|webp)(?::thumb)?$/i.exec(url.pathname)
    if (match) {
      if (/^\/(?:amplify_video_thumb|ext_tw_video_thumb|tweet_video_thumb)\//.test(url.pathname)) {
        // Video covers can reject format/name queries or ignore name and return the full cover.
        url.pathname = `${url.pathname.slice(0, -match[0].length)}.${match[1]!.toLowerCase()}:thumb`
        url.searchParams.delete('format')
        url.searchParams.delete('name')
        return url
      }
      url.pathname = url.pathname.slice(0, -match[0].length)
      url.searchParams.set('format', match[1]!.toLowerCase())
    }
    url.searchParams.set('name', 'thumb')
    return url
  }
  async download(value: string, signal: AbortSignal) {
    return this.downloadUrl(this.thumbnail(value), signal)
  }
  async large(value: string, signal: AbortSignal) {
    const url = this.thumbnail(value)
    if (url.pathname.endsWith(':thumb')) url.pathname = `${url.pathname.slice(0, -6)}:large`
    else url.searchParams.set('name', 'large')
    return this.downloadUrl(url, signal)
  }
  private async downloadUrl(url: URL, signal: AbortSignal) {
    const options = {
      signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]), redirect: 'manual' as const,
      ...(this.proxy ? { dispatcher: this.proxy } : {}),
    }
    recordUpstream('twitter', '下载图片')
    const response = await this.request(url, options)
    if (!response.ok) {
      await response.body?.cancel()
      if ([401, 403, 429].includes(response.status)) throw new TwitterAccessError(`Twitter 图片请求失败（HTTP ${response.status}）`)
      throw new Error(`Twitter 图片请求失败（HTTP ${response.status}）`)
    }
    if (!response.body) throw new Error('Twitter 图片响应为空')
    const limit = 20 * 1024 * 1024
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
  }
  async close() { await this.proxy?.close() }
}
