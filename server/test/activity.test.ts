import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import express from 'express'
import { ActivityLog, activityMiddleware, recordActivityError, recordUpstream, trackActivityTask } from '../src/activity.js'
import { formatErrorForLog, truncateMultiline } from '../src/errorFormat.js'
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
    log.flush()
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
  assert.doesNotMatch(await readFile(join(directory, 'users', 'user.log'), 'utf8'), /secret|comike_session/)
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
    log.flush()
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
  t.after(() => { log.flush(); return rm(directory, { recursive: true }) })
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
  const aliceLines = log.read(undefined, undefined, 'alice').lines
  const bobLines = log.read(undefined, undefined, 'bob').lines
  assert.equal(aliceLines.length, 2)
  assert.match(aliceLines[0]!, /alice \[补全账号\]/)
  assert.match(aliceLines[1]!, /alice \(pixiv\).*共 1 次/)
  assert.equal(bobLines.length, 2)
  assert.match(bobLines[0]!, /bob \[补全账号\]/)
  assert.match(bobLines[1]!, /bob \(pixiv\).*共 1 次/)
})

test('image loading requests merge into a single batched entry with counts, upstream totals, and deduplicated errors', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'comike-activity-images-'))
  const log = new ActivityLog(directory, undefined, { imageBatchWindowMs: 40, imageBatchMaxWaitMs: 200 })
  log.setEnabled(true)
  const app = express()
  app.use(activityMiddleware(log, async () => ({ id: '1', username: 'alice', isAdmin: false })))
  app.get('/api/booths/images/c109/:name', (_req, res) => { res.sendStatus(200) })
  app.get('/api/social/twitter/live/images/:token', (req, res) => {
    recordUpstream('twitter', '下载图片')
    if (req.params.token.startsWith('bad')) {
      recordActivityError(new Error('Twitter 图片请求失败（HTTP 503）'), {
        status: 503,
        body: { error: 'upstream overloaded', code: 'E_OVERLOAD' },
      })
      res.status(503).json({ message: 'Twitter 图片请求失败（HTTP 503）' })
      return
    }
    res.sendStatus(200)
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    log.flush()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await rm(directory, { recursive: true })
  })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  t.mock.method(console, 'info', () => {})
  t.mock.method(console, 'error', () => {})

  await Promise.all([
    fetch(`${base}/api/booths/images/c109/1.jpg`),
    fetch(`${base}/api/booths/images/c109/2.jpg`),
    fetch(`${base}/api/booths/images/c109/3.jpg`),
    fetch(`${base}/api/social/twitter/live/images/ok1`),
    fetch(`${base}/api/social/twitter/live/images/bad1`),
    fetch(`${base}/api/social/twitter/live/images/bad2`),
  ])
  await new Promise(resolve => setTimeout(resolve, 90))

  const lines = log.read().lines
  assert.equal(lines.filter(line => line.includes('[加载图片] 社团图片')).length, 1)
  assert.match(lines.find(line => line.includes('[加载图片] 社团图片'))!, /alice \[加载图片\] 社团图片 3 张$/)
  const twitterBatchLine = lines.find(line => line.includes('[加载图片] twitter 缩略图'))
  assert.ok(twitterBatchLine)
  assert.match(twitterBatchLine, /alice \[加载图片\] twitter 缩略图 3 张（成功 1 张，失败 2 张：HTTP 503 × 2）$/)
  const errorHeader = lines.find(line => line.includes('[错误详情]'))
  assert.ok(errorHeader)
  assert.match(errorHeader, /Twitter 图片请求失败（HTTP 503） \(× 2\)$/)
  assert.ok(lines.some(line => line.includes('"code": "E_OVERLOAD"')))
  const upstreamLine = lines.find(line => line.includes('(twitter)'))
  assert.ok(upstreamLine)
  assert.match(upstreamLine, /下载图片 3 次；共 3 次$/)
})

