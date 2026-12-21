import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { tokenHash } from '../src/auth/routes.js'
import { ImportConflictError } from '../src/favorites/service.js'
import { TwitterFavoritesService } from '../src/favorites/twitter.js'
import { RettiwtSource } from '../src/social/twitter/source.js'
import { TwitterAccessError, TwitterTargetAccountError } from '../src/social/twitter/errors.js'
import type { GlobalSettings, GlobalSettingsStore } from '../src/globalSettings.js'
import type { TwitterApiIoLogEntry, TwitterApiIoLogRecord, TwitterApiIoLogStore } from '../src/social/twitter/apiIoLogs.js'
import { MemoryAuthStore } from './authFixture.js'

async function settled(service: TwitterFavoritesService, id: string) {
  const deadline = Date.now() + 5000
  for (;;) {
    const state = service.status(id)
    if (state.status === 'succeeded' || state.status === 'failed') return state
    if (Date.now() > deadline) throw new Error('Twitter import did not finish')
    await delay(5)
  }
}

test('following import saves fetched accounts when their count differs from the reported total', async t => {
  const expected = Array.from({ length: 468 }, (_, i) => `artist_${i}`)
  const source = new RettiwtSource({}, {
    async details() { return { id: '11', followingsCount: 470 } },
    async media() { throw new Error('Unused') },
    async following(_id, _count, cursor) {
      const start = cursor ? Number(cursor) : 0
      return {
        list: expected.slice(start, start + 100).map((userName, i) => ({ id: String(start + i + 1), userName })),
        next: start + 100 < expected.length ? String(start + 100) : '',
      }
    },
  })
  const saved: string[][] = []
  t.mock.method(console, 'info', () => {})
  const service = new TwitterFavoritesService({
    async addTwitterFollowing(_id, names) { saved.push(names); return 3 },
  }, source)
  t.after(() => service.close())
  service.start('owner', 'owner')
  const result = await settled(service, 'owner')
  assert.equal(result.status, 'succeeded')
  assert.equal(result.added, 3)
  assert.deepEqual(saved, [expected])
})

test('following jobs log the complete list, save only on success, isolate owners and preserve data on failures/timeouts', async t => {
  const saves: { id: string; names: string[] }[] = []
  const logged: unknown[][] = []
  t.mock.method(console, 'info', (...values: unknown[]) => { logged.push(values) })
  const names = Array.from({ length: 150 }, (_, index) => `artist_${index}`)
  let release: () => void = () => {}
  const ready = new Promise<void>(resolve => { release = resolve })
  const service = new TwitterFavoritesService({
    async addTwitterFollowing(id, names) { saves.push({ id, names }); return 12 },
  }, {
    async following(username, signal, progress) {
      assert.equal(username, 'owner')
      await ready
      signal.throwIfAborted()
      progress?.(2, names.length, names.length)
      return names
    },
  })
  t.after(() => service.close())
  assert.equal(service.start('first', 'owner').status, 'crawling')
  assert.throws(() => service.start('second', 'owner'), ImportConflictError)
  assert.equal(service.status('second').status, 'idle')
  assert.deepEqual(saves, [])
  release()
  const state = await settled(service, 'first')
  assert.equal(state.status, 'succeeded')
  assert.equal(state.added, 12)
  assert.equal(state.message, '新增 12 个 booth 收藏')
  assert.deepEqual(saves, [{ id: 'first', names }])
  assert.deepEqual(JSON.parse(String(logged[0]?.[1])), { username: 'owner', following: names })
  assert.equal(service.status('second').added, 0)

  for (const kind of ['source', 'database', 'timeout'] as const) {
    let attempted = 0
    const failing = new TwitterFavoritesService({
      async addTwitterFollowing() { attempted++; throw new Error('database write failed') },
    }, {
      async following(_username, signal) {
        if (kind === 'source') throw new Error('following page incomplete')
        if (kind === 'timeout') {
          await new Promise<void>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
        }
        return names
      },
    }, kind === 'timeout' ? 20 : 5000)
    t.after(() => failing.close())
    failing.start('first', 'owner')
    const failed = await settled(failing, 'first')
    assert.equal(failed.status, 'failed')
    assert.equal(failed.added, 0)
    assert.ok(failed.message)
    assert.equal(attempted, kind === 'database' ? 1 : 0)
  }
})

