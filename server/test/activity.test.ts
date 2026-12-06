import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import express from 'express'
import { ActivityLog, activityMiddleware, recordUpstream, trackActivityTask } from '../src/activity.js'
import { createApp } from '../src/app.js'
import { tokenHash } from '../src/auth/routes.js'
import { MemoryAuthStore } from './authFixture.js'
import { TwitterCompletionService } from '../src/social/pixiv/twitterCompletion.js'

test('activity settings persist, logs are private, and events exclude unrelated request data', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'comike-activity-'))
  const log = new ActivityLog(directory)
  const store = new MemoryAuthStore()
  for (const [name, admin, token] of [['admin', true, 'a'], ['user', false, 'b']] as const) {
    store.users.set(name, { id: name, username: name, isAdmin: admin, passwordHash: '' })
    store.sessions.set(tokenHash(token.repeat(64)), { userId: name, expiresAt: new Date(Date.now() + 60_000) })
  }
  const server = createApp({ checkDatabase: async () => {}, authStore: store, activity: log }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await rm(directory, { recursive: true })
  })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/activity`
  const admin = { cookie: `comike_session=${'a'.repeat(64)}`, 'content-type': 'application/json' }
  const user = { cookie: `comike_session=${'b'.repeat(64)}`, 'content-type': 'application/json' }
  assert.equal((await fetch(base)).status, 401)
  assert.equal((await fetch(base, { headers: user })).status, 403)
  assert.equal((await fetch(base, { method: 'PUT', headers: user, body: '{"enabled":true}' })).status, 403)
  assert.equal((await fetch(`${base}/event`, { method: 'POST', headers: user, body: '{"action":"访问网站","detail":"/"}' })).status, 204)
  assert.deepEqual(log.read().lines, [])
  assert.equal((await fetch(base, { method: 'PUT', headers: admin, body: '{"enabled":true}' })).status, 200)
  assert.equal(new ActivityLog(directory).enabled, true)
  assert.equal((await fetch(`${base}/event`, { method: 'POST', headers: user,
    body: JSON.stringify({ action: '查看详情', detail: 'booth 123\nextra' }) })).status, 204)
  assert.equal((await fetch(`${base}/event`, { method: 'POST', headers: user,
    body: JSON.stringify({ action: '访问网站', detail: '/', password: 'secret' }) })).status, 400)
  const data = await (await fetch(base, { headers: admin })).json() as { lines: string[]; enabled: boolean }
  assert.equal(data.enabled, true)
  assert.equal(data.lines.length, 1)
  assert.match(data.lines[0]!, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d user \[查看详情\] booth 123 extra$/)
  assert.doesNotMatch(await readFile(join(directory, 'activity.log'), 'utf8'), /secret|comike_session/)
  assert.equal((await fetch(base, { method: 'PUT', headers: admin, body: '{"enabled":false}' })).status, 200)
  assert.equal(new ActivityLog(directory).enabled, false)
})

test('async actions summarize upstream calls once after work completes', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'comike-activity-job-'))
  const log = new ActivityLog(directory)
  log.setEnabled(true)
  let release!: () => void
  const barrier = new Promise<void>(resolve => { release = resolve })
  const app = express()
  app.use(activityMiddleware(log, async () => ({ id: '1', username: 'alice', isAdmin: false })))
  app.post('/api/social/twitter/start', (_req, res) => {
    void trackActivityTask((async () => {
      recordUpstream('twitter', '查询用户')
      await barrier
      recordUpstream('twitter', '查询时间线')
      recordUpstream('twitter', '查询时间线')
    })())
    res.sendStatus(202)
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    release()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await rm(directory, { recursive: true })
  })
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/social/twitter/start`
  assert.equal((await fetch(url, { method: 'POST' })).status, 202)
  assert.deepEqual(log.read().lines, [])
  release()
  await new Promise<void>(resolve => setImmediate(resolve))
  const lines = log.read().lines
  assert.equal(lines.length, 2)
  assert.match(lines[0]!, /alice \[批量图片\] twitter/)
  assert.match(lines[1]!, /alice \(twitter\) 查询用户 1 次、查询时间线 2 次；共 3 次/)
})

test('log pages retain every UTF-8 line across byte boundaries', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'comike-activity-pages-'))
  t.after(() => rm(directory, { recursive: true }))
  const log = new ActivityLog(directory)
  log.setEnabled(true)
  const output = Array.from({ length: 3500 }, (_, index) => `测试 ${index}`)
  t.mock.method(console, 'info', () => {})
  for (const line of output) log.write('u', '[测试]', line)
  const newest = log.read()
  const older = log.read(newest.start)
  assert.equal(older.start, 0)
  const lines = [...older.lines, ...newest.lines]
  assert.equal(lines.length, output.length)
  assert.deepEqual(lines.map(line => line.split('[测试] ')[1]), output)
  const first = log.read(undefined, 0)
  const second = log.read(undefined, first.end)
  assert.deepEqual([...first.lines, ...second.lines], lines)
})

test('queued Pixiv completion jobs keep their own user and call counts', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'comike-activity-queue-'))
  const log = new ActivityLog(directory)
  log.setEnabled(true)
  let release!: () => void
  const barrier = new Promise<void>(resolve => { release = resolve })
  let completed!: () => void
  const secondCompleted = new Promise<void>(resolve => { completed = resolve })
  const service = new TwitterCompletionService({
    async twitterCompletionCandidates(ids) { return ids.map(id => ({ id, pixivId: id })) },
    async completeTwitter() { return [] },
    async recordPixivTwitterAbsence(id) { if (id === '2') completed() },
  }, {
    warning() { return null },
    async twitter(id) {
      if (id === '1') await barrier
      recordUpstream('pixiv', '查询公开资料')
      return null
    },
  })
  const app = express()
  app.use(activityMiddleware(log, async req => ({ id: '1', username: req.get('x-test-user') ?? 'unknown', isAdmin: false })))
  app.post('/api/booths/twitter-completion/start', (req, res) => {
    service.start('1', [req.get('x-test-id') ?? '1'])
    res.sendStatus(202)
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    release()
    await service.close()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await rm(directory, { recursive: true })
  })
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/booths/twitter-completion/start`
  await fetch(url, { method: 'POST', headers: { 'x-test-user': 'alice', 'x-test-id': '1' } })
  await fetch(url, { method: 'POST', headers: { 'x-test-user': 'bob', 'x-test-id': '2' } })
  release()
  await secondCompleted
  await new Promise<void>(resolve => setImmediate(resolve))
  const lines = log.read().lines
  assert.equal(lines.length, 4)
  assert.match(lines[0]!, /alice \[补全账号\]/)
  assert.match(lines[1]!, /alice \(pixiv\).*共 1 次/)
  assert.match(lines[2]!, /bob \[补全账号\]/)
  assert.match(lines[3]!, /bob \(pixiv\).*共 1 次/)
})
