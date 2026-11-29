import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { tokenHash } from '../src/auth/routes.js'
import { MemoryAuthStore } from './authFixture.js'
import { TwitterCompletionService } from '../src/social/pixiv/twitterCompletion.js'
import { PixivAccessError } from '../src/social/pixiv/source.js'

const settle = () => new Promise<void>(resolve => setImmediate(resolve))

test('only submitted booths are filled; confirmed absence is reused across pages/users while errors are not cached', async () => {
  const rows: { id: string; pixivId: string; twitter: string | null }[] = [
    { id: '1', pixivId: '11', twitter: null },
    { id: '2', pixivId: '11', twitter: null },
    { id: '3', pixivId: '11', twitter: null },
    { id: '4', pixivId: '22', twitter: null },
    { id: '5', pixivId: '33', twitter: null },
    { id: '6', pixivId: '22', twitter: null },
  ]
  const absences = new Set<string>(), requests: string[] = []
  const service = new TwitterCompletionService({
    async twitterCompletionCandidates(ids) {
      return rows.filter(row => ids.includes(row.id) && !row.twitter && !absences.has(row.pixivId))
        .map(({ id, pixivId }) => ({ id, pixivId }))
    },
    async completeTwitter(ids, pixivId, twitterId) {
      const changed = rows.filter(row => ids.includes(row.id) && row.pixivId === pixivId && !row.twitter)
      for (const row of changed) row.twitter = twitterId
      return changed.map(({ id }) => ({ id, pixivId, twitterId }))
    },
    async recordPixivTwitterAbsence(id) { absences.add(id) },
  }, {
    warning() { return null },
    async twitter(id) {
      requests.push(id)
      if (id === '22') return null
      if (id === '33') throw new Error('invalid profile')
      return 'User'
    },
  })
  const first = service.start('ordinary', ['1', '2', '4', '5'])
  await settle()
  const result = service.status(first, 'ordinary')!
  assert.equal(result.status, 'failed')
  assert.deepEqual(result.changes.map(change => change.id), ['1', '2'])
  assert.equal(result.updated, 2)
  assert.equal(result.skipped, 1)
  assert.equal(result.failed, 1)
  assert.deepEqual(requests, ['11', '22', '33'])
  assert.equal(rows[2]!.twitter, null)
  assert.deepEqual([...absences], ['22'])
  assert.equal(service.status(first, 'other'), null)
  const next = service.start('other', ['3', '6'])
  await settle()
  assert.equal(service.status(next, 'other')!.updated, 1)
  assert.deepEqual(requests, ['11', '22', '33', '11'])
  assert.equal(rows[5]!.twitter, null)
  const retry = service.start('ordinary', ['5'])
  await settle()
  assert.equal(service.status(retry, 'ordinary')!.failed, 1)
  assert.equal(requests.filter(id => id === '33').length, 2)
  await service.close()
})

test('fatal authentication or database failures stop the queue; shutdown aborts lookups before writes', async () => {
  for (const failure of ['auth', 'write', 'absence'] as const) {
    let requests = 0
    const service = new TwitterCompletionService({
      async twitterCompletionCandidates(ids) { return ids.map(id => ({ id, pixivId: '11' })) },
      async completeTwitter() { throw new Error('database unavailable') },
      async recordPixivTwitterAbsence() { throw new Error('database unavailable') },
    }, {
      warning() { return null },
      async twitter() {
        requests++
        if (failure === 'auth') throw new PixivAccessError('OAuth invalid')
        return failure === 'absence' ? null : 'User'
      },
    })
    const first = service.start('one', ['1'])
    const queued = service.start('two', ['2'])
    await settle()
    assert.equal(requests, 1)
    assert.equal(service.status(first, 'one')!.status, 'failed')
    assert.equal(service.status(queued, 'two')!.status, 'failed')
    assert.equal(service.status(first, 'one')!.updated, 0)
    await service.close()
  }
  let writes = 0
  const aborted = new TwitterCompletionService({
    async twitterCompletionCandidates(ids) { return ids.map(id => ({ id, pixivId: '11' })) },
    async completeTwitter() { writes++; return [] },
    async recordPixivTwitterAbsence() { writes++ },
  }, {
    warning() { return 'waiting' },
    async twitter(_id, signal) {
      return new Promise<string>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    },
  })
  const id = aborted.start('ordinary', ['1'])
  await settle()
  assert.equal(aborted.status(id, 'ordinary')!.warning, 'waiting')
  await aborted.close()
  assert.equal(writes, 0)
  assert.equal(aborted.status(id, 'ordinary')!.status, 'failed')
  assert.throws(() => aborted.start('ordinary', ['1']), /关闭/)
})