test('following import is authenticated, same-origin, strictly validated and owned only by the current session', async t => {
  const auth = new MemoryAuthStore()
  for (const id of ['a', 'b']) {
    auth.users.set(id, { id, username: id, isAdmin: false, passwordHash: '' })
    await auth.createSession(tokenHash(id.repeat(64)), id, new Date(Date.now() + 60_000))
  }
  const saves: string[] = []
  const names: string[] = []
  const service = new TwitterFavoritesService({
    async addTwitterFollowing(id) { saves.push(id); return 0 },
  }, {
    async following(username) { names.push(username); return [] },
  })
  const server = createApp({ checkDatabase: async () => {}, authStore: auth, twitterFavorites: service }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await service.close()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/import/twitter`
  const get = (path: string, id?: string) => fetch(base + path, { headers: id ? { Cookie: `comike_session=${id.repeat(64)}` } : {} })
  const post = (body: unknown, id?: string, extra: Record<string, string> = {}) => fetch(`${base}/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(id ? { Cookie: `comike_session=${id.repeat(64)}` } : {}), ...extra },
    body: JSON.stringify(body),
  })
  assert.equal((await get('/status')).status, 401)
  assert.equal((await post({ username: 'owner' })).status, 401)
  assert.equal((await post({ username: 'owner' }, 'a', { Origin: 'https://evil.invalid' })).status, 403)
  assert.equal((await get('/status?userId=b', 'a')).status, 400)
  for (const invalid of [null, [], {}, { username: '' }, { username: 'bad-name' }, { username: 'x'.repeat(16) },
    { username: 123 }, { username: 'owner', userId: 'b' }]) {
    assert.equal((await post(invalid, 'a')).status, 400)
  }
  assert.deepEqual(saves, [])
  assert.equal((await post({ username: ' @My_Account ' }, 'a')).status, 202)
  assert.equal((await settled(service, 'a')).message, '新增 0 个 booth 收藏')
  assert.deepEqual(names, ['My_Account'])
  assert.deepEqual(saves, ['a'])
  const status = await get('/status', 'a')
  assert.equal(status.headers.get('cache-control'), 'private, no-store')
  assert.match(status.headers.get('vary') ?? '', /Cookie/)
  assert.equal((await status.json()).status, 'succeeded')
  assert.equal((await (await get('/status', 'b')).json()).status, 'idle')
  await service.close()
  assert.equal((await post({ username: 'owner' }, 'a')).status, 409)
})

