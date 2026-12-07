import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import express from 'express'
import mysql from 'mysql2/promise'
import { refill, TwitterAccountPool, TwitterAccountUnavailableError, TwitterQuotaError } from '../src/social/twitter/accounts.js'
import { createApp } from '../src/app.js'
import { tokenHash } from '../src/auth/routes.js'
import { MemoryAuthStore } from './authFixture.js'

test('quota restores whole credits without banking idle time', () => {
  const start = new Date('2026-01-01T00:00:00Z')
  const at = (seconds: number) => new Date(start.getTime() + seconds * 1000)
  assert.deepEqual(refill(5, start, 120_000, at(119)), { count: 5, at: start })
  assert.deepEqual(refill(5, start, 120_000, at(250)), { count: 3, at: at(240) })
  assert.deepEqual(refill(1, start, 120_000, at(1000)), { count: 0, at: at(1000) })
})

test('update overwrites undecryptable api_key without failing', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'comike-key-overwrite-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const rows = new Map<number, { id: number; api_key: string | null; enabled: number; usage_count: number; locked: number; refill_at: string; admin_warning_at: string | null; admin_warning_user_id: string | null }>()
  for (let id = 1; id <= 3; id++) {
    rows.set(id, { id, api_key: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', enabled: 1, usage_count: 0, locked: 0, refill_at: '2026-01-01 00:00:00.000', admin_warning_at: null, admin_warning_user_id: null })
  }
  const exec = async (sql: string, params: unknown[] = []) => {
    if (sql.includes('SELECT') && sql.includes('WHERE id = ?')) {
      const row = rows.get(Number(params[0]))
      return [[row].filter(Boolean), []]
    }
    if (sql.includes('UPDATE twitter_accounts SET api_key = ?, enabled = ? WHERE id = ?')) {
      const row = rows.get(Number(params[2]))!
      row.api_key = (params[0] as string | null) ?? null
      row.enabled = params[1] ? 1 : 0
    }
    return [{ affectedRows: 1 }, []]
  }
  const fakePool = {
    execute: exec,
    getConnection: async () => ({
      beginTransaction: async () => {},
      execute: exec,
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    }),
  } as unknown as mysql.Pool

  const pool = new TwitterAccountPool(fakePool, dir, [undefined, undefined, undefined])
  await pool.update(1, undefined, false)
  assert.equal(rows.get(1)?.enabled, 0)
  assert.equal(rows.get(1)?.api_key, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=')

  await pool.update(1, 'new-fresh-key', true)
  assert.equal(rows.get(1)?.enabled, 1)
  assert.notEqual(rows.get(1)?.api_key, 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=')
})

const databaseUrl = process.env.COMIKE_TEST_MYSQL_URL
test('account rotation, cooldown, user quotas and concurrent reservations', { skip: !databaseUrl }, async t => {
  assert.ok(databaseUrl)
  const url = new URL(databaseUrl)
  assert.equal(url.hostname, '127.0.0.1')
  assert.equal(url.port, '58081')
  assert.equal(url.pathname, '/comike_quota_test')
  const db = mysql.createPool(databaseUrl)
  const root = await mkdtemp(join(tmpdir(), 'comike-quota-'))
  const accounts = new TwitterAccountPool(db, root, ['key-one', 'key-two', 'key-three'])
  const app = express()
  let releaseDelayed: (() => void) | undefined
  let notifyStarted: (() => void) | undefined
  const delayedStarted = new Promise<void>(resolve => { notifyStarted = resolve })
  app.use(accounts.middleware(async req => {
    const identity = req.get('x-identity')
    if (!identity) return null
    const admin = identity === 'admin'
    return { id: identity, username: identity, isAdmin: admin, permissionLevel: admin ? 2 : identity === 'verified' ? 1 : 0 }
  }))
  app.get('/call', async (req, res) => {
    try {
      const key = await accounts.run(async key => {
        if (req.query.delayed && key === 'key-one') {
          await new Promise<void>(resolve => { releaseDelayed = resolve; notifyStarted?.() })
          throw { status: 429 }
        }
        if (req.query.rate === 'all' || (req.query.rate && key === 'key-one')) throw { status: 429 }
        return key
      })
      res.json({ key })
    } catch (error) {
      if (error instanceof TwitterQuotaError) res.status(429).json({ retryAfter: error.retryAfter })
      else if (error instanceof TwitterAccountUnavailableError) res.sendStatus(503)
      else throw error
    }
  })
  const auth = new MemoryAuthStore()
  for (const [name, token, admin] of [['admin', 'a', true], ['user', 'b', false]] as const) {
    auth.users.set(name, { id: name, username: name, isAdmin: admin, passwordHash: '' })
    auth.sessions.set(tokenHash(token.repeat(64)), { userId: name, expiresAt: new Date(Date.now() + 60_000) })
  }
  app.use(createApp({ checkDatabase: async () => {}, authStore: auth, twitterAccounts: accounts }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await db.end()
    await rm(root, { recursive: true, force: true })
  })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/call`
  const adminUrl = base.replace('/call', '/api/admin/twitter-accounts')
  const cookie = (token: string) => `comike_session=${token.repeat(64)}`
  const call = (identity?: string, rate = false) => fetch(`${base}${rate ? '?rate=1' : ''}`, {
    headers: identity ? { 'x-identity': identity } : {},
  })
  await db.query('DELETE FROM twitter_accounts')
  await db.query('DELETE FROM twitter_user_usage')
  assert.equal((await fetch(adminUrl)).status, 401)
  assert.equal((await fetch(adminUrl, { headers: { cookie: cookie('b') } })).status, 403)
  assert.equal((await fetch(`${adminUrl}/1`, {
    method: 'PUT', headers: { cookie: cookie('b'), 'content-type': 'application/json' },
    body: JSON.stringify({ key: 'unauthorized-key', enabled: true }),
  })).status, 403)
  const adminStatus = await fetch(adminUrl, { headers: { cookie: cookie('a') } })
  assert.equal(adminStatus.status, 200)
  const statusText = await adminStatus.text()
  assert.ok(!statusText.includes('key-one') && !statusText.includes('api_key'))
  assert.equal((await fetch(`${adminUrl}/1`, {
    method: 'PUT', headers: { cookie: cookie('a'), 'content-type': 'application/json', origin: 'https://other.invalid' },
    body: JSON.stringify({ enabled: true }),
  })).status, 403)
  for (let i = 0; i < 5; i++) assert.equal((await call('new-user')).status, 200)
  assert.equal((await call('new-user')).status, 429)
  await db.query('UPDATE twitter_user_usage SET refill_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 10 MINUTE)')
  assert.equal((await call('new-user')).status, 200)
  assert.equal((await call('new-user')).status, 429)

  for (let i = 0; i < 5; i++) assert.equal((await call()).status, 200)
  assert.equal((await call()).status, 429)
  await db.query('UPDATE twitter_user_usage SET refill_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 30 MINUTE)')
  assert.equal((await call()).status, 200)
  assert.equal((await call()).status, 429)

  for (let i = 0; i < 20; i++) assert.equal((await call('verified')).status, 200)
  assert.equal((await call('verified')).status, 429)
  await db.query('UPDATE twitter_user_usage SET refill_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 2 MINUTE)')
  assert.equal((await call('verified')).status, 200)
  assert.equal((await call('verified')).status, 429)

  await db.query('UPDATE twitter_accounts SET usage_count = 0, locked = false, refill_at = UTC_TIMESTAMP(3)')
  const responses = await Promise.all(Array.from({ length: 45 }, () => call('admin')))
  assert.ok(responses.every(response => response.status === 200))
  const counts = (await Promise.all(responses.map(response => response.json() as Promise<{ key: string }>)))
    .reduce<Record<string, number>>((result, value) => ({ ...result, [value.key]: (result[value.key] ?? 0) + 1 }), {})
  assert.deepEqual(counts, { 'key-one': 30, 'key-two': 15 })
  let state = await accounts.status('admin')
  assert.equal(state[0]?.usage, 30)
  assert.equal(state[0]?.locked, true)
  await db.query('UPDATE twitter_accounts SET refill_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 20 MINUTE) WHERE id = 1')
  state = await accounts.status('admin')
  assert.equal(state[0]?.usage, 20)
  assert.equal(state[0]?.locked, true)
  await db.query('UPDATE twitter_accounts SET refill_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 22 MINUTE) WHERE id = 1')
  state = await accounts.status('admin')
  assert.equal(state[0]?.usage, 19)
  assert.equal(state[0]?.locked, false)

  await db.query('UPDATE twitter_accounts SET usage_count = 0, locked = false, refill_at = UTC_TIMESTAMP(3)')
  const delayed = fetch(`${base}?delayed=1`, { headers: { 'x-identity': 'admin' } })
  await delayedStarted
  await accounts.update(1, 'replacement', true)
  assert.ok(releaseDelayed)
  releaseDelayed()
  assert.equal((await delayed).status, 200)
  state = await accounts.status('admin')
  assert.equal(state[0]?.usage, 1)
  assert.equal(state[0]?.locked, false)
  await accounts.update(1, 'key-one', true)
  await db.query('UPDATE twitter_accounts SET usage_count = 0, locked = false, refill_at = UTC_TIMESTAMP(3)')

  const retry = await call('admin', true)
  assert.equal(retry.status, 200)
  assert.equal((await retry.json()).key, 'key-two')
  state = await accounts.status('admin')
  assert.equal(state[0]?.usage, 40)
  assert.equal(state[0]?.locked, true)
  assert.ok(state[0]?.warningAt)
  assert.equal((await accounts.status('other-admin'))[0]?.warningAt, null)
  const [stored] = await db.query<mysql.RowDataPacket[]>('SELECT api_key FROM twitter_accounts WHERE id = 1')
  assert.notEqual(stored[0]?.api_key, 'key-one')
  await accounts.update(1, 'key-one', true)
  assert.equal((await accounts.status('admin'))[0]?.usage, 40)
  await accounts.update(1, 'replacement', true)
  assert.equal((await accounts.status('admin'))[0]?.usage, 40)

  await db.query('UPDATE twitter_accounts SET usage_count = 0, locked = false, refill_at = UTC_TIMESTAMP(3)')
  const allLimited = await fetch(`${base}?rate=all`, { headers: { 'x-identity': 'admin' } })
  assert.equal(allLimited.status, 429)
  assert.ok((await allLimited.json()).retryAfter >= 2500)
  for (let id = 1; id <= 3; id++) await accounts.update(id, undefined, false)
  const [before] = await db.query<mysql.RowDataPacket[]>('SELECT COUNT(*) AS count FROM twitter_user_usage')
  assert.equal((await call('unavailable-user')).status, 503)
  const [after] = await db.query<mysql.RowDataPacket[]>('SELECT COUNT(*) AS count FROM twitter_user_usage')
  assert.equal(after[0]?.count, before[0]?.count)

  // Overwriting an undecryptable api_key (e.g. restored from another machine) succeeds without 500
  await db.query('UPDATE twitter_accounts SET api_key = ?, usage_count = 0, locked = false, enabled = true WHERE id = 1', ['AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='])
  await accounts.update(1, undefined, false)
  await accounts.update(1, 'recovered-key', true)
  const recovered = await call('admin')
  assert.equal(recovered.status, 200)
  assert.equal((await recovered.json()).key, 'recovered-key')
})
