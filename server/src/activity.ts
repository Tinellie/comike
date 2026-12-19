import { AsyncLocalStorage } from 'node:async_hooks'
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Request, RequestHandler } from 'express'
import type { AuthUser } from './auth/repository.js'
import type { GlobalSettingsStore } from './globalSettings.js'
import { formatErrorForLog } from './errorFormat.js'

type Provider = 'pixiv' | 'twitter'
interface RecordedError {
  error: unknown
  raw?: unknown
}
interface Activity {
  log: ActivityLog
  username: string
  action: string
  detail: string
  counts: Map<Provider, Map<string, number>>
  errors: RecordedError[]
  reportedErrors: WeakSet<object>
  responseBody?: unknown
  pending: number
  finished: boolean
  status: number
}
interface ImageBatch {
  username: string
  detail: string
  total: number
  succeeded: number
  failed: number
  failureStatuses: Map<number, number>
  counts: Map<Provider, Map<string, number>>
  errors: Map<string, { headline: string; bodyLines: string[]; count: number }>
  startedAt: number
  timer: ReturnType<typeof setTimeout> | null
}
export interface ActivityLogOptions {
  imageBatchWindowMs?: number
  imageBatchMaxWaitMs?: number
  idleDividerMs?: number
}

const DEFAULT_IMAGE_BATCH_WINDOW_MS = 1500
const DEFAULT_IMAGE_BATCH_MAX_WAIT_MS = 5000
const DEFAULT_IDLE_DIVIDER_MS = 10 * 60_000
const IDLE_DIVIDER_LINE = '────────────────── IDLE ──────────────────'
const PAGE_DIVIDER_LINE = '=========================================='
const MAX_DISTINCT_ERRORS_PER_ENTRY = 3

const context = new AsyncLocalStorage<Activity>()

function clean(value: string) {
  return value.replace(/[\r\n\x00-\x1f\x7f]/g, ' ').slice(0, 500)
}

function mergeCounts(target: Map<Provider, Map<string, number>>, source: Map<Provider, Map<string, number>>) {
  for (const [provider, counts] of source) {
    const merged = target.get(provider) ?? new Map<string, number>()
    for (const [operation, count] of counts) {
      merged.set(operation, (merged.get(operation) ?? 0) + count)
    }
    target.set(provider, merged)
  }
}

function collectFormattedErrors(
  entries: RecordedError[],
  responseBody: unknown,
  status: number,
) {
  const deduped = new Map<string, { headline: string; bodyLines: string[]; count: number }>()
  const add = (error: unknown, raw?: unknown) => {
    const formatted = formatErrorForLog(error, raw)
    const key = `${formatted.headline}\0${formatted.bodyLines.join('\n')}`
    const existing = deduped.get(key)
    if (existing) {
      existing.count++
      return
    }
    if (deduped.size < MAX_DISTINCT_ERRORS_PER_ENTRY) {
      deduped.set(key, { ...formatted, count: 1 })
    }
  }
  for (const item of entries) add(item.error, item.raw)
  if (!entries.length && status >= 400 && responseBody !== undefined) {
    add(responseBody, responseBody)
  }
  return deduped
}

export class ActivityLog {
  private readonly usersDir: string
  private readonly setting: string
  private readonly settingsStore: GlobalSettingsStore | undefined
  private readonly imageBatchWindowMs: number
  private readonly imageBatchMaxWaitMs: number
  private readonly idleDividerMs: number
  private readonly imageBatches = new Map<string, ImageBatch>()
  private readonly idleStates = new Map<string, { timer: ReturnType<typeof setTimeout> | null; dividerWritten: boolean }>()
  private lastUser: string | null = null
  enabled = false

  constructor(directory: string, settingsStore?: GlobalSettingsStore, options: ActivityLogOptions = {}) {
    this.settingsStore = settingsStore
    this.imageBatchWindowMs = options.imageBatchWindowMs ?? DEFAULT_IMAGE_BATCH_WINDOW_MS
    this.imageBatchMaxWaitMs = options.imageBatchMaxWaitMs ?? DEFAULT_IMAGE_BATCH_MAX_WAIT_MS
    this.idleDividerMs = options.idleDividerMs ?? DEFAULT_IDLE_DIVIDER_MS
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    this.usersDir = join(directory, 'users')
    mkdirSync(this.usersDir, { recursive: true, mode: 0o700 })
    this.setting = join(directory, 'settings.json')
    if (existsSync(this.setting)) {
      const state: unknown = JSON.parse(readFileSync(this.setting, 'utf8'))
      if (!state || typeof state !== 'object' || !('enabled' in state) || typeof state.enabled !== 'boolean') {
        throw new Error('Invalid activity log settings')
      }
      this.enabled = state.enabled
    }
  }

