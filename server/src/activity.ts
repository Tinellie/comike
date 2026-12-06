import { AsyncLocalStorage } from 'node:async_hooks'
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Request, RequestHandler } from 'express'
import type { AuthUser } from './auth/repository.js'
import type { GlobalSettingsStore } from './globalSettings.js'

type Provider = 'pixiv' | 'twitter'
interface Activity {
  log: ActivityLog
  username: string
  action: string
  detail: string
  counts: Map<Provider, Map<string, number>>
  pending: number
  finished: boolean
  status: number
}
const context = new AsyncLocalStorage<Activity>()

function clean(value: string) {
  return value.replace(/[\r\n\x00-\x1f\x7f]/g, ' ').slice(0, 500)
}

export class ActivityLog {
  private readonly file: string
  private readonly setting: string
  private readonly settingsStore: GlobalSettingsStore | undefined
  enabled = false

  constructor(directory: string, settingsStore?: GlobalSettingsStore) {
    this.settingsStore = settingsStore
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    this.file = join(directory, 'activity.log')
    this.setting = join(directory, 'settings.json')
    if (existsSync(this.setting)) {
      const state: unknown = JSON.parse(readFileSync(this.setting, 'utf8'))
      if (!state || typeof state !== 'object' || !('enabled' in state) || typeof state.enabled !== 'boolean') {
        throw new Error('Invalid activity log settings')
      }
      this.enabled = state.enabled
    }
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
    const temporary = `${this.setting}.tmp`
    writeFileSync(temporary, JSON.stringify({ enabled }) + '\n', { mode: 0o600 })
    renameSync(temporary, this.setting)
    this.enabled = enabled
    if (this.settingsStore) void this.settingsStore.setActivityLogEnabled(enabled).catch(error => {
      console.error('Failed to persist activity log setting:', error)
    })
  }

  write(username: string, marker: string, detail: string) {
    if (!this.enabled) return
    const timestamp = new Date().toLocaleString('sv-SE', { hour12: false })
    const line = `${timestamp} ${clean(username)} ${marker} ${clean(detail)}`
    appendFileSync(this.file, `${line}\n`, { mode: 0o600 })
    console.info(line)
  }

  read(before?: number, after?: number) {
    if (!existsSync(this.file)) return { lines: [] as string[], start: 0, end: 0 }
    const size = statSync(this.file).size
    let end = after === undefined ? (before === undefined ? size : Math.min(before, size)) : Math.min(after + 128 * 1024, size)
    const offset = after === undefined ? Math.max(0, end - 128 * 1024) : Math.min(after, size)
    const buffer = Buffer.alloc(end - offset)
    const fd = openSync(this.file, 'r')
    try { readSync(fd, buffer, 0, buffer.length, offset) } finally { closeSync(fd) }
    let atBoundary = offset === 0 || after !== undefined
    if (!atBoundary) {
      const previous = Buffer.alloc(1)
      const boundaryFd = openSync(this.file, 'r')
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

function finish(activity: Activity) {
  if (!activity.finished || activity.pending) return
  try {
    activity.log.write(activity.username, `[${activity.action}]`,
      `${activity.detail}${activity.status >= 400 ? ` HTTP ${activity.status}` : ''}`)
    for (const [provider, counts] of activity.counts) {
      const total = [...counts.values()].reduce((a, b) => a + b, 0)
      const summary = [...counts].map(([label, count]) => `${label} ${count} 次`).join('、')
      activity.log.write(activity.username, `(${provider})`, `${summary}；共 ${total} 次`)
    }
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
      log, username, ...description, counts: new Map(), pending: 0, finished: false, status: 0,
    }
    res.once('finish', () => { activity.status = res.statusCode; activity.finished = true; finish(activity) })
    context.run(activity, next)
  }
}
