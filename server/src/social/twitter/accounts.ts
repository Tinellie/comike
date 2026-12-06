import { AsyncLocalStorage } from 'node:async_hooks'
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise'
import type { Request, RequestHandler } from 'express'
import type { AuthUser } from '../../auth/repository.js'
import { TwitterAccessError } from './errors.js'

interface Actor { id: string; userId?: string; level: 0 | 1 | 2 }
const actors = new AsyncLocalStorage<Actor>()
const accountInterval = 2 * 60_000
export function isTwitterAdmin() { return actors.getStore()?.level === 2 }

interface AccountRow extends RowDataPacket {
  id: number
  api_key: string | null
  enabled: number
  usage_count: number
  locked: number
  refill_at: string
  admin_warning_at: string | null
  admin_warning_user_id: string | null
}
interface UsageRow extends RowDataPacket { usage_count: number; refill_at: string }

const utcString = (date: Date) => date.toISOString().replace('T', ' ').slice(0, 23)
const utcDate = (value: string) => new Date(`${value.replace(' ', 'T')}Z`)
const accountColumns = '*, CAST(refill_at AS CHAR) AS refill_at, CAST(admin_warning_at AS CHAR) AS admin_warning_at'

export class TwitterQuotaError extends TwitterAccessError {
  readonly retryAfter: number
  constructor(retryAfter: number) {
    super('操作过于频繁，请稍后重试')
    this.retryAfter = retryAfter
  }
}

export class TwitterAccountUnavailableError extends Error {
  constructor() { super('没有启用的 Twitter 账户，请在管理员面板配置') }
}

export function refill(count: number, last: Date, interval: number, now: Date) {
  const steps = Math.max(0, Math.floor((now.getTime() - last.getTime()) / interval))
  const remaining = Math.max(0, count - steps)
  return { count: remaining, at: remaining === 0 ? now : new Date(last.getTime() + steps * interval) }
}

export function adjustUsage(count: number, locked: boolean, last: Date, delta: number, now: Date) {
  const state = refill(count, last, accountInterval, now)
  const nextCount = Math.max(0, Math.min(1000, state.count + delta))
  const nextLocked = nextCount >= 30 || (locked && nextCount >= 20)
  return { count: nextCount, locked: nextLocked, at: nextCount === 0 ? now : state.at }
}