test('RettiwtSource following uses TweetAPI when tweetApiKey is configured and records usage/logs', async () => {
  const calledPaths: string[] = []
  let rettiwtCalled = false
  const logRecords: TwitterApiIoLogEntry[] = []
  let updatedCredits: { credits: number; maxCredits?: number } | undefined
  const settings: GlobalSettings = {
    activityLogEnabled: true,
    twitterApiIoCredits: 100,
    twitterApiIoMaxCredits: 1000,
    twitterApiIoCreditsUpdatedAt: new Date('2026-12-21T00:00:00Z'),
  }
  const globalSettings: GlobalSettingsStore = {
    async read() { return settings },
    async updateActivityLogEnabled(enabled) { settings.activityLogEnabled = enabled; return settings },
    async updateTwitterApiIoCredits(credits, maxCredits, updatedAt) {
      updatedCredits = { credits, ...(maxCredits !== undefined ? { maxCredits } : {}) }
      settings.twitterApiIoCredits = credits
      if (maxCredits !== undefined) settings.twitterApiIoMaxCredits = maxCredits
      settings.twitterApiIoCreditsUpdatedAt = updatedAt ?? new Date()
      return settings
    },
  }
  const apiIoLogs: TwitterApiIoLogStore = {
    async record(entry) { logRecords.push(entry) },
    async since(): Promise<TwitterApiIoLogRecord[]> { return [] },
    async recent(): Promise<TwitterApiIoLogRecord[]> { return [] },
  }
  const mockFetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    calledPaths.push(`${url.pathname}${url.search}`)
    const headers = new Headers(init?.headers)
    assert.equal(headers.get('X-API-Key'), 'tapi-key')

    if (url.pathname === '/tw-v2/user/by-username') {
      assert.equal(url.searchParams.get('username'), 'TinellieNuey')
      return new Response(JSON.stringify({ data: { id: '42', following_count: 3 } }), { status: 200 })
    }
    if (url.pathname === '/tw-v2/user/following' && !url.searchParams.get('cursor')) {
      assert.equal(url.searchParams.get('userId'), '42')
      return new Response(JSON.stringify({
        data: [
          { id: '101', username: 'Artist_One' },
          { id_str: '102', userName: 'artist_two' },
        ],
        pagination: { hasMore: true, nextCursor: 'cursor-2' },
      }), { status: 200 })
    }
    if (url.pathname === '/tw-v2/user/following' && url.searchParams.get('cursor') === 'cursor-2') {
      assert.equal(url.searchParams.get('userId'), '42')
      return new Response(JSON.stringify({
        users: [
          { rest_id: '101', screen_name: 'artist_one' },
          { id: '103', username: 'Artist_Three' },
        ],
        pagination: { hasMore: false, nextCursor: 'ignored' },
      }), { status: 200 })
    }
    if (url.pathname === '/tw-v2/account/usage') {
      return new Response(JSON.stringify({
        data: { availableUnits: 97, plan: { requestLimit: 1000, usedUnits: 903, periodEnd: '2027-01-01T00:00:00Z' } },
      }), { status: 200 })
    }
    return new Response('not found', { status: 404 })
  }

  const source = new RettiwtSource(
    { tweetApiKey: 'tapi-key', mediaMinIntervalMs: 0, globalSettings, apiIoLogs },
    {
      async details() { rettiwtCalled = true; throw new Error('should not call rettiwt details') },
      async media() { rettiwtCalled = true; throw new Error('should not call rettiwt media') },
    },
    mockFetch,
  )

  const progressCalls: [number, number, number][] = []
  const result = await source.following('TinellieNuey', new AbortController().signal, (page, count, total) => {
    progressCalls.push([page, count, total])
  })

  assert.equal(rettiwtCalled, false)
  assert.deepEqual(result, ['artist_one', 'artist_two', 'artist_three'])
  assert.deepEqual(progressCalls, [[1, 2, 3], [2, 3, 3]])
  assert.deepEqual(calledPaths, [
    '/tw-v2/user/by-username?username=TinellieNuey',
    '/tw-v2/user/following?userId=42',
    '/tw-v2/user/following?userId=42&cursor=cursor-2',
    '/tw-v2/account/usage',
  ])
  assert.deepEqual(updatedCredits, { credits: 97, maxCredits: 1000 })
  assert.equal(logRecords.length, 1)
  assert.equal(logRecords[0]?.status, 'succeeded')
  assert.equal(logRecords[0]?.creditsUsed, 3)
  assert.equal(logRecords[0]?.resultCount, 3)
})

test('RettiwtSource TweetAPI following retries transient 503 and propagates account/quota errors', async () => {
  let attempts = 0
  const retrySource = new RettiwtSource(
    { tweetApiKey: 'tapi-key', mediaMinIntervalMs: 0 },
    undefined,
    async (input) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      if (url.pathname === '/tw-v2/user/by-username') {
        return new Response(JSON.stringify({ data: { id: '42', followingCount: 1 } }), { status: 200 })
      }
      if (url.pathname === '/tw-v2/user/following') {
        attempts++
        if (attempts === 1) return new Response('upstream busy', { status: 503 })
        return new Response(JSON.stringify({ data: [{ id: '101', username: 'Artist_One' }] }), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    },
  )
  assert.deepEqual(await retrySource.following('owner', new AbortController().signal), ['artist_one'])
  assert.equal(attempts, 2)

  const suspendedSource = new RettiwtSource(
    { tweetApiKey: 'tapi-key', mediaMinIntervalMs: 0 },
    undefined,
    async (input) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      if (url.pathname === '/tw-v2/user/by-username') {
        return new Response(JSON.stringify({ data: { id: '42', followingCount: 1 } }), { status: 200 })
      }
      return new Response(JSON.stringify({ message: 'User is suspended' }), { status: 403, headers: { 'Content-Type': 'application/json' } })
    },
  )
  await assert.rejects(
    suspendedSource.following('owner', new AbortController().signal),
    error => error instanceof TwitterTargetAccountError && error.message.includes('User is suspended'),
  )

  const quotaSource = new RettiwtSource(
    { tweetApiKey: 'tapi-key', mediaMinIntervalMs: 0 },
    undefined,
    async (input) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      if (url.pathname === '/tw-v2/user/by-username') {
        return new Response(JSON.stringify({ data: { id: '42', followingCount: 1 } }), { status: 200 })
      }
      return new Response(JSON.stringify({ error: 'QUOTA_EXHAUSTED' }), { status: 429, headers: { 'Content-Type': 'application/json' } })
    },
  )
  await assert.rejects(
    quotaSource.following('owner', new AbortController().signal),
    error => error instanceof TwitterAccessError && error.message.includes('额度已耗尽'),
  )
})