  private normalizeUser(username: string): string {
    const cleaned = clean(username).trim()
    return cleaned || '访客'
  }

  private userFile(username: string): string {
    const normalized = this.normalizeUser(username)
    return join(this.usersDir, `${encodeURIComponent(normalized)}.log`)
  }

  listUsers(): string[] {
    if (!existsSync(this.usersDir)) return []
    const users: string[] = []
    for (const entry of readdirSync(this.usersDir)) {
      if (!entry.endsWith('.log')) continue
      try {
        users.push(decodeURIComponent(entry.slice(0, -4)))
      } catch {
        // Ignore malformed filenames.
      }
    }
    return users.sort((a, b) => a.localeCompare(b))
  }

  async syncFromStore() {
    if (!this.settingsStore) return
    const settings = await this.settingsStore.read()
    if (!settings.activityLogEnabled && this.enabled) {
      await this.settingsStore.setActivityLogEnabled(true)
    } else {
      this.enabled = settings.activityLogEnabled
    }
  }

  setEnabled(enabled: boolean) {
    if (!enabled) this.flush()
    const temporary = `${this.setting}.tmp`
    writeFileSync(temporary, JSON.stringify({ enabled }) + '\n', { mode: 0o600 })
    renameSync(temporary, this.setting)
    this.enabled = enabled
    if (this.settingsStore) void this.settingsStore.setActivityLogEnabled(enabled).catch(error => {
      console.error('Failed to persist activity log setting:', error)
    })
  }

  private clearIdleTimer(username?: string) {
    if (username !== undefined) {
      const state = this.idleStates.get(username)
      if (state?.timer) {
        clearTimeout(state.timer)
        state.timer = null
      }
      return
    }
    for (const state of this.idleStates.values()) {
      if (state.timer) {
        clearTimeout(state.timer)
        state.timer = null
      }
    }
  }

  private scheduleIdleDivider(username: string) {
    this.clearIdleTimer(username)
    if (!this.enabled || this.idleDividerMs <= 0) return
    let state = this.idleStates.get(username)
    if (!state) {
      state = { timer: null, dividerWritten: false }
      this.idleStates.set(username, state)
    }
    const file = this.userFile(username)
    state.timer = setTimeout(() => {
      state.timer = null
      if (!this.enabled || state.dividerWritten || !existsSync(file)) return
      state.dividerWritten = true
      this.writeLine(username, IDLE_DIVIDER_LINE, false, 'idle_divider')
    }, this.idleDividerMs)
    state.timer.unref?.()
  }

  private writeLine(
    username: string,
    line: string,
    isError = false,
    kind: 'normal' | 'idle_divider' | 'page_divider' = 'normal',
  ) {
    const normalized = this.normalizeUser(username)
    const file = this.userFile(normalized)
    appendFileSync(file, `${line}\n`, { mode: 0o600 })
    this.lastUser = normalized
    if (isError) console.error(line)
    else console.info(line)
    if (kind === 'idle_divider') {
      this.clearIdleTimer(normalized)
    } else {
      const state = this.idleStates.get(normalized) ?? { timer: null, dividerWritten: false }
      state.dividerWritten = false
      this.idleStates.set(normalized, state)
      this.scheduleIdleDivider(normalized)
    }
  }

  write(username: string, marker: string, detail: string) {
    if (!this.enabled) return
    const normalized = this.normalizeUser(username)
    if (marker === '[切换页面]' || marker === '[访问网站]') {
      const file = this.userFile(normalized)
      if (existsSync(file) && statSync(file).size > 0) {
        this.writeLine(normalized, PAGE_DIVIDER_LINE, false, 'page_divider')
      }
    }
    const timestamp = new Date().toLocaleString('sv-SE', { hour12: false })
    const line = `${timestamp} ${normalized} ${marker} ${clean(detail)}`
    this.writeLine(normalized, line)
  }

