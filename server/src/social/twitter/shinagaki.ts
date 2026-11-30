import { validPixivId } from '../pixiv/source.js'
import { IMAGE_LIST_INTERVAL } from '../imageLists.js'
import type { ImageList, ImageListStore } from '../imageLists.js'
import type { PixivStorage } from '../pixiv/storage.js'
import type { TwitterStore } from './repository.js'
import type { TwitterSource } from './source.js'

export class ShinagakiForbiddenError extends Error {}

const provider = 'shinagaki-v2'

export class ShinagakiService {
  private readonly controller = new AbortController()
  private readonly pending = new Map<string, Promise<void>>()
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

  private async manifest(numberId: string, list: ImageList | null) {
    const files = await this.storage.list(numberId)
    const images = (list?.images ?? []).flatMap(image => {
      const file = files.find(item => item.id === image.id)
      return file ? [{ id: image.id, url: `/api/social/twitter/shinagaki/images/${numberId}/${file.name}` }] : []
    })
    return { images, missingCount: (list?.images.length ?? 0) - images.length }
  }

  async gallery(userId: string, boothId: string, refresh: boolean) {
    let booth = await this.booth(userId, boothId)
    if (!booth) return null
    if (!booth.username) return { images: [], missingCount: 0 }
    const username = booth.username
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
      const existing = this.pending.get(numberId)
      if (existing) await existing
      else {
        const task = this.refresh(boothId, username, numberId)
        this.pending.set(numberId, task)
        try { await task } finally { this.pending.delete(numberId) }
      }
      booth = await this.booth(userId, boothId)
      if (booth?.numberId !== numberId || booth.username?.toLowerCase() !== username.toLowerCase()) {
        throw new Error('社团 Twitter 账号已变更，请重试')
      }
    }
    return this.manifest(numberId, await this.lists.read(provider, numberId) ?? await this.lists.read('shinagaki', numberId))
  }

  private async refresh(boothId: string, username: string, numberId: string) {
    const currentCache = await this.lists.read(provider, numberId)
    const cached = currentCache ?? await this.lists.read('shinagaki', numberId)
    if (!this.source.shinagaki || !this.source.large) throw new Error('Twitter 数据源不支持品书采集')
    const fresh = currentCache && this.now().getTime() - currentCache.checkedAt.getTime() <= IMAGE_LIST_INTERVAL
    const files = await this.storage.list(numberId)
    if (fresh && currentCache.images.every(image => files.some(file => file.id === image.id))) return
    const fetched = fresh ? [] : await this.source.shinagaki(username, numberId, this.controller.signal)
    const images = fetched.length ? fetched.map(image => ({ ...image, publishedAt: image.publishedAt.toISOString() })) : cached?.images ?? []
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
        images, checkedAt: fresh ? currentCache.checkedAt : this.now(),
      })
    } finally { for (const file of staged) await file.clean() }
  }

  async close() {
    this.controller.abort()
    await Promise.allSettled(this.pending.values())
  }
}
