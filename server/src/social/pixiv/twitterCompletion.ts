import type { MysqlBoothRepository } from '../../booths/repository.js'
import type { PixivAppSource } from './appSource.js'
import { PixivAccessError } from './source.js'
import { randomUUID } from 'node:crypto'
import { captureActivity } from '../../activity.js'

type Store = Pick<MysqlBoothRepository, 'twitterCompletionCandidates' | 'completeTwitter' | 'recordPixivTwitterAbsence'>
type Source = Pick<PixivAppSource, 'twitter' | 'warning'>
export class TwitterCompletionConflictError extends Error {}

export interface TwitterCompletionStatus {
  jobId: string
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  total: number
  completed: number
  updated: number
  skipped: number
  failed: number
  changes: { id: string; pixivId: string; twitterId: string }[]
  message: string | null
}
interface Job {
  owner: string
  boothIds: readonly string[]
  state: TwitterCompletionStatus
  finishedAt: number | null
  activity: ReturnType<typeof captureActivity>
}

export class TwitterCompletionService {
  private readonly store: Store
  private readonly source: Source
  private readonly controller = new AbortController()
  private task: Promise<void> | null = null
  private readonly jobs = new Map<string, Job>()

  constructor(store: Store, source: Source) { this.store = store; this.source = source }

  status(jobId: string, owner: string) {
    const job = this.jobs.get(jobId)
    if (!job || job.owner !== owner) return null
    return { ...job.state, changes: job.state.changes.map(change => ({ ...change })),
      warning: job.state.status === 'running' ? this.source.warning() : null }
  }

  start(owner: string, boothIds: readonly string[]) {
    if (this.controller.signal.aborted) throw new TwitterCompletionConflictError('服务正在关闭')
    for (const [id, job] of this.jobs) {
      if (job.finishedAt !== null && job.finishedAt < Date.now() - 5 * 60_000) this.jobs.delete(id)
    }
    if (this.jobs.size >= 128) throw new TwitterCompletionConflictError('Twitter 补全队列已满，请稍后重试')
    const jobId = randomUUID()
    this.jobs.set(jobId, { owner, boothIds: [...new Set(boothIds)], finishedAt: null, activity: captureActivity(), state: {
      jobId, status: 'queued', total: 0, completed: 0, updated: 0, skipped: 0, failed: 0, changes: [], message: null,
    } })
    if (!this.task) this.task = this.drain().finally(() => { this.task = null })
    return jobId
  }

  private async drain() {
    while (true) {
      const job = [...this.jobs.values()].find(job => job.state.status === 'queued')
      if (!job) return
      if (!await job.activity.run(() => this.run(job))) {
        for (const pending of this.jobs.values()) {
          if (pending.state.status !== 'queued') continue
          pending.state.status = 'failed'
          pending.state.message = job.state.message
          pending.finishedAt = Date.now()
          pending.activity.finish()
        }
        return
      }
    }
  }

  private async run(job: Job): Promise<boolean> {
    const state = job.state
    state.status = 'running'
    try {
      const candidates = await this.store.twitterCompletionCandidates(job.boothIds)
      this.controller.signal.throwIfAborted()
      const groups = new Map<string, string[]>()
      for (const { id, pixivId } of candidates) {
        const ids = groups.get(pixivId) ?? []
        ids.push(id)
        groups.set(pixivId, ids)
      }
      state.total = groups.size
      for (const [pixivId, boothIds] of groups) {
        this.controller.signal.throwIfAborted()
        let writing = false
        try {
          const twitter = await this.source.twitter(pixivId, this.controller.signal)
          this.controller.signal.throwIfAborted()
          writing = true
          if (twitter) {
            const changes = await this.store.completeTwitter(boothIds, pixivId, twitter)
            state.changes.push(...changes)
            state.updated += changes.length
          } else {
            await this.store.recordPixivTwitterAbsence(pixivId)
            state.skipped++
          }
        } catch (error) {
          state.failed++
          if (writing || error instanceof PixivAccessError || this.controller.signal.aborted) throw error
          console.error('Twitter completion account failed:', pixivId, error)
        } finally { state.completed++ }
      }
      state.status = state.failed ? 'failed' : 'succeeded'
      state.message = state.failed ? '部分 Twitter 账号补全失败，请重试或检查服务端日志' : null
      return true
    } catch (error) {
      console.error('Twitter completion job failed:', error)
      state.status = 'failed'
      state.message = error instanceof Error ? error.message : 'Twitter 补全失败，请检查服务端日志'
      return false
    } finally {
      job.finishedAt = Date.now()
      job.activity.finish()
    }
  }

  async close() { this.controller.abort(new Error('服务正在关闭，Twitter 补全已停止')); await this.task }
}
