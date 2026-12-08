import type { TwitterFollowingSource } from '../social/twitter/source.js'
import type { TwitterFavoritesStore } from './repository.js'
import { ImportConflictError } from './service.js'
import { trackActivityTask } from '../activity.js'

export interface TwitterImportStatus {
  status: 'idle' | 'crawling' | 'saving' | 'succeeded' | 'failed'
  page: number
  following: number
  total: number
  added: number
  message: string | null
}
const idle = (): TwitterImportStatus => ({ status: 'idle', page: 0, following: 0, total: 0, added: 0, message: null })
interface Job {
  state: TwitterImportStatus
  controller: AbortController
  active: boolean
  task: Promise<void>
  updatedAt: number
}

export class TwitterFavoritesService {
  private readonly jobs = new Map<string, Job>()
  private readonly store: TwitterFavoritesStore
  private readonly source: TwitterFollowingSource
  private readonly timeoutMs: number
  private closing = false
  constructor(
    store: TwitterFavoritesStore,
    source: TwitterFollowingSource,
    timeoutMs = 15 * 60 * 1000,
  ) {
    this.store = store
    this.source = source
    this.timeoutMs = timeoutMs
  }

  status(userId: string): TwitterImportStatus {
    this.prune()
    return { ...(this.jobs.get(userId)?.state ?? idle()) }
  }

  start(userId: string, username: string): TwitterImportStatus {
    this.prune()
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(username)) throw new Error('Twitter 用户名无效')
    if (this.closing) throw new ImportConflictError('服务正在关闭')
    if ([...this.jobs.values()].some(job => job.active)) throw new ImportConflictError('Twitter 关注导入正在进行中，请稍后重试')
    const job: Job = {
      state: { ...idle(), status: 'crawling' }, controller: new AbortController(),
      active: true, task: Promise.resolve(), updatedAt: Date.now(),
    }
    this.jobs.set(userId, job)
    job.task = trackActivityTask(this.run(userId, username, job))
    return this.status(userId)
  }

  private async run(userId: string, username: string, job: Job) {
    const timeout = setTimeout(() => job.controller.abort(new Error('Twitter 关注导入超时，未保存收藏')), this.timeoutMs)
    timeout.unref()
    const signal = job.controller.signal
    try {
      const following = await this.source.following(username, signal, (page, count, total) => {
        job.state.page = page; job.state.following = count; job.state.total = total
      })
      signal.throwIfAborted()
      // JSON prevents terminal inspection from truncating the requested full test list.
      console.info('Twitter following import list:', JSON.stringify({ username, following }))
      job.state.following = following.length
      clearTimeout(timeout)
      job.state.status = 'saving'
      job.state.added = await this.store.addTwitterFollowing(userId, following)
      job.state.status = 'succeeded'
      job.state.message = `新增 ${job.state.added} 个 booth 收藏`
    } catch (error) {
      const failure: unknown = signal.aborted ? signal.reason : error
      console.error('Twitter favorites import failed:', failure)
      job.state.status = 'failed'
      job.state.message = failure instanceof Error ? failure.message : 'Twitter 关注导入失败，未保存收藏'
    } finally {
      clearTimeout(timeout)
      job.active = false
      job.updatedAt = Date.now()
    }
  }

  private prune() {
    for (const [userId, job] of this.jobs) {
      if (!job.active && Date.now() - job.updatedAt > 60 * 60 * 1000) this.jobs.delete(userId)
    }
  }

  async close() {
    this.closing = true
    for (const job of this.jobs.values()) {
      if (job.active && job.state.status === 'crawling') job.controller.abort(new Error('服务正在关闭，未保存收藏'))
    }
    await Promise.all([...this.jobs.values()].map(job => job.task))
    await this.source.close?.()
  }
}
