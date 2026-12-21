import { validPixivId } from '../pixiv/source.js'
import type { ImageList, ImageListStore, ListImage } from '../imageLists.js'
import type { PixivStorage } from '../pixiv/storage.js'
import type { TwitterStore } from './repository.js'
import type { ShinagakiPeriod, TwitterSource } from './source.js'
import { C108_SHINAGAKI_END, TwitterAccessError } from './source.js'
import { recordActivityError, trackActivityTask } from '../../activity.js'
import { PixivConflictError } from '../pixiv/service.js'
import type { EventStore } from '../../events/repository.js'
import type { ShinagakiClassifier } from './shinagakiClassifier.js'
import { formatErrorForLog } from '../../errorFormat.js'
import { TwitterTargetAccountError } from './errors.js'

export class ShinagakiForbiddenError extends Error {}
export const SHINAGAKI_LATEST_INTERVAL = 60 * 60_000
const SHINAGAKI_BATCH_CONCURRENCY = 3
const IMAGE_DOWNLOAD_CONCURRENCY = 4

const providers = { c108: 'shinagaki-v2', latest: 'shinagaki-new' } as const

function errorSummary(error: unknown): string {
  if (error instanceof AggregateError) return error.errors.map(errorSummary).join('；')
  if (error instanceof Error || typeof error === 'string'
    || (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string')) {
    return formatErrorForLog(error, null).headline || '品书爬取失败'
  }
  return '品书爬取失败'
}

interface PendingRefresh {
  task: Promise<boolean>
  controller: AbortController
  waiters: number
}

export class ShinagakiService {
  private readonly controller = new AbortController()
  private readonly pending = new Map<string, PendingRefresh>()
  private readonly refreshTasks = new Set<Promise<boolean>>()
  private readonly jobs = new Map<string, { state: ShinagakiJobStatus; task: Promise<void>; controller: AbortController }>()
  private active = false
  private readonly store: TwitterStore
  private readonly source: TwitterSource
  readonly storage: PixivStorage
  private readonly lists: ImageListStore
  private readonly now: () => Date
  private readonly events: EventStore | undefined
  private readonly classifier: ShinagakiClassifier | undefined
  constructor(
    store: TwitterStore, source: TwitterSource, storage: PixivStorage, lists: ImageListStore,
    now: () => Date = () => new Date(),
    events?: EventStore,
    classifier?: ShinagakiClassifier,
  ) {
    this.store = store; this.source = source; this.storage = storage; this.lists = lists; this.now = now
    this.events = events; this.classifier = classifier
  }

  private async booth(userId: string, boothId: string) {
    if (!(await this.store.isFavorite(userId, boothId))) throw new ShinagakiForbiddenError('仅可采集已收藏社团的品书')
    return this.store.booth(boothId)
  }

  private async manifest(numberId: string, username: string, lists: { c108: ImageList | null; latest: ImageList | null }) {
    const files = await this.storage.list(numberId)
    const eventShortNames = new Map<string, string>()
    if (this.events) {
      const eventIds = new Set(
        (['latest', 'c108'] as const).flatMap(period => (lists[period]?.images ?? []).flatMap(img => img.eventId ? [img.eventId] : [])),
      )
      if (eventIds.size) {
        const allEvents = await this.events.list()
        for (const event of allEvents) eventShortNames.set(event.id, event.short_name)
      }
    }
    const seenIds = new Set<string>()
    const images = (['latest', 'c108'] as const).flatMap(period => (lists[period]?.images ?? []).flatMap(image => {
      if (!image.tweetId || !validPixivId(image.tweetId)) throw new Error('品书图片缺少有效的推文 ID')
      if (seenIds.has(image.id)) return []
      seenIds.add(image.id)
      const file = files.find(item => item.id === image.id)
      const eventBadge = (image.eventId ? eventShortNames.get(image.eventId) : undefined)
        ?? image.eventShortName
        ?? (period === 'c108' ? 'C108' : undefined)
      const badge = image.kind === 'new_release'
        ? (eventBadge ? `${eventBadge}·新刊` : '新刊')
        : eventBadge
      return file ? [{
        id: image.id, url: `/api/social/twitter/shinagaki/images/${numberId}/${file.name}`,
        postUrl: `https://x.com/${username}/status/${image.tweetId}`,
        ...(badge ? { badge } : {}),
        ...(image.kind ? { kind: image.kind } : {}),
      }] : []
    }))
    return { images, missingCount: seenIds.size - images.length }
  }

  async gallery(userId: string, boothId: string, refresh: boolean, periods: readonly ShinagakiPeriod[] = ['latest', 'c108']) {
    let booth = await this.booth(userId, boothId)
    if (!booth) return null
    if (!booth.username) return { images: [], missingCount: 0 }
    const username = booth.username
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(username)) throw new Error('Twitter 用户名无效')
    let numberId = booth.numberId
    if (!numberId && refresh) {
      numberId = await this.source.resolve(username, this.controller.signal)
      await this.store.resolve(username, numberId)
      booth = await this.booth(userId, boothId)
      if (booth?.numberId !== numberId || booth.username?.toLowerCase() !== username.toLowerCase()) {
        throw new Error('社团 Twitter 账号已变更，请重试')
      }
    }
    if (!numberId) return { images: [], missingCount: 0 }
    if (!validPixivId(numberId)) throw new Error('Twitter 数字 ID 无效')
    if (refresh) {
      await this.refresh(boothId, username, numberId, periods, booth.shinagakiUpdatedAt)
      booth = await this.booth(userId, boothId)
      if (booth?.numberId !== numberId || booth.username?.toLowerCase() !== username.toLowerCase()) {
        throw new Error('社团 Twitter 账号已变更，请重试')
      }
    }
    const [c108, latest] = await Promise.all([
      this.lists.read(providers.c108, numberId).then(async list => list ?? await this.lists.read('shinagaki', numberId)),
      this.lists.read(providers.latest, numberId),
    ])
    return this.manifest(numberId, username, { c108, latest })
  }

  private async crawlBooth(userId: string, boothId: string, periods: readonly ShinagakiPeriod[], signal: AbortSignal, item: ShinagakiJobItem): Promise<boolean> {
    let booth = await this.booth(userId, boothId)
    signal.throwIfAborted()
    if (!booth?.username) return false
    const username = booth.username
    item.username = username
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(username)) throw new Error('Twitter 用户名无效')
    let numberId = booth.numberId
    if (!numberId) {
      numberId = await this.source.resolve(username, signal)
      signal.throwIfAborted()
      await this.store.resolve(username, numberId)
      booth = await this.booth(userId, boothId)
      if (booth?.numberId !== numberId || booth.username?.toLowerCase() !== username.toLowerCase()) {
        throw new Error('社团 Twitter 账号已变更，请重试')
      }
    }
    if (!validPixivId(numberId)) throw new Error('Twitter 数字 ID 无效')
    return this.refresh(boothId, username, numberId, periods, booth.shinagakiUpdatedAt, signal)
  }

  private async waitForRefresh(entry: PendingRefresh, signal: AbortSignal): Promise<boolean> {
    signal.throwIfAborted()
    entry.waiters++
    let onAbort: (() => void) | undefined
    try {
      return await Promise.race([
        entry.task,
        new Promise<never>((_, reject) => {
          onAbort = () => reject(signal.reason)
          signal.addEventListener('abort', onAbort, { once: true })
          if (signal.aborted) onAbort()
        }),
      ])
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort)
      if (--entry.waiters === 0) entry.controller.abort()
    }
  }

  private async refresh(
    boothId: string, username: string, numberId: string, periods: readonly ShinagakiPeriod[], latestUpdatedAt: Date | null,
    signal: AbortSignal = this.controller.signal,
  ): Promise<boolean> {
    const activePeriods: readonly ShinagakiPeriod[] = this.classifier && this.source.shinagakiCandidates
      ? ['latest']
      : periods
    const failures: unknown[] = []
    let checked = false
    for (const period of activePeriods) {
      try {
        signal.throwIfAborted()
        const key = `${numberId}:${period}`
        let entry = this.pending.get(key)
        if (!entry || entry.controller.signal.aborted) {
          const controller = new AbortController()
          const task = this.refreshPeriod(boothId, username, numberId, period, latestUpdatedAt,
            AbortSignal.any([this.controller.signal, controller.signal]))
          this.refreshTasks.add(task)
          entry = { task, controller, waiters: 0 }
          this.pending.set(key, entry)
          const current = entry
          void task.then(() => {
            this.refreshTasks.delete(task)
            if (this.pending.get(key) === current) this.pending.delete(key)
          }, () => {
            this.refreshTasks.delete(task)
            if (this.pending.get(key) === current) this.pending.delete(key)
          })
        }
        if (await this.waitForRefresh(entry, signal)) checked = true
      } catch (error) {
        if (error instanceof TwitterAccessError || signal.aborted) throw error
        failures.push(error)
      }
    }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, '品书采集失败')
    return checked
  }

  private async refreshPeriod(
    boothId: string, username: string, numberId: string, period: ShinagakiPeriod, latestUpdatedAt: Date | null,
    signal: AbortSignal,
  ): Promise<boolean> {
    const provider = providers[period]
    const currentCache = await this.lists.read(provider, numberId)
    const cached = currentCache ?? (period === 'c108' ? await this.lists.read('shinagaki', numberId) : null)
    if (!this.source.shinagaki || !this.source.large) throw new Error('Twitter 数据源不支持品书采集')
    const useFiveYearAi = Boolean(this.classifier && this.source.shinagakiCandidates)
    const nowDate = this.now()
    const now = nowDate.getTime()
    const hasImages = (cached?.images.length ?? 0) > 0
    const skipSearch = useFiveYearAi
      ? latestUpdatedAt !== null && now - latestUpdatedAt.getTime() <= SHINAGAKI_LATEST_INTERVAL
      : hasImages || (period === 'latest'
        ? latestUpdatedAt !== null && now - latestUpdatedAt.getTime() <= SHINAGAKI_LATEST_INTERVAL
        : await this.store.hasShinagakiHistoryCheck(numberId, period))
    const files = await this.storage.list(numberId)
    signal.throwIfAborted()
    const missingFiles = (cached?.images ?? []).some(image => !files.some(file => file.id === image.id))
    if (skipSearch && !missingFiles) {
      if (period === 'c108' && !currentCache && cached && hasImages) {
        await this.lists.save(provider, numberId, { images: cached.images, checkedAt: cached.checkedAt })
        if (now >= Date.parse(C108_SHINAGAKI_END)) {
          await this.store.markShinagakiHistoryChecked(numberId, period, new Date(now))
        }
      }
      return false
    }
    const isIncremental = useFiveYearAi && latestUpdatedAt !== null && currentCache !== null
    const sinceDate = isIncremental ? new Date(latestUpdatedAt.getTime() - 24 * 60 * 60_000) : undefined
    const periodLabel = useFiveYearAi ? (isIncremental ? '增量' : '近10年') : period === 'c108' ? 'C108 历史' : '最新'
    const summary = `采集 @${username} (booth ${boothId}) 的${periodLabel}品书`
    let fetchedList: ListImage[] = []
    if (!skipSearch) {
      if (useFiveYearAi && this.classifier && this.source.shinagakiCandidates) {
        const candidates = await this.source.shinagakiCandidates(username, numberId, signal, summary, nowDate, sinceDate)
        const existingTweetIds = new Set(
          (currentCache?.images ?? []).flatMap(img => img.tweetId ? [img.tweetId] : []),
        )
        const freshCandidates = isIncremental
          ? candidates.filter(candidate => !existingTweetIds.has(candidate.tweetId))
          : candidates
        const classified = freshCandidates.length
          ? await this.classifier.classify(username, freshCandidates, signal)
          : []
        const seenImageIds = new Set<string>()
        for (const item of classified) {
          for (const img of item.tweet.images) {
            if (seenImageIds.has(img.id)) continue
            seenImageIds.add(img.id)
            fetchedList.push({
              id: img.id,
              url: img.url,
              tweetId: img.tweetId,
              publishedAt: img.publishedAt.toISOString(),
              mediaIndex: img.mediaIndex,
              eventId: item.event.id,
              eventShortName: item.event.short_name,
              kind: item.kind,
            })
            if (fetchedList.length >= 80) break
          }
          if (fetchedList.length >= 80) break
        }
      } else {
        const fetched = await this.source.shinagaki(username, numberId, signal, period, summary)
        fetchedList = fetched.map(image => ({
          id: image.id,
          url: image.url,
          tweetId: image.tweetId,
          publishedAt: image.publishedAt.toISOString(),
          mediaIndex: image.mediaIndex,
          ...(period === 'c108' ? { eventId: 'c108', eventShortName: 'C108' } : {}),
        }))
      }
    }
    const candidate = fetchedList[0]
    const previous = cached?.images[0]
    const older = !useFiveYearAi && candidate && previous?.publishedAt && previous.tweetId
      && (Date.parse(candidate.publishedAt!) < Date.parse(previous.publishedAt)
        || (Date.parse(candidate.publishedAt!) === Date.parse(previous.publishedAt) && BigInt(candidate.tweetId!) < BigInt(previous.tweetId)))
    const mergedIncremental = (() => {
      if (!isIncremental) return fetchedList
      const byId = new Map<string, ListImage>()
      for (const img of currentCache?.images ?? []) byId.set(img.id, img)
      for (const img of fetchedList) byId.set(img.id, img)
      return [...byId.values()].sort((a, b) => {
        const timeDiff = (b.publishedAt ? Date.parse(b.publishedAt) : 0) - (a.publishedAt ? Date.parse(a.publishedAt) : 0)
        if (timeDiff !== 0) return timeDiff
        if (a.tweetId && b.tweetId && a.tweetId !== b.tweetId) return BigInt(b.tweetId) > BigInt(a.tweetId) ? 1 : -1
        return (a.mediaIndex ?? 0) - (b.mediaIndex ?? 0)
      }).slice(0, 80)
    })()
    const images = useFiveYearAi
      ? (skipSearch ? cached?.images ?? [] : mergedIncremental)
      : (candidate && !older ? fetchedList : cached?.images ?? [])
    if (new Set(images.map(image => image.id)).size !== images.length) throw new Error('品书图片列表存在重复条目')
    const staged: Awaited<ReturnType<PixivStorage['stage']>>[] = []
    const fetchLarge = this.source.large.bind(this.source)
    try {
      const missingImages = images.filter(image => !files.some(file => file.id === image.id))
      let downloadCursor = 0
      const downloads = await Promise.allSettled(Array.from({ length: Math.min(IMAGE_DOWNLOAD_CONCURRENCY, missingImages.length) }, async () => {
        while (downloadCursor < missingImages.length) {
          signal.throwIfAborted()
          const image = missingImages[downloadCursor++]!
          const data = await fetchLarge(image.url, signal)
          staged.push(await this.storage.stage(numberId, image.id, data.body, data.extension))
        }
      }))
      const failedDownload = downloads.find(result => result.status === 'rejected')
      if (failedDownload?.status === 'rejected') throw failedDownload.reason
      const current = await this.store.booth(boothId)
      signal.throwIfAborted()
      if (!current || current.numberId !== numberId || current.username?.toLowerCase() !== username.toLowerCase()) {
        throw new Error('社团 Twitter 账号已变更，请重试')
      }
      for (const file of staged) await file.commit()
      const checkedAt = skipSearch && currentCache ? currentCache.checkedAt : period === 'c108' ? new Date(now) : this.now()
      await this.lists.save(provider, numberId, { images, checkedAt })
      if (!skipSearch) {
        if (period === 'latest') await this.store.markShinagakiLatestChecked(numberId, checkedAt)
        else if (now >= Date.parse(C108_SHINAGAKI_END)) await this.store.markShinagakiHistoryChecked(numberId, period, checkedAt)
      }
      return !skipSearch || staged.length > 0
    } finally { for (const file of staged) await file.clean() }
  }

  async clearHistory(userId: string) {
    if (this.active || this.controller.signal.aborted) throw new PixivConflictError('品书爬取正在执行或服务正在关闭')
    return { cleared: await this.store.clearShinagakiHistoryChecks(userId) }
  }

  indicators(userId: string, eventId?: string) { return this.store.shinagakiIndicators(userId, eventId) }

  status(userId: string) {
    const job = this.jobs.get(userId)
    return { ...(job?.state ?? idle()), busy: this.active, cancelling: Boolean(job?.state.status === 'running' && job.controller.signal.aborted) }
  }

  start(userId: string) {
    if (this.active || this.controller.signal.aborted) throw new PixivConflictError('品书爬取正在执行或服务正在关闭')
    const job = { state: { ...idle(), status: 'running' } as ShinagakiJobStatus, task: Promise.resolve(), controller: new AbortController() }
    const signal = AbortSignal.any([this.controller.signal, job.controller.signal])
    this.jobs.set(userId, job)
    this.active = true
    job.task = trackActivityTask((async () => {
      try {
        const booths = await this.store.shinagakiFavorites(userId)
        job.state.total = booths.length
        job.state.items = booths.map(booth => ({
          boothId: booth.id, name: booth.name, imageUrl: booth.imageUrl, username: booth.username, status: 'pending', message: null,
        }))
        signal.throwIfAborted()
        const batchConcurrency = this.classifier && this.source.shinagakiCandidates ? SHINAGAKI_BATCH_CONCURRENCY : 1
        let cursor = 0
        let fatalError: unknown = null
        await Promise.all(Array.from({ length: Math.min(batchConcurrency, booths.length) }, async () => {
          while (cursor < booths.length && !fatalError && !signal.aborted) {
            const id = booths[cursor++]!.id
            const item = job.state.items[cursor - 1]!
            item.status = 'running'
            try {
              if (await this.crawlBooth(userId, id, ['latest', 'c108'], signal, item)) item.status = 'succeeded'
              else { item.status = 'skipped'; job.state.skipped++ }
            } catch (error) {
              if (signal.aborted) item.status = 'cancelled'
              else if (error instanceof ShinagakiForbiddenError) { item.status = 'skipped'; job.state.skipped++ }
              else {
                item.status = 'failed'
                item.message = errorSummary(error)
                job.state.failed++
                if ((error instanceof TwitterAccessError && !(error instanceof TwitterTargetAccountError)) || this.controller.signal.aborted) {
                  fatalError = error
                  return
                }
                console.error('Shinagaki booth check failed:', id, error)
                recordActivityError(error)
                job.state.message = errorSummary(error)
              }
            } finally { if (item.status !== 'cancelled') job.state.completed++ }
          }
        }))
        signal.throwIfAborted()
        if (fatalError) throw fatalError
        job.state.status = job.state.failed ? 'failed' : 'succeeded'
      } catch (error) {
        if (job.controller.signal.aborted && !this.controller.signal.aborted) {
          job.state.status = 'cancelled'
          for (const item of job.state.items) if (item.status === 'pending') item.status = 'cancelled'
          return
        }
        if (error instanceof TwitterAccessError) console.warn('Shinagaki batch failed:', error.message)
        else console.error('Shinagaki batch failed:', error)
        recordActivityError(error)
        job.state.status = 'failed'
        job.state.message = errorSummary(error)
      } finally { this.active = false }
    })())
  }

  cancel(userId: string) {
    const job = this.jobs.get(userId)
    if (!job || job.state.status !== 'running' || !this.active) throw new PixivConflictError('没有正在执行的品书爬取')
    job.controller.abort()
    return this.status(userId)
  }

  async close() {
    this.controller.abort()
    await Promise.allSettled([...this.jobs.values()].map(job => job.task))
    await Promise.allSettled(this.refreshTasks)
  }
}

interface ShinagakiJobStatus {
  status: 'idle' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  total: number
  completed: number
  skipped: number
  failed: number
  message: string | null
  items: ShinagakiJobItem[]
}
interface ShinagakiJobItem {
  boothId: string
  name: string
  imageUrl: string | null
  username: string | null
  status: 'pending' | 'running' | 'succeeded' | 'skipped' | 'failed' | 'cancelled'
  message: string | null
}
const idle = (): ShinagakiJobStatus => ({ status: 'idle', total: 0, completed: 0, skipped: 0, failed: 0, message: null, items: [] })