test('error logging prints raw response objects, redacts secrets, and truncates long output with total line count', async t => {
  const truncated = truncateMultiline(Array.from({ length: 25 }, (_, i) => `line ${i + 1}`).join('\n'), 5)
  assert.equal(truncated.length, 6)
  assert.equal(truncated[0], 'line 1')
  assert.equal(truncated[4], 'line 5')
  assert.equal(truncated[5], '... (共 25 行)')

  const formatted = formatErrorForLog(new Error('Upstream failed'), {
    status: 502,
    headers: { authorization: 'Bearer super-secret', cookie: 'comike_session=abc' },
    apiKey: 'secret-key',
    errors: Array.from({ length: 12 }, (_, i) => ({ code: i + 1, message: `err-${i + 1}` })),
  }, 6)
  assert.equal(formatted.headline, 'Upstream failed')
  const joined = formatted.bodyLines.join('\n')
  assert.doesNotMatch(joined, /super-secret|secret-key|comike_session=abc/)
  assert.match(joined, /\[REDACTED\]/)
  assert.match(formatted.bodyLines.at(-1)!, /^\.\.\. \(共 \d+ 行\)$/)

  const directory = await mkdtemp(join(tmpdir(), 'comike-activity-err-'))
  const log = new ActivityLog(directory)
  log.setEnabled(true)
  const app = express()
  app.use(activityMiddleware(log, async () => ({ id: '1', username: 'alice', isAdmin: false })))
  app.post('/api/social/twitter/shinagaki/booths/:id', (_req, res) => {
    res.status(503).json({ message: '上游过载', code: 'UPSTREAM_503' })
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    log.flush()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await rm(directory, { recursive: true })
  })
  t.mock.method(console, 'info', () => {})
  t.mock.method(console, 'error', () => {})
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/social/twitter/shinagaki/booths/123`
  assert.equal((await fetch(url, { method: 'POST' })).status, 503)
  const lines = log.read().lines
  assert.match(lines[0]!, /alice \[品书检测\] booth 123 HTTP 503$/)
  assert.match(lines[1]!, /alice \[错误详情\] 上游过载$/)
  assert.ok(lines.some(line => line.includes('"code": "UPSTREAM_503"')))
})

test('activity log emits IDLE divider per user after inactivity and double-line divider on page change', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'comike-activity-idle-'))
  const log = new ActivityLog(directory, undefined, { idleDividerMs: 40 })
  t.after(async () => {
    log.flush()
    await rm(directory, { recursive: true })
  })
  t.mock.method(console, 'info', () => {})
  log.setEnabled(true)

  log.write('alice', '[查看详情]', 'booth 1')
  log.write('bob', '[查看详情]', 'booth 9')
  assert.deepEqual(log.listUsers(), ['alice', 'bob'])
  assert.equal(log.read(undefined, undefined, 'alice').lines.length, 1)
  assert.equal(log.read(undefined, undefined, 'bob').lines.length, 1)

  // Wait long enough for multiple idle intervals; only ONE IDLE divider must be written per user.
  await new Promise(resolve => setTimeout(resolve, 140))
  const afterFirstIdle = log.read(undefined, undefined, 'alice').lines
  assert.equal(afterFirstIdle.length, 2)
  assert.match(afterFirstIdle[1]!, /^─+\s+IDLE\s+─+$/)

  // Page navigation / visit emits a '=' double-line divider before the entry.
  log.write('alice', '[切换页面]', '/map')
  const afterPageJump = log.read(undefined, undefined, 'alice').lines
  assert.equal(afterPageJump.length, 4)
  assert.match(afterPageJump[2]!, /^=+$/)
  assert.match(afterPageJump[3]!, /alice \[切换页面\] \/map$/)

  log.write('alice', '[访问网站]', '/')
  const afterVisit = log.read(undefined, undefined, 'alice').lines
  assert.equal(afterVisit.length, 6)
  assert.match(afterVisit[4]!, /^=+$/)
  assert.match(afterVisit[5]!, /alice \[访问网站\] \/$/)

  // Writing a new entry arms the idle divider again.
  await new Promise(resolve => setTimeout(resolve, 80))
  const afterSecondIdle = log.read(undefined, undefined, 'alice').lines
  assert.equal(afterSecondIdle.length, 7)
  assert.match(afterSecondIdle[6]!, /^─+\s+IDLE\s+─+$/)
})
