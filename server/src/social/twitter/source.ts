import { validPixivId } from '../pixiv/source.js'
import { recordActivityDetail } from '../../activity.js'
import { TwitterAccessError } from './errors.js'
import { matchShinagakiKeywords } from './shinagakiKeywords.js'
import { normalizeTwitterApiKey, TwitterToolkit } from './toolkit.js'
import type { RettiwtClient, TwitterApiIoTweet, TwitterToolkitOptions } from './toolkit.js'

export interface TwitterImage { id: string; url: string; tweetId: string; publishedAt: Date; mediaIndex: number }
export interface ShinagakiCandidateTweet { tweetId: string; text: string; publishedAt: Date; images: TwitterImage[] }
export type ShinagakiPeriod = 'c108' | 'latest'
export const C108_SHINAGAKI_END = '2026-08-16T15:00:00Z'
export interface TwitterSource {
  resolve(username: string, signal: AbortSignal): Promise<string>
  latest(id: string, signal: AbortSignal): Promise<TwitterImage[]>
  download(url: string, signal: AbortSignal): Promise<{ body: Buffer; extension: string }>
  large?(url: string, signal: AbortSignal): Promise<{ body: Buffer; extension: string }>
  shinagaki?(username: string, id: string, signal: AbortSignal, period?: ShinagakiPeriod, summary?: string): Promise<TwitterImage[]>
  shinagakiCandidates?(username: string, id: string, signal: AbortSignal, summary?: string, now?: Date, sinceDate?: Date): Promise<ShinagakiCandidateTweet[]>
  close?(): Promise<void>
}
export interface TwitterFollowingSource {
  following(username: string, signal: AbortSignal, progress?: (page: number, count: number, total: number) => void): Promise<string[]>
  close?(): Promise<void>
}
export { normalizeTwitterApiKey, TwitterAccessError }
export type { RettiwtClient as TwitterClient }

function compareImages(a: TwitterImage, b: TwitterImage): number {
  return b.publishedAt.getTime() - a.publishedAt.getTime()
    || (a.tweetId === b.tweetId ? a.mediaIndex - b.mediaIndex : BigInt(a.tweetId) > BigInt(b.tweetId) ? -1 : 1)
}

export class RettiwtSource implements TwitterSource, TwitterFollowingSource {
  private readonly toolkit: TwitterToolkit
  private readonly ownsToolkit: boolean

  constructor(
    options: TwitterToolkitOptions & { toolkit?: TwitterToolkit | undefined } = {},
    client?: RettiwtClient,
    request: typeof fetch = fetch,
  ) {
    if (options.toolkit) {
      this.toolkit = options.toolkit
      this.ownsToolkit = false
    } else {
      this.toolkit = new TwitterToolkit(options, client, request)
      this.ownsToolkit = true
    }
  }

