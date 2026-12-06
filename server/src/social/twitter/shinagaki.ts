import { validPixivId } from '../pixiv/source.js'
import { IMAGE_LIST_INTERVAL } from '../imageLists.js'
import type { ImageList, ImageListStore } from '../imageLists.js'
import type { PixivStorage } from '../pixiv/storage.js'
import type { TwitterStore } from './repository.js'
import type { ShinagakiPeriod, TwitterSource } from './source.js'
import { C108_SHINAGAKI_END, TwitterAccessError } from './source.js'
import { trackActivityTask } from '../../activity.js'
import { PixivConflictError } from '../pixiv/service.js'

export class ShinagakiForbiddenError extends Error {}

const providers = { c108: 'shinagaki-v2', latest: 'shinagaki-new' } as const

export class ShinagakiService {
  private readonly controller = new AbortController()
  private readonly pending = new Map<string, Promise<void>>()
  private readonly jobs = new Map<string, { state: ShinagakiJobStatus; task: Promise<void> }>()
  private active = false
  private readonly store: TwitterStore
  private readonly source: TwitterSource
  readonly storage: PixivStorage
  private readonly lists: ImageListStore
  private readonly now: () => Date
  constructor(
    store: TwitterStore, source: TwitterSource, storage: PixivStorage, lists: ImageListStore,
    now: () => Date = () => new Date(),
  ) {
    this.store = store; this.source = source; this.storage = storage; this.lists = lists; this.now = now
  }

  private async booth(userId: string, boothId: string) {
    if (!(await this.store.isFavorite(userId, boothId))) throw new ShinagakiForbiddenError('仅可采集已收藏社团的品书')
    return this.store.booth(boothId)
  }

  private async manifest(numberId: string, username: string, lists: { c108: ImageList | null; latest: ImageList | null }) {
    const files = await this.storage.list(numberId)
    const images = (['latest', 'c108'] as const).flatMap(period => (lists[period]?.images ?? []).flatMap(image => {
      if (!image.tweetId || !validPixivId(image.tweetId)) throw new Error('品书图片缺少有效的推文 ID')
      const file = files.find(item => item.id === image.id)
      return file ? [{
        id: image.id, url: `/api/social/twitter/shinagaki/images/${numberId}/${file.name}`,
        postUrl: `https://x.com/${username}/status/${image.tweetId}`, ...(period === 'c108' ? { badge: 'C108' } : {}),
      }] : []
    }))
    return { images, missingCount: (lists.latest?.images.length ?? 0) + (lists.c108?.images.length ?? 0) - images.length }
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
      await this.refresh(boothId, username, numberId, periods)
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

  private async refresh(boothId: string, username: string, numberId: string, periods: readonly ShinagakiPeriod[]) {
    const failures: unknown[] = []
    for (const period of periods) {
      try {
        const key = `${numberId}:${period}`
        const existing = this.pending.get(key)
        if (existing) await existing
        else {
          const task = this.refreshPeriod(boothId, username, numberId, period)
          this.pending.set(key, task)
          try { await task } finally { this.pending.delete(key) }
        }
      } catch (error) {
        if (error instanceof TwitterAccessError || this.controller.signal.aborted) throw error
        failures.push(error)
      }
    }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, '品书采集失败')
  }