test('cached absence or already-filled booths produce no Pixiv requests', async () => {
  const service = new TwitterCompletionService({
    async twitterCompletionCandidates() { return [] },
    async completeTwitter() { throw new Error('unexpected write') },
    async recordPixivTwitterAbsence() { throw new Error('unexpected write') },
  }, {
    warning() { return null },
    async twitter() { throw new Error('unexpected request') },
  })
  const id = service.start('ordinary', ['1'])
  await settle()
  assert.equal(service.status(id, 'ordinary')!.status, 'succeeded')
  assert.equal(service.status(id, 'ordinary')!.total, 0)
  await service.close()
})

test('ordinary accounts can submit bounded batches; authentication, origin and job ownership remain enforced', async t => {
  const auth = new MemoryAuthStore()
  for (const [id, isAdmin, token] of [['admin', true, 'a'], ['ordinary', false, 'b']] as const) {
    auth.users.set(id, { id, username: id, isAdmin, passwordHash: '' })
    await auth.createSession(tokenHash(token.repeat(64)), id, new Date(Date.now() + 60_000))
  }
  const queries: string[][] = [], writes: string[][] = []
  let release: (() => void) | undefined
  const service = new TwitterCompletionService({
    async twitterCompletionCandidates(ids) {
      queries.push([...ids])
      return ids.map(id => ({ id, pixivId: id === '1' ? '11' : '22' }))
    },
    async completeTwitter(ids, pixivId, twitterId) {
      writes.push([...ids])
      return ids.map(id => ({ id, pixivId, twitterId }))
    },
    async recordPixivTwitterAbsence() { throw new Error('unexpected absence') },
  }, {
    warning() { return null },
    async twitter(id, signal) {
      if (id === '11') await new Promise<void>((resolve, reject) => {
        release = resolve
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
      return 'User'
    },
  })
  const server = createApp({ checkDatabase: async () => {}, authStore: auth, twitterCompletion: service }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    release?.()
    await service.close()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/booths/twitter-completion`
  const headers = { Cookie: `comike_session=${'b'.repeat(64)}`, 'Content-Type': 'application/json' }
  const admin = { ...headers, Cookie: `comike_session=${'a'.repeat(64)}` }
  assert.equal((await fetch(`${base}/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: '{"boothIds":["1"]}' })).status, 401)
  assert.equal((await fetch(`${base}/start`, { method: 'POST', headers: {
    ...headers, Origin: 'https://other.invalid',
  }, body: '{"boothIds":["1"]}' })).status, 403)
  for (const body of [{}, [], { boothIds: [] }, { boothIds: ['1', '1'] }, { boothIds: [1] },
    { boothIds: ['x'] }, { boothIds: ['1'], userId: 'admin' },
    { boothIds: Array.from({ length: 41 }, (_, i) => String(i + 1)) }]) {
    assert.equal((await fetch(`${base}/start`, { method: 'POST', headers, body: JSON.stringify(body) })).status, 400)
  }
  assert.equal(queries.length, 0)
  const response = await fetch(`${base}/start`, { method: 'POST', headers, body: '{"boothIds":["1"]}' })
  assert.equal(response.status, 202)
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  assert.match(response.headers.get('vary') ?? '', /Cookie/)
  const { jobId } = await response.json()
  assert.equal((await fetch(`${base}/status/${jobId}`)).status, 401)
  assert.equal((await fetch(`${base}/status/${jobId}`, { headers: admin })).status, 404)
  assert.equal((await fetch(`${base}/status/${jobId}?userId=admin`, { headers })).status, 400)
  assert.equal((await fetch(`${base}/status/invalid`, { headers })).status, 400)
  const queued = await fetch(`${base}/start`, { method: 'POST', headers: admin, body: '{"boothIds":["2"]}' })
  assert.equal(queued.status, 202)
  const queuedId = (await queued.json()).jobId
  assert.deepEqual(queries, [['1']])
  assert.ok(release)
  release()
  await settle()
  const done = await fetch(`${base}/status/${jobId}`, { headers })
  assert.deepEqual((await done.json()).changes, [{ id: '1', pixivId: '11', twitterId: 'User' }])
  assert.equal((await fetch(`${base}/status/${queuedId}`, { headers })).status, 404)
  assert.deepEqual(queries, [['1'], ['2']])
  assert.deepEqual(writes, [['1'], ['2']])
})