  async resolve(username: string, signal: AbortSignal) {
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(username)) throw new Error('Twitter 用户名无效')
    const user = this.toolkit.hasTweetApiSupport()
      ? await this.toolkit.tweetApiUserDetails(username, signal)
      : await this.toolkit.userDetails(username, signal)
    if (!user || !validPixivId(user.id)) throw new Error('Twitter 用户不存在或未返回数字 ID')
    return user.id
  }

  async following(username: string, signal: AbortSignal, progress?: (page: number, count: number, total: number) => void) {
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(username)) throw new Error('Twitter 用户名无效')
    if (!this.toolkit.hasFollowingSupport()) throw new TwitterAccessError('Twitter 数据源不支持关注列表')
    const useTweetApi = this.toolkit.hasTweetApiSupport()
    let tweetApiCalls = 0
    let status: 'succeeded' | 'failed' = 'succeeded'
    let errorMessage: string | null = null
    const users = new Map<string, string>()
    try {
      const user = useTweetApi
        ? (tweetApiCalls++, await this.toolkit.tweetApiUserDetails(username, signal))
        : await this.toolkit.userDetails(username, signal)
      if (!user || typeof user.id !== 'string' || !validPixivId(user.id)) throw new Error('Twitter 用户不存在或未返回数字 ID')
      const total = user.followingsCount
      if (total === undefined || !Number.isSafeInteger(total) || total < 0) throw new Error('Twitter 关注总数无效，无法确认列表完整性')
      const cursors = new Set<string>()
      let cursor: string | undefined
      let page = 0
      for (;;) {
        const result = useTweetApi
          ? (tweetApiCalls++, await this.toolkit.tweetApiUserFollowing(user.id, cursor, signal))
          : await this.toolkit.userFollowing(user.id, 100, cursor, signal)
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
    } catch (error) {
      status = 'failed'
      errorMessage = error instanceof Error ? error.message : 'Twitter 关注导入失败'
      throw error
    } finally {
      if (useTweetApi && tweetApiCalls > 0) {
        await this.toolkit.recordTweetApiOutcome({
          summary: `导入 @${username} 关注列表`,
          pagesCalled: tweetApiCalls,
          resultCount: users.size,
          status,
          errorMessage,
        })
      }
    }
  }

  async latest(id: string, signal: AbortSignal) {
    if (!validPixivId(id)) throw new Error('Twitter 数字 ID 无效')
    if (this.toolkit.hasTweetApiSupport()) {
      const tweets = await this.toolkit.latestPhotos(id, signal)
      const images = new Map<string, TwitterImage>()
      for (const tweet of tweets) {
        for (const [mediaIndex, item] of tweet.photos.entries()) {
          if (!validPixivId(item.id)) continue
          const url = this.thumbnail(item.url)
          const image: TwitterImage = { id: item.id, url: url.href, tweetId: tweet.id, publishedAt: tweet.publishedAt, mediaIndex }
          const previous = images.get(item.id)
          if (!previous || compareImages(image, previous) < 0) images.set(item.id, image)
        }
      }
      return [...images.values()].sort(compareImages).slice(0, 10)
    }
    const images = new Map<string, TwitterImage>()
    const cursors = new Set<string>()
    let cursor: string | undefined
    for (let page = 0; page < 100; page++) {
      const cutoff = [...images.values()].sort(compareImages)[9]
      const result = await this.toolkit.userMedia(id, 20, cursor, signal)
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

  async shinagakiCandidates(
    username: string, id: string, signal: AbortSignal, summary?: string, now: Date = new Date(), sinceDate?: Date,
  ): Promise<ShinagakiCandidateTweet[]> {
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(username) || !validPixivId(id)) throw new Error('Twitter 账号无效')
    if (this.toolkit.hasMediaCrawlerSupport()) {
      const crawled = await this.toolkit.crawlUserPhotosMedia({
        username,
        userId: id,
        summary: summary ?? (sinceDate ? `增量采集 @${username} 品书` : `采集 @${username} 近10年品书`),
        now,
        sinceDate,
        windowYears: 10,
        pagesPerYear: 10,
      }, signal)
      const seen = new Set<string>()
      const candidates: ShinagakiCandidateTweet[] = []
      for (const tweet of crawled.tweets) {
        if ((tweet.authorId && tweet.authorId !== id) || tweet.isRetweet || tweet.isReply || seen.has(tweet.id)) continue
        if (!tweet.photos.length) continue
        const matchedKeywords = matchShinagakiKeywords(tweet.text)
        if (!matchedKeywords.length) continue
        seen.add(tweet.id)
        const images: TwitterImage[] = tweet.photos.map((photo, mediaIndex) => ({
          id: photo.id,
          url: this.thumbnail(photo.url).href,
          tweetId: tweet.id,
          publishedAt: tweet.publishedAt,
          mediaIndex,
        }))
        if (candidates.length < 10) {
          const snippet = tweet.text.replace(/\s+/g, ' ').slice(0, 80)
          recordActivityDetail('[品书候选]', `@${username} (${crawled.provider}) id=${tweet.id} time=${tweet.publishedAt.toISOString()} kw=[${matchedKeywords.slice(0, 4).join(',')}] photos=${images.length} text="${snippet}"`)
        }
        candidates.push({ tweetId: tweet.id, text: tweet.text, publishedAt: tweet.publishedAt, images })
      }
      recordActivityDetail(
        '[品书初筛]',
        `@${username} (${crawled.provider}) 翻页 ${crawled.pagesCalled} 次，图贴 ${crawled.tweets.length} 条，命中关键词 ${candidates.length} 条${crawled.truncated ? `（已按 10页/年 截断：${crawled.stoppedReason}）` : ''}`,
      )
      candidates.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime()
        || (a.tweetId === b.tweetId ? 0 : BigInt(a.tweetId) > BigInt(b.tweetId) ? -1 : 1))
      return candidates
    }

    const cutoff = new Date(now.getTime() + 24 * 60 * 60_000)
    const start = new Date(now.getTime())
    start.setUTCFullYear(start.getUTCFullYear() - 5)
    const sinceTime = Math.floor(start.getTime() / 1000)
    const untilTime = Math.floor(cutoff.getTime() / 1000)
    const query = `from:${username} (お品書き OR 品書き OR お品書 OR 品書 OR おしながき) filter:media -filter:retweets -filter:replies since_time:${sinceTime} until_time:${untilTime}`
    const rawTweets = await this.toolkit.searchTweets({
      query,
      queryType: 'Latest',
      maxPages: 5,
      maxTweets: 50,
      summary: summary ?? `搜索 @${username} 近5年品书`,
    }, signal)
    recordActivityDetail('[品书搜索]', `@${username} (近5年 ${start.toISOString().slice(0, 10)}~${now.toISOString().slice(0, 10)}) 返回 ${rawTweets.length} 条 | query=${query}`)

    const seen = new Set<string>()
    const candidates: ShinagakiCandidateTweet[] = []
    for (const tweet of rawTweets) {
      const publishedAt = new Date(tweet.createdAt)
      if (!validPixivId(tweet.id) || !Number.isFinite(publishedAt.getTime()) || typeof tweet.text !== 'string'
        || !tweet.author || typeof tweet.author.id !== 'string') throw new Error('Twitter 推文格式无效')
      const media = tweet.extendedEntities?.media ?? tweet.entities?.media
      const mediaCount = Array.isArray(media) ? media.length : 0
      const photoCount = Array.isArray(media) ? media.filter(item => item.type === 'photo').length : 0
      if (rawTweets.length <= 10 || candidates.length < 5) {
        const snippet = tweet.text.replace(/\s+/g, ' ').slice(0, 80)
        recordActivityDetail('[品书候选]', `@${username} (近5年) id=${tweet.id} time=${publishedAt.toISOString()} author=${tweet.author.id} rt=${Boolean(tweet.isRetweet || tweet.retweeted_tweet)} reply=${Boolean(tweet.isReply || tweet.inReplyToId)} photos=${photoCount}/${mediaCount} text="${snippet}"`)
      }
      if (tweet.author.id !== id || tweet.isRetweet || tweet.retweeted_tweet || tweet.isReply || tweet.inReplyToId
        || publishedAt < start || publishedAt >= cutoff || seen.has(tweet.id)) continue
      if (!matchShinagakiKeywords(tweet.text).length) continue
      if (media === undefined || media === null) continue
      if (!Array.isArray(media)) throw new Error('Twitter 媒体条目格式无效')
      const photos = media.filter(item => item.type === 'photo')
      if (!photos.length) continue
      seen.add(tweet.id)
      const images = photos.map((item, mediaIndex) => {
        const mediaId = typeof item.id_str === 'string' ? item.id_str : item.id !== undefined ? String(item.id) : ''
        if (!validPixivId(mediaId) || typeof item.media_url_https !== 'string') throw new Error('Twitter 媒体 ID 无效')
        return {
          id: mediaId, url: this.thumbnail(item.media_url_https).href, tweetId: tweet.id,
          publishedAt, mediaIndex,
        }
      })
      candidates.push({ tweetId: tweet.id, text: tweet.text, publishedAt, images })
      if (candidates.length === 30) break
    }

    candidates.sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime()
      || (a.tweetId === b.tweetId ? 0 : BigInt(a.tweetId) > BigInt(b.tweetId) ? -1 : 1))
    return candidates
  }

  async shinagaki(username: string, id: string, signal: AbortSignal, period: ShinagakiPeriod = 'c108', summary?: string) {
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(username) || !validPixivId(id)) throw new Error('Twitter 账号无效')
    const start = new Date(period === 'c108' ? '2026-02-15T15:00:00Z' : '2026-09-30T15:00:00Z')
    const cutoff = new Date(period === 'c108' ? C108_SHINAGAKI_END : '2026-12-31T15:00:00Z')
    const sinceTime = Math.floor(start.getTime() / 1000)
    const untilTime = Math.floor(cutoff.getTime() / 1000)
    const query = `from:${username} (お品書き OR 品書き OR お品書 OR 品書) filter:media -filter:retweets -filter:replies since_time:${sinceTime} until_time:${untilTime}`
    const hasMatchingPhoto = (items: TwitterApiIoTweet[]) => items.some(tweet => {
      const publishedAt = new Date(tweet.createdAt)
      if (!validPixivId(tweet.id) || !Number.isFinite(publishedAt.getTime()) || typeof tweet.text !== 'string'
        || !tweet.author || tweet.author.id !== id || tweet.isRetweet || tweet.retweeted_tweet
        || tweet.isReply || tweet.inReplyToId || publishedAt < start || publishedAt >= cutoff) return false
      if (!tweet.text.includes('品書')) return false
      const media = tweet.extendedEntities?.media ?? tweet.entities?.media
      return Array.isArray(media) && media.some(item => item.type === 'photo')
    })
    const rawTweets = await this.toolkit.searchTweets({
      query,
      queryType: 'Latest',
      summary: summary ?? `搜索 @${username} 的${period === 'c108' ? ' C108 ' : '最新'}品书`,
      stopWhen: hasMatchingPhoto,
    }, signal)
    recordActivityDetail('[品书搜索]', `@${username} (${period}) 返回 ${rawTweets.length} 条 | query=${query}`)

    const seen = new Set<string>()
    const tweets: TwitterApiIoTweet[] = []
    for (const tweet of rawTweets) {
      const publishedAt = new Date(tweet.createdAt)
      if (!validPixivId(tweet.id) || !Number.isFinite(publishedAt.getTime()) || typeof tweet.text !== 'string'
        || !tweet.author || typeof tweet.author.id !== 'string') throw new Error('Twitter 推文格式无效')
      const media = tweet.extendedEntities?.media ?? tweet.entities?.media
      const mediaCount = Array.isArray(media) ? media.length : 0
      const photoCount = Array.isArray(media) ? media.filter(item => item.type === 'photo').length : 0
      if (rawTweets.length <= 10 || tweets.length < 5) {
        const snippet = tweet.text.replace(/\s+/g, ' ').slice(0, 80)
        recordActivityDetail('[品书候选]', `@${username} (${period}) id=${tweet.id} time=${publishedAt.toISOString()} author=${tweet.author.id} rt=${Boolean(tweet.isRetweet || tweet.retweeted_tweet)} reply=${Boolean(tweet.isReply || tweet.inReplyToId)} photos=${photoCount}/${mediaCount} text="${snippet}"`)
      }
      if (tweet.author.id !== id || tweet.isRetweet || tweet.retweeted_tweet || tweet.isReply || tweet.inReplyToId
        || publishedAt < start || publishedAt >= cutoff || seen.has(tweet.id)) continue
      if (media === undefined || media === null) continue
      if (!Array.isArray(media)) throw new Error('Twitter 媒体条目格式无效')
      if (!media.length) continue
      seen.add(tweet.id)
      tweets.push(tweet)
      if (tweets.length === 30) break
    }

    tweets.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
      || (a.id === b.id ? 0 : BigInt(a.id) > BigInt(b.id) ? -1 : 1))
    for (const tweet of tweets) {
      if (!tweet.text.includes('品書')) continue
      const media = tweet.extendedEntities?.media ?? tweet.entities?.media
      if (!Array.isArray(media)) continue
      const photos = media.filter(item => item.type === 'photo')
      if (!photos.length) continue
      const images = photos.map((item, mediaIndex) => {
        const mediaId = typeof item.id_str === 'string' ? item.id_str : item.id !== undefined ? String(item.id) : ''
        if (!validPixivId(mediaId) || typeof item.media_url_https !== 'string') throw new Error('Twitter 媒体 ID 无效')
        return {
          id: mediaId, url: this.thumbnail(item.media_url_https).href, tweetId: tweet.id,
          publishedAt: new Date(tweet.createdAt), mediaIndex,
        }
      })
      recordActivityDetail('[品书命中]', `@${username} (${period}) 命中 tweet=${tweet.id} 共 ${images.length} 张图 (${images.map(image => image.id).join(', ')})`)
      return images
    }
    recordActivityDetail('[品书命中]', `@${username} (${period}) 无命中（原始 ${rawTweets.length} 条，有效候选 ${tweets.length} 条）`)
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
    return this.toolkit.downloadMedia(this.thumbnail(value), signal)
  }

  async large(value: string, signal: AbortSignal) {
    const url = this.thumbnail(value)
    if (url.pathname.endsWith(':thumb')) url.pathname = `${url.pathname.slice(0, -6)}:large`
    else url.searchParams.set('name', 'large')
    return this.toolkit.downloadMedia(url, signal)
  }

  async close() {
    if (this.ownsToolkit) await this.toolkit.close()
  }
}