  writeFormattedError(username: string, headline: string, bodyLines: string[], repeatCount = 1) {
    if (!this.enabled) return
    const normalized = this.normalizeUser(username)
    const timestamp = new Date().toLocaleString('sv-SE', { hour12: false })
    const suffix = repeatCount > 1 ? ` (× ${repeatCount})` : ''
    this.writeLine(normalized, `${timestamp} ${normalized} [错误详情] ${clean(headline)}${suffix}`, true)
    for (const bodyLine of bodyLines) {
      this.writeLine(normalized, `  | ${bodyLine}`, true)
    }
  }

  writeError(username: string, error: unknown, raw?: unknown) {
    if (!this.enabled) return
    const formatted = formatErrorForLog(error, raw)
    this.writeFormattedError(username, formatted.headline, formatted.bodyLines)
  }

  recordImageActivity(activity: Activity) {
    if (!this.enabled) return
    const key = `${activity.username}\0${activity.detail}`
    let batch = this.imageBatches.get(key)
    if (!batch) {
      batch = {
        username: activity.username,
        detail: activity.detail,
        total: 0,
        succeeded: 0,
        failed: 0,
        failureStatuses: new Map(),
        counts: new Map(),
        errors: new Map(),
        startedAt: Date.now(),
        timer: null,
      }
      this.imageBatches.set(key, batch)
    }
    batch.total++
    if (activity.status >= 400) {
      batch.failed++
      batch.failureStatuses.set(activity.status, (batch.failureStatuses.get(activity.status) ?? 0) + 1)
    } else {
      batch.succeeded++
    }
    mergeCounts(batch.counts, activity.counts)
    const formattedErrors = collectFormattedErrors(activity.errors, activity.responseBody, activity.status)
    for (const [errorKey, info] of formattedErrors) {
      const existing = batch.errors.get(errorKey)
      if (existing) {
        existing.count += info.count
      } else if (batch.errors.size < MAX_DISTINCT_ERRORS_PER_ENTRY) {
        batch.errors.set(errorKey, { ...info })
      }
    }
    if (batch.timer) {
      clearTimeout(batch.timer)
      batch.timer = null
    }
    if (this.imageBatchWindowMs <= 0) {
      this.flushImageBatch(key)
      return
    }
    const elapsed = Date.now() - batch.startedAt
    const remainingMax = Math.max(0, this.imageBatchMaxWaitMs - elapsed)
    const delay = Math.min(this.imageBatchWindowMs, remainingMax)
    if (delay === 0) {
      this.flushImageBatch(key)
      return
    }
    batch.timer = setTimeout(() => this.flushImageBatch(key), delay)
    batch.timer.unref?.()
  }

  private flushImageBatch(key: string) {
    const batch = this.imageBatches.get(key)
    if (!batch) return
    if (batch.timer) {
      clearTimeout(batch.timer)
      batch.timer = null
    }
    this.imageBatches.delete(key)
    if (!this.enabled) return
    try {
      let summary = `${batch.detail} ${batch.total} 张`
      if (batch.failed > 0) {
        const statusSummary = [...batch.failureStatuses].map(([status, count]) => `HTTP ${status} × ${count}`).join('，')
        summary = batch.succeeded === 0
          ? `${summary}（全部失败：${statusSummary}）`
          : `${summary}（成功 ${batch.succeeded} 张，失败 ${batch.failed} 张：${statusSummary}）`
      }
      this.write(batch.username, '[加载图片]', summary)
      for (const info of batch.errors.values()) {
        this.writeFormattedError(batch.username, info.headline, info.bodyLines, info.count)
      }
      writeUpstreamSummary(this, batch.username, batch.counts)
    } catch (error) {
      console.error('Activity log image batch write failed:', error)
    }
  }

  flush() {
    this.clearIdleTimer()
    for (const key of [...this.imageBatches.keys()]) {
      this.flushImageBatch(key)
    }
    this.clearIdleTimer()
  }