  private async refreshPeriod(boothId: string, username: string, numberId: string, period: ShinagakiPeriod) {
    const provider = providers[period]
    const currentCache = await this.lists.read(provider, numberId)
    const cached = currentCache ?? (period === 'c108' ? await this.lists.read('shinagaki', numberId) : null)
    if (!this.source.shinagaki || !this.source.large) throw new Error('Twitter 数据源不支持品书采集')
    const now = this.now().getTime()
    const fresh = currentCache && (period === 'c108' && now >= Date.parse(C108_SHINAGAKI_END)
      ? currentCache.checkedAt.getTime() >= Date.parse(C108_SHINAGAKI_END)
      : now - currentCache.checkedAt.getTime() <= IMAGE_LIST_INTERVAL)
    const files = await this.storage.list(numberId)
    if (fresh && currentCache.images.every(image => files.some(file => file.id === image.id))) return
    const fetched = fresh ? [] : await this.source.shinagaki(username, numberId, this.controller.signal, period)
    const candidate = fetched[0]
    const previous = cached?.images[0]
    const older = candidate && previous?.publishedAt && previous.tweetId
      && (candidate.publishedAt.getTime() < Date.parse(previous.publishedAt)
        || (candidate.publishedAt.getTime() === Date.parse(previous.publishedAt) && BigInt(candidate.tweetId) < BigInt(previous.tweetId)))
    const images = candidate && !older ? fetched.map(image => ({ ...image, publishedAt: image.publishedAt.toISOString() })) : cached?.images ?? []
    if (new Set(images.map(image => image.id)).size !== images.length) throw new Error('品书图片列表存在重复条目')
    const staged: Awaited<ReturnType<PixivStorage['stage']>>[] = []
    try {
      for (const image of images) {
        if (files.some(file => file.id === image.id)) continue
        const data = await this.source.large(image.url, this.controller.signal)
        staged.push(await this.storage.stage(numberId, image.id, data.body, data.extension))
      }
      const current = await this.store.booth(boothId)
      if (!current || current.numberId !== numberId || current.username?.toLowerCase() !== username.toLowerCase()) {
        throw new Error('社团 Twitter 账号已变更，请重试')
      }
      for (const file of staged) await file.commit()
      await this.lists.save(provider, numberId, {
        images, checkedAt: fresh ? currentCache.checkedAt : period === 'c108' ? new Date(now) : this.now(),
      })
    } finally { for (const file of staged) await file.clean() }
  }

  indicators(userId: string) { return this.store.shinagakiIndicators(userId) }

  status(userId: string) {
    return { ...(this.jobs.get(userId)?.state ?? idle()), busy: this.active }
  }

  start(userId: string) {
    if (this.active || this.controller.signal.aborted) throw new PixivConflictError('品书检测正在执行或服务正在关闭')
    const job: { state: ShinagakiJobStatus; task: Promise<void> } = { state: { ...idle(), status: 'running' }, task: Promise.resolve() }
    this.jobs.set(userId, job)
    this.active = true
    job.task = trackActivityTask((async () => {
      try {
        const ids = await this.store.shinagakiFavorites(userId)
        job.state.total = ids.length
        for (const id of ids) {
          this.controller.signal.throwIfAborted()
          try {
            if (!await this.gallery(userId, id, true, ['c108'])) job.state.skipped++
          } catch (error) {
            if (error instanceof ShinagakiForbiddenError) job.state.skipped++
            else {
              job.state.failed++
              if (error instanceof TwitterAccessError || this.controller.signal.aborted) throw error
              console.error('Shinagaki booth check failed:', id, error)
              job.state.message = error instanceof Error ? error.message : '品书检测失败'
            }
          } finally { job.state.completed++ }
        }
        job.state.status = job.state.failed ? 'failed' : 'succeeded'
      } catch (error) {
        if (error instanceof TwitterAccessError) console.warn('Shinagaki batch failed:', error.message)
        else console.error('Shinagaki batch failed:', error)
        job.state.status = 'failed'
        job.state.message = error instanceof Error ? error.message : '品书检测失败'
      } finally { this.active = false }
    })())
  }

  async close() {
    this.controller.abort()
    await Promise.allSettled([...this.jobs.values()].map(job => job.task))
    await Promise.allSettled(this.pending.values())
  }
}

interface ShinagakiJobStatus {
  status: 'idle' | 'running' | 'succeeded' | 'failed'
  total: number
  completed: number
  skipped: number
  failed: number
  message: string | null
}
const idle = (): ShinagakiJobStatus => ({ status: 'idle', total: 0, completed: 0, skipped: 0, failed: 0, message: null })