export class TwitterAccountPool {
  private readonly encryptionKey: Buffer
  private initialized: Promise<void> | undefined
  private readonly pool: Pool | undefined
  private readonly seeds: readonly (string | undefined)[]
  constructor(pool: Pool | undefined, directory: string, seeds: readonly (string | undefined)[]) {
    this.pool = pool
    this.seeds = seeds
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const file = join(directory, 'twitter-account.key')
    if (!existsSync(file)) {
      try { writeFileSync(file, randomBytes(32), { flag: 'wx', mode: 0o600 }) }
      catch (error) {
        if (!(error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST')) throw error
      }
    }
    this.encryptionKey = readFileSync(file)
    if (this.encryptionKey.length !== 32) throw new Error('Twitter account encryption key is invalid')
  }

  private database() {
    if (!this.pool) throw new Error('DATABASE_URL is not configured')
    return this.pool
  }
  private encrypt(value: string) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv)
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64')
  }
  private decrypt(value: string) {
    const data = Buffer.from(value, 'base64')
    if (data.length < 29) throw new Error('Invalid encrypted Twitter account')
    const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey, data.subarray(0, 12))
    decipher.setAuthTag(data.subarray(12, 28))
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8')
  }
  hashRegistrationIp(ip: string) {
    return createHmac('sha256', this.encryptionKey).update(`registration:${ip}`).digest('hex')
  }
  private async ensure() {
    if (!this.initialized) {
      this.initialized = (async () => {
        for (let id = 1; id <= 3; id++) {
          const value = this.seeds[id - 1]
          await this.database().execute(
            'INSERT IGNORE INTO twitter_accounts (id, api_key, enabled, usage_count, locked, refill_at) VALUES (?, ?, true, 0, false, ?)',
            [id, value ? this.encrypt(value) : null, utcString(new Date())])
        }
      })().catch(error => { this.initialized = undefined; throw error })
    }
    await this.initialized
  }
  middleware(currentUser: (request: Request) => Promise<AuthUser | null>): RequestHandler {
    return async (req, _res, next) => {
      try {
        const user = await currentUser(req)
        if (!user && !req.ip) throw new Error('Client IP is unavailable')
        const level = user ? (user.permissionLevel ?? (user.isAdmin ? 2 : 1)) : 0
        const identity = user ? `user:${user.id}` : `ip:${req.ip}`
        const id = createHmac('sha256', this.encryptionKey).update(identity).digest('hex')
        actors.run({ id, level, ...(user ? { userId: user.id } : {}) }, next)
      } catch (error) { next(error) }
    }
  }

  private async reserve(excluded: Set<number>) {
    await this.ensure()
    const actor = actors.getStore()
    if (!actor) throw new Error('Twitter request identity is missing')
    const connection = await this.database().getConnection()
    try {
      await connection.beginTransaction()
      const now = new Date()
      const interval = actor.userId ? (actor.level === 1 ? 2 : 10) * 60_000 : 30 * 60_000
      const limit = actor.userId && actor.level === 1 ? 20 : 5
      let usage: ReturnType<typeof refill> | undefined
      if (actor.level !== 2) {
        await connection.execute('INSERT IGNORE INTO twitter_user_usage (identity, usage_count, refill_at) VALUES (?, 0, ?)', [actor.id, utcString(now)])
        const [rows] = await connection.execute<UsageRow[]>('SELECT usage_count, CAST(refill_at AS CHAR) AS refill_at FROM twitter_user_usage WHERE identity = ? FOR UPDATE', [actor.id])
        const row = rows[0]
        if (!row) throw new Error('Twitter user quota is missing')
        usage = refill(row.usage_count, utcDate(row.refill_at), interval, now)
        if (usage.count >= limit) throw new TwitterQuotaError(Math.max(1,
          Math.ceil((usage.at.getTime() + (usage.count - limit + 1) * interval - now.getTime()) / 1000)))
      }
      const [rows] = await connection.query<AccountRow[]>(`SELECT ${accountColumns} FROM twitter_accounts ORDER BY id FOR UPDATE`)
      let selected: { row: AccountRow; state: ReturnType<typeof refill> } | undefined
      let earliest = Infinity
      let configured = false
      for (const row of rows) {
        const state = refill(row.usage_count, utcDate(row.refill_at), accountInterval, now)
        const locked = Boolean(row.locked) && state.count >= 20
        if (!row.enabled || !row.api_key) continue
        configured = true
        if (locked || state.count >= 30) {
          const target = locked ? 19 : 29
          earliest = Math.min(earliest, state.at.getTime() + (state.count - target) * accountInterval)
          continue
        }
        if (excluded.has(row.id)) continue
        selected = { row, state }
        break
      }
      if (!selected) {
        if (!configured) throw new TwitterAccountUnavailableError()
        const seconds = Number.isFinite(earliest) ? Math.max(1, Math.ceil((earliest - now.getTime()) / 1000)) : 120
        throw new TwitterQuotaError(seconds)
      }
      const count = selected.state.count + 1
      await connection.execute('UPDATE twitter_accounts SET usage_count = ?, refill_at = ?, locked = ? WHERE id = ?',
        [count, utcString(selected.state.at), count >= 30, selected.row.id])
      if (usage) await connection.execute('UPDATE twitter_user_usage SET usage_count = ?, refill_at = ? WHERE identity = ?',
        [usage.count + 1, utcString(usage.at), actor.id])
      const apiKey = this.decrypt(selected.row.api_key!)
      await connection.commit()
      return { id: selected.row.id, apiKey, version: selected.row.api_key! }
    } catch (error) {
      await connection.rollback()
      throw error
    } finally { connection.release() }
  }

  async run<T>(request: (key: string) => Promise<T>): Promise<T> {
    const excluded = new Set<number>()
    for (;;) {
      const account = await this.reserve(excluded)
      try { return await request(account.apiKey) } catch (error) {
        const record = error && typeof error === 'object' ? error as { status?: unknown; response?: { status?: unknown } } : undefined
        if (Number(record?.response?.status ?? record?.status) !== 429) throw error
        await this.lock(account.id, account.version)
        excluded.add(account.id)
      }
    }
  }

  private async lock(id: number, version: string) {
    const actor = actors.getStore()
    if (!actor) throw new Error('Twitter request identity is missing')
    const now = new Date()
    await this.database().execute(
      'UPDATE twitter_accounts SET usage_count = GREATEST(usage_count, 40), locked = true, refill_at = ?, admin_warning_at = CASE WHEN ? THEN ? ELSE admin_warning_at END, admin_warning_user_id = CASE WHEN ? THEN ? ELSE admin_warning_user_id END WHERE id = ? AND api_key = ?',
      [utcString(now), actor.level === 2, utcString(now), actor.level === 2, actor.userId ?? null, id, version])
  }

  async status(userId: string) {
    await this.ensure()
    const [rows] = await this.database().query<AccountRow[]>(`SELECT ${accountColumns} FROM twitter_accounts ORDER BY id`)
    const now = new Date()
    return rows.map(row => {
      const usage = refill(row.usage_count, utcDate(row.refill_at), accountInterval, now)
      return {
        id: row.id, configured: !!row.api_key, enabled: !!row.enabled, usage: usage.count,
        locked: !!row.locked && usage.count >= 20, nextRefill: usage.count ? new Date(usage.at.getTime() + accountInterval).toISOString() : null,
        warningAt: row.admin_warning_user_id === userId && row.admin_warning_at ? utcDate(row.admin_warning_at).toISOString() : null,
      }
    })
  }

  async update(id: number, key: string | undefined, enabled: boolean) {
    await this.ensure()
    const connection: PoolConnection = await this.database().getConnection()
    try {
      await connection.beginTransaction()
      const [rows] = await connection.execute<AccountRow[]>(`SELECT ${accountColumns} FROM twitter_accounts WHERE id = ? FOR UPDATE`, [id])
      const row = rows[0]
      if (!row) throw new Error('Twitter account not found')
      const changed = key !== undefined && (!row.api_key || this.decrypt(row.api_key) !== key)
      await connection.execute(
        'UPDATE twitter_accounts SET api_key = ?, enabled = ? WHERE id = ?',
        [changed ? this.encrypt(key!) : row.api_key, enabled, id])
      await connection.commit()
    } catch (error) { await connection.rollback(); throw error } finally { connection.release() }
  }

  async adjustUsage(id: number, delta: number) {
    await this.ensure()
    const connection: PoolConnection = await this.database().getConnection()
    try {
      await connection.beginTransaction()
      const [rows] = await connection.execute<AccountRow[]>(`SELECT ${accountColumns} FROM twitter_accounts WHERE id = ? FOR UPDATE`, [id])
      const row = rows[0]
      if (!row) throw new Error('Twitter account not found')
      const next = adjustUsage(row.usage_count, Boolean(row.locked), utcDate(row.refill_at), delta, new Date())
      await connection.execute(
        'UPDATE twitter_accounts SET usage_count = ?, locked = ?, refill_at = ? WHERE id = ?',
        [next.count, next.locked, utcString(next.at), id])
      await connection.commit()
    } catch (error) { await connection.rollback(); throw error } finally { connection.release() }
  }
}