  read(before?: number, after?: number, username?: string) {
    const targetUser = username !== undefined ? this.normalizeUser(username) : (this.lastUser ?? this.listUsers()[0])
    if (!targetUser) return { lines: [] as string[], start: 0, end: 0 }
    const file = this.userFile(targetUser)
    if (!existsSync(file)) return { lines: [] as string[], start: 0, end: 0 }
    const size = statSync(file).size
    let end = after === undefined ? (before === undefined ? size : Math.min(before, size)) : Math.min(after + 128 * 1024, size)
    const offset = after === undefined ? Math.max(0, end - 128 * 1024) : Math.min(after, size)
    const buffer = Buffer.alloc(end - offset)
    const fd = openSync(file, 'r')
    try { readSync(fd, buffer, 0, buffer.length, offset) } finally { closeSync(fd) }
    let atBoundary = offset === 0 || after !== undefined
    if (!atBoundary) {
      const previous = Buffer.alloc(1)
      const boundaryFd = openSync(file, 'r')
      try { readSync(boundaryFd, previous, 0, 1, offset - 1) } finally { closeSync(boundaryFd) }
      atBoundary = previous[0] === 10
    }
    const firstNewline = atBoundary ? -1 : buffer.indexOf(10)
    const skip = firstNewline >= 0 ? firstNewline + 1 : 0
    if (after !== undefined && end < size) {
      const lastNewline = buffer.lastIndexOf(10)
      if (lastNewline >= 0) end = offset + lastNewline + 1
    }
    const start = offset + skip
    const lines = buffer.subarray(skip, end - offset).toString('utf8').split('\n').filter(Boolean)
    return { lines, start, end }
  }
}

function writeUpstreamSummary(log: ActivityLog, username: string, allCounts: Map<Provider, Map<string, number>>) {
  for (const [provider, counts] of allCounts) {
    const total = [...counts.values()].reduce((a, b) => a + b, 0)
    const summary = [...counts].map(([label, count]) => `${label} ${count} 次`).join('、')
    log.write(username, `(${provider})`, `${summary}；共 ${total} 次`)
  }
}

function finish(activity: Activity) {
  if (!activity.finished || activity.pending) return
  try {
    if (activity.action === '加载图片') {
      activity.log.recordImageActivity(activity)
      return
    }
    activity.log.write(activity.username, `[${activity.action}]`,
      `${activity.detail}${activity.status >= 400 ? ` HTTP ${activity.status}` : ''}`)
    const formattedErrors = collectFormattedErrors(activity.errors, activity.responseBody, activity.status)
    for (const info of formattedErrors.values()) {
      activity.log.writeFormattedError(activity.username, info.headline, info.bodyLines, info.count)
    }
    writeUpstreamSummary(activity.log, activity.username, activity.counts)
  } catch (error) { console.error('Activity log write failed:', error) }
}

export function recordUpstream(provider: Provider, operation: string) {
  const activity = context.getStore()
  if (!activity || !activity.log.enabled) return
  const counts = activity.counts.get(provider) ?? new Map<string, number>()
  counts.set(operation, (counts.get(operation) ?? 0) + 1)
  activity.counts.set(provider, counts)
}

export function recordActivityDetail(marker: string, detail: string) {
  const activity = context.getStore()
  if (activity) {
    activity.log.write(activity.username, marker, detail)
  } else {
    console.info(`${marker} ${clean(detail)}`)
  }
}

export function recordActivityError(error: unknown, raw?: unknown) {
  const activity = context.getStore()
  if (!activity || !activity.log.enabled) return
  if (activity.finished) {
    if (error && typeof error === 'object') {
      if (activity.reportedErrors.has(error)) return
      activity.reportedErrors.add(error)
    }
    activity.log.writeError(activity.username, error, raw)
    return
  }
  if (error && typeof error === 'object') {
    const existing = activity.errors.find(item => item.error === error)
    if (existing) {
      if (existing.raw === undefined && raw !== undefined) existing.raw = raw
      return
    }
  }
  activity.errors.push(raw === undefined ? { error } : { error, raw })
}

export function trackActivityTask<T>(task: Promise<T>): Promise<T> {
  const activity = context.getStore()
  if (!activity) return task
  activity.pending++
  return task.finally(() => { activity.pending--; finish(activity) })
}

export function captureActivity() {
  const activity = context.getStore()
  if (activity) activity.pending++
  let done = false
  return {
    run<T>(callback: () => T): T { return activity ? context.run(activity, callback) : callback() },
    finish() {
      if (!activity || done) return
      done = true
      activity.pending--
      finish(activity)
    },
  }
}

function describe(req: Request): { action: string; detail: string } | null {
  const path = req.path
  let match = /^\/api\/booths\/(\d+)\/favorite$/.exec(path)
  if (req.method === 'PATCH' && match && req.body && Object.hasOwn(req.body, 'colour')) {
    const colour: unknown = req.body.colour
    return { action: '收藏', detail: `booth ${match[1]} ${colour === null ? '取消收藏' : `颜色 ${typeof colour === 'string' && /^#[\da-f]{6}$/i.test(colour) ? colour : '无效'}`}` }
  }
  if (req.method === 'GET' && /^\/api\/booths\/images\//.test(path)) return { action: '加载图片', detail: '社团图片' }
  match = /^\/api\/social\/(pixiv|twitter)\/(.+)$/.exec(path)
  if (match) {
    const provider = match[1]!
    const rest = match[2]!
    if (req.method === 'GET' && /^shinagaki\/images\//.test(rest)) return { action: '加载图片', detail: 'twitter 品书图片' }
    if (req.method === 'GET' && /^(?:live\/images|images)\//.test(rest)) {
      return { action: '加载图片', detail: `${provider} 缩略图` }
    }
    if (req.method === 'GET' && /^preview\//.test(rest)) {
      const parts = rest.split('/')
      return { action: '加载图片', detail: `${provider} 大图 booth ${/^\d{1,32}$/.test(parts[1] ?? '') ? parts[1] : '无效'}` }
    }
    if (req.method === 'GET' && /^live\/booths\/\d+$/.test(rest)) return { action: '加载画廊', detail: `${provider} booth ${rest.split('/').at(-1)}` }
    if (req.method === 'POST' && rest === 'start') return { action: '批量图片', detail: provider }
    if (req.method === 'POST' && rest === 'shinagaki/start') return { action: '品书检测', detail: '批量' }
    if (req.method === 'POST' && rest === 'shinagaki/history/clear') return { action: '品书检测', detail: '清除历史记录' }
    if (req.method === 'POST' && /^shinagaki\/booths\/\d+$/.test(rest)) return { action: '品书检测', detail: `booth ${rest.split('/').at(-1)}` }
  }
  if (req.method === 'POST' && path === '/api/import/twitter/start') return { action: '导入关注', detail: 'Twitter' }
  if (req.method === 'POST' && path === '/api/booths/twitter-completion/start') return { action: '补全账号', detail: 'Pixiv → Twitter' }
  if (req.method === 'PUT' && path === '/api/map/hall-transforms.json') return { action: '地图设置', detail: '保存展厅位置' }
  if (req.method === 'PUT' && path === '/api/colours') return { action: '网站设置', detail: '调整收藏颜色顺序' }
  if (req.method === 'PATCH' && path === '/api/colours/coefficient') {
    const colour = typeof req.body?.colour === 'string' && /^#[\da-f]{6}$/i.test(req.body.colour) ? req.body.colour : '无效'
    const value = typeof req.body?.coefficient === 'number' && Number.isFinite(req.body.coefficient) ? String(req.body.coefficient) : '无效'
    return { action: '地图设置', detail: `颜色 ${colour} 系数 ${value}` }
  }
  return null
}

export function activityMiddleware(log: ActivityLog, currentUser: (req: Request) => Promise<AuthUser | null>): RequestHandler {
  return async (req, res, next) => {
    const description = log.enabled && describe(req)
    if (!description) { next(); return }
    let username = '访客'
    try { username = (await currentUser(req))?.username ?? '访客' }
    catch (error) { console.error('Activity identity lookup failed:', error); username = '身份不可用' }
    const activity: Activity = {
      log, username, ...description, counts: new Map(), errors: [], reportedErrors: new WeakSet(), pending: 0, finished: false, status: 0,
    }
    const originalJson = res.json.bind(res)
    res.json = ((body: unknown) => {
      if (res.statusCode >= 400 && activity.responseBody === undefined) activity.responseBody = body
      return originalJson(body)
    }) as typeof res.json
    const originalSend = res.send.bind(res)
    res.send = ((body?: unknown) => {
      if (res.statusCode >= 400 && activity.responseBody === undefined && !Buffer.isBuffer(body)) {
        activity.responseBody = body
      }
      return originalSend(body)
    }) as typeof res.send
    res.once('finish', () => { activity.status = res.statusCode; activity.finished = true; finish(activity) })
    context.run(activity, next)
  }
}
