import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readdir, rm, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { eq } from 'drizzle-orm'
import { getGlobalDispatcher, MockAgent, ProxyAgent, setGlobalDispatcher } from 'undici'
import { createApp } from '../src/app.js'
import { tokenHash } from '../src/auth/routes.js'
import { MemoryAuthStore } from './authFixture.js'
import { normalizeTwitterApiKey, RettiwtSource, TwitterAccessError } from '../src/social/twitter/source.js'
import { TwitterToolkit } from '../src/social/twitter/toolkit.js'
import { aggregateTwitterApiIoMetrics } from '../src/social/twitter/apiIoLogs.js'
import type { TwitterApiIoLogEntry, TwitterApiIoLogRecord, TwitterApiIoLogStore } from '../src/social/twitter/apiIoLogs.js'
import { roundUpCreditsToThousand } from '../src/globalSettings.js'
import type { GlobalSettings, GlobalSettingsStore } from '../src/globalSettings.js'
import { TwitterQuotaError } from '../src/social/twitter/accounts.js'
import type { TwitterClient, TwitterImage, TwitterSource } from '../src/social/twitter/source.js'
import { TwitterService } from '../src/social/twitter/service.js'
import { SHINAGAKI_LATEST_INTERVAL, ShinagakiForbiddenError, ShinagakiService } from '../src/social/twitter/shinagaki.js'
import { MysqlTwitterStore, uniqueTwitterAccounts } from '../src/social/twitter/repository.js'
import type { TwitterBooth, TwitterStore } from '../src/social/twitter/repository.js'
import { PixivStorage } from '../src/social/pixiv/storage.js'
import { db, pool } from '../src/db/index.js'
import { booths, circles, imagesTwitter, shinagakiHistoryChecks, socialImageLists, users, userFavorites } from '../src/db/schema.js'
import { MysqlJobRepository } from '../src/crawler/repository.js'
import { IMAGE_LIST_INTERVAL, MysqlImageListStore } from '../src/social/imageLists.js'
import { MemoryImageListStore } from './imageListFixture.js'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64')
const twitterImage = (id: string, mediaIndex = 0): TwitterImage => ({
  id, url: `https://pbs.twimg.com/media/${id}.jpg?name=thumb`,
  tweetId: '100', publishedAt: new Date('2026-11-18T00:00:00Z'), mediaIndex,
})
class MemoryStore implements TwitterStore {
  row: TwitterBooth = { id: '1', username: 'artist', numberId: null, updatedAt: null, shinagakiUpdatedAt: null }
  records: string[] = []
  scopes: { userId: string; missingOnly: boolean }[] = []
  historyChecks = new Set<string>()
  async booth(id: string) { return id === '1' ? { ...this.row } : null }
  async isFavorite() { return true }
  async shinagakiIndicators() { return {} }
  async shinagakiFavorites(userId: string) {
    return (await this.favorites(userId, false)).map(id => ({
      id, name: `Circle ${id}`, username: id === '1' ? this.row.username ?? 'artist' : `artist${id}`,
      imageUrl: id === '1' ? '/api/booths/images/c109/1_1.jpg' : null,
    }))
  }
  async markShinagakiLatestChecked(numberId: string, date: Date) {
    if (this.row.numberId === numberId) this.row.shinagakiUpdatedAt = date
  }
  async hasShinagakiHistoryCheck(numberId: string, eventKey: string) {
    return this.historyChecks.has(`${numberId}:${eventKey}`)
  }
  async markShinagakiHistoryChecked(numberId: string, eventKey: string) {
    this.historyChecks.add(`${numberId}:${eventKey}`)
  }
  async clearShinagakiHistoryChecks() {
    if (!this.row.numberId) return 0
    const prefix = `${this.row.numberId}:`
    let removed = 0
    for (const key of [...this.historyChecks]) {
      if (key.startsWith(prefix)) { this.historyChecks.delete(key); removed++ }
    }
    return removed
  }
  async favorites(userId: string, missingOnly: boolean) {
    this.scopes.push({ userId, missingOnly })
    return missingOnly && this.row.updatedAt ? [] : ['1']
  }
  async resolve(_username: string, id: string) { this.row.numberId = id }
  async images() { return [...this.records] }
  async replace(_id: string, images: TwitterImage[]) { this.records = images.map(image => image.id) }
  async complete(_id: string, images: TwitterImage[], date: Date) { this.records = images.map(image => image.id); this.row.updatedAt = date }
}
async function fixture(t: { after: (fn: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), 'comike-twitter-'))
  const storage = new PixivStorage(root, 'twitter'), store = new MemoryStore()
  const calls: string[] = []
  const source: TwitterSource = {
    async resolve(username) { calls.push(`resolve:${username}`); return '11' },
    async latest(id) { calls.push(`media:${id}`); return ['11', '13', '12'].map(twitterImage) },
    async download(url) { calls.push(url); return { body: png, extension: 'png' } },
  }
  let time = new Date('2026-11-18T00:00:00Z')
  const listStore = new MemoryImageListStore()
  const service = new TwitterService(store, source, storage, () => time, listStore)
  t.after(async () => { await service.close(); await rm(root, { recursive: true, force: true }) })
  return { root, storage, store, source, service, calls, listStore, setTime: (date: Date) => { time = date } }
}
async function finished(service: TwitterService) {
  for (let i = 0; i < 100; i++) {
    const state = service.status('owner')
    if (state.status !== 'running') return state
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error('Twitter job did not finish')
}

test('品書 search uses twitterapi.io, filters dates/media/replies/retweets, tracks credits and records caller summary', async () => {
  const tweet = (id: string, text: string,
    date = new Date(Date.parse('2026-08-16T14:59:59Z') - Number(id) * 1000).toISOString(), type = 'photo') => ({
    id, text, createdAt: date, author: { id: '11', userName: 'artist' },
    extendedEntities: { media: [
      { id_str: `${id}1`, media_url_https: `https://pbs.twimg.com/media/${id}1.jpg`, type },
      { id_str: `${id}2`, media_url_https: `https://pbs.twimg.com/media/${id}2.jpg`, type },
    ] },
  })
  let settings: GlobalSettings = {
    activityLogEnabled: false, twitterApiIoCredits: null, twitterApiIoMaxCredits: null, twitterApiIoCreditsUpdatedAt: null,
  }
  const settingsStore: GlobalSettingsStore = {
    async read() { return { ...settings } },
    async setActivityLogEnabled(enabled) { settings.activityLogEnabled = enabled },
    async updateTwitterApiIoCredits(credits, maxCredits, updatedAt = new Date()) {
      settings = {
        ...settings, twitterApiIoCredits: credits,
        twitterApiIoMaxCredits: maxCredits ?? settings.twitterApiIoMaxCredits ?? roundUpCreditsToThousand(credits),
        twitterApiIoCreditsUpdatedAt: updatedAt,
      }
      return { ...settings }
    },
  }
  const recorded: TwitterApiIoLogRecord[] = []
  const logStore: TwitterApiIoLogStore = {
    async record(entry: TwitterApiIoLogEntry) {
      recorded.push({ ...entry, id: recorded.length + 1, errorMessage: entry.errorMessage ?? null })
    },
    async since() { return [...recorded] },
    async recent() { return [...recorded] },
  }
  let balance = 12345
  let handler!: (url: URL) => Response
  const toolkit = new TwitterToolkit(
    { twitterApiIoKey: 'test-api-io-key', apiIoMinIntervalMs: 0, globalSettings: settingsStore, apiIoLogs: logStore, now: () => new Date('2026-12-06T12:00:00Z') },
    { async details() { return { id: '11' } }, async media() { throw new Error('not used') } },
    async (input, init) => {
      const url = new URL(String(input))
      assert.equal(new Headers(init?.headers).get('x-api-key'), 'test-api-io-key')
      if (url.pathname === '/oapi/my/info') return Response.json({ recharge_credits: 0, total_bonus_credits: balance })
      return handler(url)
    },
  )
  await toolkit.initializeTwitterApiIoCredits()
  assert.equal(settings.twitterApiIoCredits, 12345)
  assert.equal(settings.twitterApiIoMaxCredits, 13000)

  const source = new RettiwtSource({ toolkit })
  const signal = new AbortController().signal

  handler = url => {
    const query = url.searchParams.get('query') ?? ''
    assert.match(query, /from:artist/)
    assert.match(query, /\(お品書き OR 品書き OR お品書 OR 品書\)/)
    assert.match(query, /filter:media/)
    assert.match(query, /-filter:retweets/)
    assert.match(query, /-filter:replies/)
    assert.match(query, /since_time:1771167600/)
    assert.match(query, /until_time:1786892400/)
    assert.equal(url.searchParams.get('queryType'), 'Latest')
    balance -= 30
    if (!url.searchParams.get('cursor')) return Response.json({
      tweets: [
        tweet('1', '品書', '2026-08-16T15:00:00Z'),
        tweet('2', '品書', '2026-02-15T14:59:59Z'),
        { ...tweet('3', '品書'), inReplyToId: '99', isReply: true },
        { ...tweet('4', '品書'), retweeted_tweet: {}, isRetweet: true },
        { ...tweet('5', '品書'), extendedEntities: null },
        tweet('6', '品書', undefined, 'video'),
      ],
      has_next_page: true, next_cursor: 'page2',
    })
    return Response.json({ tweets: [tweet('13', '品書', '2026-02-15T15:00:00Z')], has_next_page: false, next_cursor: '' })
  }
  assert.deepEqual((await source.shinagaki('artist', '11', signal, 'c108', '搜索 @artist 的 C108 品书')).map(image => image.id), ['131', '132'])
  assert.equal(settings.twitterApiIoCredits, 12285)
  assert.equal(recorded.length, 1)
  assert.equal(recorded[0]!.summary, '搜索 @artist 的 C108 品书')
  assert.equal(recorded[0]!.creditsUsed, 60)
  assert.equal(recorded[0]!.status, 'succeeded')
  assert.equal(recorded[0]!.resultCount, 7)

  handler = () => Response.json({
    tweets: [...Array.from({ length: 30 }, (_, i) => tweet(String(i + 1), 'other')), tweet('31', '品書')],
    has_next_page: false, next_cursor: '',
  })
  assert.deepEqual(await source.shinagaki('artist', '11', signal), [])

  handler = () => Response.json({
    tweets: [...Array.from({ length: 29 }, (_, i) => tweet(String(i + 1), 'other')), tweet('30', '品書')],
    has_next_page: false, next_cursor: '',
  })
  assert.deepEqual((await source.shinagaki('artist', '11', signal)).map(image => image.id), ['301', '302'])

  handler = () => Response.json({
    tweets: [
      ...Array.from({ length: 30 }, (_, i) => ({ ...tweet(String(i + 1), '品書'), inReplyToId: '99' })),
      ...Array.from({ length: 30 }, (_, i) => ({ ...tweet(String(i + 31), '品書'), extendedEntities: null })),
      tweet('61', '品書', '2026-03-01T00:00:00Z'),
      tweet('62', '品書', '2026-04-01T00:00:00Z'),
    ],
    has_next_page: false, next_cursor: '',
  })
  assert.deepEqual((await source.shinagaki('artist', '11', signal)).map(image => image.id), ['621', '622'])

  handler = url => {
    const query = url.searchParams.get('query') ?? ''
    assert.match(query, /since_time:1790780400/)
    assert.match(query, /until_time:1798729200/)
    return Response.json({
      tweets: [
        tweet('71', '品書', '2026-09-30T14:59:59Z'),
        tweet('72', '品書', '2026-09-30T15:00:00Z'),
        tweet('73', '品書', '2026-12-31T14:59:59Z'),
        tweet('74', '品書', '2026-12-31T15:00:00Z'),
      ],
      has_next_page: false, next_cursor: '',
    })
  }
  assert.deepEqual((await source.shinagaki('artist', '11', signal, 'latest')).map(image => image.id), ['731', '732'])

  let pageCalls = 0
  handler = () => {
    pageCalls++
    if (pageCalls === 1) return new Response(null, { status: 503 })
    return Response.json({
      tweets: [tweet('88', 'C108お品書き', '2026-08-11T08:05:26Z')],
      has_next_page: true, next_cursor: 'unneeded-page-2',
    })
  }
  assert.deepEqual((await source.shinagaki('artist', '11', signal)).map(image => image.id), ['881', '882'])
  assert.equal(pageCalls, 2, 'Retry transient HTTP 503 and stop after page 1 once a matching shinagaki photo is found')

  handler = () => Response.json({ tweets: [tweet('1', 'other')], has_next_page: true, next_cursor: 'same' })
  await assert.rejects(source.shinagaki('artist', '11', signal), /分页无进展/)
  assert.equal(recorded.at(-1)!.status, 'failed')
})

test('TwitterAPI.io metrics aggregate 24h and 1h buckets with calls and credits', () => {
  const now = new Date('2026-12-06T12:23:00Z')
  const records: TwitterApiIoLogRecord[] = [
    { id: 1, summary: 'a', createdAt: new Date('2026-12-06T12:21:00Z'), creditsUsed: 30, status: 'succeeded', resultCount: 2, errorMessage: null },
    { id: 2, summary: 'b', createdAt: new Date('2026-12-06T12:22:00Z'), creditsUsed: 15, status: 'succeeded', resultCount: 0, errorMessage: null },
    { id: 3, summary: 'c', createdAt: new Date('2026-12-06T11:30:00Z'), creditsUsed: 45, status: 'failed', resultCount: 0, errorMessage: 'err' },
    { id: 4, summary: 'old', createdAt: new Date('2026-12-05T10:00:00Z'), creditsUsed: 99, status: 'succeeded', resultCount: 1, errorMessage: null },
  ]
  const day = aggregateTwitterApiIoMetrics(records, '24h', now)
  assert.equal(day.buckets.length, 24)
  assert.equal(day.totalCalls, 3)
  assert.equal(day.totalCredits, 90)
  assert.equal(day.buckets.at(-1)!.calls, 2)
  assert.equal(day.buckets.at(-1)!.credits, 45)
  const hour = aggregateTwitterApiIoMetrics(records, '1h', now)
  assert.equal(hour.buckets.length, 12)
  assert.equal(hour.totalCalls, 3)
  assert.equal(hour.totalCredits, 90)
  assert.equal(roundUpCreditsToThousand(0), 0)
  assert.equal(roundUpCreditsToThousand(1), 1000)
  assert.equal(roundUpCreditsToThousand(5000), 5000)
  assert.equal(roundUpCreditsToThousand(5001), 6000)
})

test('品書 search failures, invalid pages and safety limits never become empty successful results', async () => {
  let handler: (url: URL) => Promise<Response> | Response = () => { throw { code: 'ECONNRESET' } }
  const source = new RettiwtSource({ twitterApiIoKey: 'test-key', apiIoMinIntervalMs: 0 }, {
    async details() { return { id: '11' } },
    async media() { throw new Error('not used') },
  }, async input => {
    const url = new URL(String(input))
    if (url.pathname === '/oapi/my/info') return Response.json({ recharge_credits: 1000 })
    return handler(url)
  })
  const signal = new AbortController().signal
  await assert.rejects(source.shinagaki('artist', '11', signal), /ECONNRESET/)
  handler = () => Response.json({ code: 'service_discontinued' }, { status: 410 })
  await assert.rejects(source.shinagaki('artist', '11', signal),
    error => error instanceof TwitterAccessError && /410/.test(error.message) && /停服/.test(error.message))
  handler = () => Response.json({ code: 'resource_gone' }, { status: 410 })
  await assert.rejects(source.shinagaki('artist', '11', signal),
    error => error instanceof Error && !(error instanceof TwitterAccessError) && /410/.test(error.message))
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(source.shinagaki('artist', '11', controller.signal), { name: 'AbortError' })
  handler = () => Response.json({
    tweets: [{ id: '1', text: '品書', createdAt: 'invalid', author: { id: '11' } }], has_next_page: false, next_cursor: '',
  })
  await assert.rejects(source.shinagaki('artist', '11', signal), /推文格式无效/)
  let calls = 0
  handler = () => Response.json({
    tweets: [{ id: String(++calls), text: 'other', createdAt: '2026-05-01T00:00:00Z', author: { id: '11' } }],
    has_next_page: true, next_cursor: String(calls),
  })
  await assert.rejects(source.shinagaki('artist', '11', signal), /分页超过安全上限/)
  assert.equal(calls, 100)
})

test('品書 legacy saved photos migrate to shinagaki-v2 and skip re-checking', async t => {
  const { root, store, source, listStore } = await fixture(t)
  const storage = new PixivStorage(root, 'shinagaki')
  const time = new Date('2026-11-18T00:00:00Z')
  store.row.numberId = '11'
  const image = twitterImage('31')
  const staged = await storage.stage('11', image.id, png, 'png')
  await staged.commit()
  await listStore.save('shinagaki', '11', { checkedAt: time, images: [{ ...image, publishedAt: image.publishedAt.toISOString() }] })
  let calls = 0
  source.shinagaki = async (_username, _id, _signal, period) => { if (period === 'c108') calls++; return [] }
  source.large = async () => ({ body: png, extension: 'png' })
  const service = new ShinagakiService(store, source, storage, listStore, () => time)
  t.after(() => service.close())
  assert.deepEqual((await service.gallery('owner', '1', false))!.images.map(item => item.id), ['31'])
  assert.deepEqual((await service.gallery('owner', '1', true))!.images.map(item => item.id), ['31'])
  await service.gallery('owner', '1', true)
  assert.equal(calls, 0, 'Existing legacy C108 photos skip Twitter search')
  assert.ok(await listStore.read('shinagaki-v2', '11'))
  assert.equal(await store.hasShinagakiHistoryCheck('11', 'c108'), true)
})

test('品書 persists all photos separately, checks favorites and retains old images after failures', async t => {
  const { root, store, source, listStore } = await fixture(t)
  const storage = new PixivStorage(root, 'shinagaki')
  let time = new Date('2026-11-18T00:00:00Z')
  let calls = 0
  source.shinagaki = async (_username, _id, _signal, period) => {
    if (period !== 'c108') return []
    calls++; return ['31', '32'].map(twitterImage)
  }
  source.large = async () => ({ body: png, extension: 'png' })
  const service = new ShinagakiService(store, source, storage, listStore, () => time)
  t.after(() => service.close())
  assert.deepEqual((await service.gallery('owner', '1', false))!.images, [])
  const [first, concurrent] = await Promise.all([
    service.gallery('owner', '1', true), service.gallery('owner', '1', true),
  ])
  assert.deepEqual(first, concurrent)
  assert.deepEqual(first!.images.map(image => image.id), ['31', '32'])
  assert.equal(calls, 1)
  assert.equal((await storage.list('11')).length, 2)
  assert.equal((await new PixivStorage(root, 'twitter').list('11')).length, 0)
  time = new Date(time.getTime() + SHINAGAKI_LATEST_INTERVAL + 1)
  await unlink(join(storage.directory('11'), '31.png'))
  assert.equal((await service.gallery('owner', '1', false))!.missingCount, 1)
  assert.equal((await service.gallery('owner', '1', true))!.images.length, 2)
  assert.equal(calls, 1, 'Repair a missing C108 file without searching Twitter again')
  time = new Date(time.getTime() + SHINAGAKI_LATEST_INTERVAL + 1)
  source.shinagaki = async (_username, _id, _signal, period) => period === 'latest' ? [twitterImage('33')] : []
  source.large = async () => { throw new Error('download failed') }
  await assert.rejects(service.gallery('owner', '1', true), /download failed/)
  assert.deepEqual((await service.gallery('owner', '1', false))!.images.map(image => image.id), ['31', '32'])
  source.shinagaki = async () => []
  assert.deepEqual((await service.gallery('owner', '1', true))!.images.map(image => image.id), ['31', '32'])
  time = new Date(time.getTime() + SHINAGAKI_LATEST_INTERVAL + 1)
  source.shinagaki = async (_username, _id, _signal, period) => period === 'latest' ? [twitterImage('34')] : []
  source.large = async () => { store.row.numberId = '22'; return { body: png, extension: 'png' } }
  await assert.rejects(service.gallery('owner', '1', true), /账号已变更/)
  store.row.numberId = '11'
  assert.deepEqual((await service.gallery('owner', '1', false))!.images.map(image => image.id), ['31', '32'])
  store.isFavorite = async () => false
  await assert.rejects(service.gallery('other', '1', true), ShinagakiForbiddenError)
  store.isFavorite = async () => true
  store.row.numberId = '22'
  assert.deepEqual((await service.gallery('owner', '1', false))!.images, [])
})

test('品書 skips existing periods independently, enforces 1h latest cooldown and allows clearing history checks', async t => {
  const { root, store, source, listStore } = await fixture(t)
  const storage = new PixivStorage(root, 'shinagaki')
  let time = new Date('2026-11-18T00:00:00Z')
  const checked: string[] = []
  let latestImages: TwitterImage[] = []
  let c108Images: TwitterImage[] = []
  source.shinagaki = async (_username, _id, _signal, period) => {
    checked.push(period!)
    return period === 'latest' ? latestImages : c108Images
  }
  source.large = async () => ({ body: png, extension: 'png' })
  const service = new ShinagakiService(store, source, storage, listStore, () => time)
  t.after(() => service.close())

  // First check crawls both periods when empty
  await service.gallery('owner', '1', true)
  assert.deepEqual(checked, ['latest', 'c108'])
  assert.equal(store.row.shinagakiUpdatedAt?.toISOString(), '2026-11-18T00:00:00.000Z')
  assert.equal(await store.hasShinagakiHistoryCheck('11', 'c108'), true)

  // Within 1 hour: both latest (cooldown) and c108 (history checked) are skipped
  checked.length = 0
  time = new Date(time.getTime() + SHINAGAKI_LATEST_INTERVAL)
  await service.gallery('owner', '1', true)
  assert.deepEqual(checked, [])

  // After 1 hour: only latest is re-checked; c108 remains skipped
  time = new Date(time.getTime() + 1)
  await service.gallery('owner', '1', true)
  assert.deepEqual(checked, ['latest'])

  // Clear history checks: within 1h of latest, only c108 is re-crawled; latest is still skipped
  checked.length = 0
  assert.deepEqual(await service.clearHistory('owner'), { cleared: 1 })
  assert.equal(await store.hasShinagakiHistoryCheck('11', 'c108'), false)
  c108Images = [{ ...twitterImage('31'), tweetId: '301' }]
  const afterHistory = await service.gallery('owner', '1', true)
  assert.deepEqual(checked, ['c108'])
  assert.deepEqual(afterHistory!.images.map(image => ({ id: image.id, postUrl: image.postUrl, badge: image.badge })), [
    { id: '31', postUrl: 'https://x.com/artist/status/301', badge: 'C108' },
  ])

  // Once c108 has images, even clearing history checks skips c108
  checked.length = 0
  await service.clearHistory('owner')
  await service.gallery('owner', '1', true)
  assert.deepEqual(checked, [])

  // After 1h, latest finds images; subsequent refreshes >1h later skip latest too
  time = new Date(time.getTime() + SHINAGAKI_LATEST_INTERVAL + 1)
  latestImages = [{ ...twitterImage('41'), tweetId: '401' }, { ...twitterImage('42'), tweetId: '401' }]
  const both = await service.gallery('owner', '1', true)
  assert.deepEqual(checked, ['latest'])
  assert.deepEqual(both!.images.map(image => ({ id: image.id, postUrl: image.postUrl, badge: image.badge })), [
    { id: '41', postUrl: 'https://x.com/artist/status/401', badge: undefined },
    { id: '42', postUrl: 'https://x.com/artist/status/401', badge: undefined },
    { id: '31', postUrl: 'https://x.com/artist/status/301', badge: 'C108' },
  ])
  checked.length = 0
  time = new Date(time.getTime() + SHINAGAKI_LATEST_INTERVAL + 1)
  const restarted = new ShinagakiService(store, source, storage, listStore, () => time)
  t.after(() => restarted.close())
  assert.deepEqual(await restarted.gallery('owner', '1', true), both)
  assert.deepEqual(checked, [], 'Existing latest and history shinagaki both skip re-checking')
})

test('C108 is checked again after the event, then a successful empty result is permanent until cleared', async t => {
  const { root, store, source, listStore } = await fixture(t)
  let time = new Date('2026-08-16T14:59:59Z')
  let calls = 0
  store.row.numberId = '11'
  source.large = async () => ({ body: png, extension: 'png' })
  source.shinagaki = async (_username, _id, _signal, period) => {
    if (period === 'c108') { calls++; time = new Date('2026-08-16T15:00:00Z') }
    return []
  }
  const storage = new PixivStorage(root, 'shinagaki')
  const service = new ShinagakiService(store, source, storage, listStore, () => time)
  t.after(() => service.close())
  await service.gallery('owner', '1', true)
  assert.equal((await listStore.read('shinagaki-v2', '11'))!.checkedAt.toISOString(), '2026-08-16T14:59:59.000Z')
  assert.equal(await store.hasShinagakiHistoryCheck('11', 'c108'), false)
  await service.gallery('owner', '1', true)
  assert.equal(calls, 2, 'A pre-event check is repeated after event end')
  assert.equal(await store.hasShinagakiHistoryCheck('11', 'c108'), true)
  time = new Date('2027-01-01T00:00:00Z')
  const restarted = new ShinagakiService(store, source, storage, listStore, () => time)
  t.after(() => restarted.close())
  await restarted.gallery('owner', '1', true)
  assert.equal(calls, 2, 'An empty successful check remains skipped after restart')
  store.row.numberId = '22'
  let fail = true
  source.shinagaki = async (_username, _id, _signal, period) => {
    if (period === 'c108') {
      calls++
      if (fail) throw new TwitterAccessError('Twitter HTTP 429')
    }
    return []
  }
  await assert.rejects(restarted.gallery('owner', '1', true), /429/)
  assert.equal(await store.hasShinagakiHistoryCheck('22', 'c108'), false)
  fail = false
  await restarted.gallery('owner', '1', true)
  await restarted.gallery('owner', '1', true)
  assert.equal(calls, 4, 'Failed checks are retried; success is not')
})

test('batch and detail share in-flight shinagaki checks and batch counts skipped booths', async t => {
  const { root, store, source, listStore } = await fixture(t)
  store.row.numberId = '11'
  let release!: () => void, entered!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const started = new Promise<void>(resolve => { entered = resolve })
  const periods: string[] = []
  source.large = async () => ({ body: png, extension: 'png' })
  source.shinagaki = async (_username, _id, _signal, period) => {
    periods.push(period!)
    if (period === 'latest') { entered(); await gate }
    return []
  }
  const service = new ShinagakiService(store, source, new PixivStorage(root, 'shinagaki'), listStore,
    () => new Date('2026-11-18T00:00:00Z'))
  t.after(() => service.close())
  service.start('owner')
  let detail: ReturnType<typeof service.gallery>
  try {
    await started
    detail = service.gallery('owner', '1', true)
  } finally { release() }
  await detail
  for (let i = 0; i < 100 && service.status('owner').busy; i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(service.status('owner').status, 'succeeded')
  assert.equal(service.status('owner').skipped, 0)
  assert.deepEqual(service.status('owner').items, [{
    boothId: '1', name: 'Circle 1', imageUrl: '/api/booths/images/c109/1_1.jpg', username: 'artist', status: 'succeeded', message: null,
  }])
  assert.deepEqual(periods, ['latest', 'c108'])

  // Running batch again immediately skips the booth without upstream calls
  periods.length = 0
  service.start('owner')
  for (let i = 0; i < 100 && service.status('owner').busy; i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(service.status('owner').status, 'succeeded')
  assert.equal(service.status('owner').skipped, 1)
  assert.equal(service.status('owner').items[0]?.status, 'skipped')
  assert.deepEqual(periods, [])
})

test('cancelling a shinagaki batch aborts its work and leaves later booths unstarted', async t => {
  const { root, store, source, listStore } = await fixture(t)
  store.row.numberId = '11'
  store.shinagakiFavorites = async () => [
    { id: '1', name: 'First', username: 'artist', imageUrl: null },
    { id: '2', name: 'Second', username: 'other', imageUrl: null },
  ]
  let entered!: () => void
  const started = new Promise<void>(resolve => { entered = resolve })
  let aborted = false
  source.large = async () => ({ body: png, extension: 'png' })
  source.shinagaki = async (_username, _id, signal) => {
    entered()
    await new Promise<void>((_resolve, reject) => {
      signal.addEventListener('abort', () => { aborted = true; reject(signal.reason) }, { once: true })
    })
    return []
  }
  const service = new ShinagakiService(store, source, new PixivStorage(root, 'shinagaki'), listStore)
  t.after(() => service.close())
  service.start('owner')
  await started
  assert.equal(service.status('owner').items[0]?.status, 'running')
  assert.equal(service.status('owner').items[1]?.name, 'Second')
  assert.equal(service.status('owner').items[1]?.username, 'other')
  assert.throws(() => service.cancel('other'), /没有正在执行/)
  service.cancel('owner')
  for (let i = 0; i < 100 && service.status('owner').busy; i++) await new Promise(resolve => setTimeout(resolve, 10))
  const result = service.status('owner')
  assert.equal(result.status, 'cancelled')
  assert.equal(result.completed, 0)
  assert.deepEqual(result.items.map(item => item.status), ['cancelled', 'cancelled'])
  assert.equal(aborted, true)
  assert.equal(await listStore.read('shinagaki-new', '11'), null)
  assert.throws(() => service.cancel('owner'), /没有正在执行/)
  source.shinagaki = async () => []
  service.start('owner')
  for (let i = 0; i < 100 && service.status('owner').busy; i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(service.status('owner').status, 'succeeded')
})

test('cancelling a batch does not abort a shared detail refresh', async t => {
  const { root, store, source, listStore } = await fixture(t)
  store.row.numberId = '11'
  let release!: () => void, entered!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const started = new Promise<void>(resolve => { entered = resolve })
  let signal!: AbortSignal
  source.large = async () => ({ body: png, extension: 'png' })
  source.shinagaki = async (_username, _id, current, period) => {
    if (period === 'latest') { signal = current; entered(); await gate; current.throwIfAborted() }
    return []
  }
  const service = new ShinagakiService(store, source, new PixivStorage(root, 'shinagaki'), listStore)
  t.after(() => { release(); return service.close() })
  service.start('owner')
  await started
  const detail = service.gallery('owner', '1', true)
  // Give the detail request time to join the existing refresh.
  await new Promise(resolve => setTimeout(resolve, 20))
  service.cancel('owner')
  for (let i = 0; i < 100 && service.status('owner').busy; i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(service.status('owner').status, 'cancelled')
  assert.equal(signal.aborted, false)
  release()
  assert.ok(await detail)
})

test('品書 batch deduplicates accounts by username and numeric ID', () => {
  assert.deepEqual(uniqueTwitterAccounts([
    { id: '1', username: 'Alice', numberId: null },
    { id: '2', username: 'oldname', numberId: '11' },
    { id: '3', username: 'alice', numberId: '11' },
    { id: '4', username: 'other', numberId: '12' },
  ]), ['1', '4'])
})

test('TweetAPI target account errors fail only their booth and allow later booths to complete', async t => {
  for (const [endpoint, status, message] of [
    ['resolve', 403, 'User is suspended'],
    ['media', 403, 'User is suspended'],
    ['resolve', 404, 'User is unavailable'],
    ['media', 404, 'User is unavailable'],
  ] as const) {
    const { root, store, listStore } = await fixture(t)
    store.shinagakiFavorites = async () => [
      { id: '1', name: 'Unavailable', username: 'bad', imageUrl: null },
      { id: '2', name: 'Available', username: 'good', imageUrl: null },
    ]
    store.booth = async id => ({
      id, username: id === '1' ? 'bad' : 'good', numberId: id === '1' ? (endpoint === 'resolve' ? null : '11') : '22',
      updatedAt: null, shinagakiUpdatedAt: null,
    })
    const requests: string[] = []
    const source = new RettiwtSource({ tweetApiKey: 'test-key', mediaMinIntervalMs: 0 }, undefined, async input => {
      const url = new URL(String(input))
      requests.push(`${url.pathname}?${url.searchParams}`)
      if (url.pathname === '/tw-v2/user/by-username' && url.searchParams.get('username') === 'bad') {
        return Response.json({ message }, { status })
      }
      if (url.pathname === '/tw-v2/user/photos' && url.searchParams.get('userId') === '11') {
        return Response.json({ message }, { status })
      }
      assert.equal(url.pathname, '/tw-v2/user/photos')
      assert.equal(url.searchParams.get('userId'), '22')
      return Response.json({ data: [], pagination: {} })
    })
    source.shinagaki = async (username, id, signal) => {
      await source.shinagakiCandidates(username, id, signal)
      return []
    }
    const service = new ShinagakiService(store, source, new PixivStorage(root, 'shinagaki'), listStore)
    t.after(async () => { await service.close(); await source.close() })
    service.start('owner')
    for (let i = 0; i < 200 && service.status('owner').busy; i++) await new Promise(resolve => setTimeout(resolve, 10))
    const result = service.status('owner')
    assert.equal(result.status, 'failed')
    assert.equal(result.completed, 2)
    assert.equal(result.failed, 1)
    assert.deepEqual(result.items.map(item => item.status), ['failed', 'succeeded'])
    assert.match(result.items[0]?.message ?? '', new RegExp(message))
    assert.ok(requests[0]?.includes(endpoint === 'resolve' ? 'username=bad' : 'userId=11'))
    assert.ok(requests.slice(1).some(url => url.includes('userId=22')))
    assert.equal(await listStore.read('shinagaki-new', '11'), null)
    assert.ok(await listStore.read('shinagaki-new', '22'))
  }
})

test('品書 batch processes only the owner favorites and stops on Twitter access errors', async t => {
  const { root, store, source, listStore } = await fixture(t)
  let time = new Date('2026-11-18T00:00:00Z')
  store.favorites = async (userId, missingOnly) => {
    assert.equal(userId, 'owner'); assert.equal(missingOnly, false)
    return ['1', '2']
  }
  store.isFavorite = async userId => userId === 'owner'
  let release!: () => void, entered!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const started = new Promise<void>(resolve => { entered = resolve })
  source.shinagaki = async () => { entered(); await gate; return [] }
  source.large = async () => ({ body: png, extension: 'png' })
  const service = new ShinagakiService(store, source, new PixivStorage(root, 'shinagaki'), listStore, () => time)
  t.after(() => service.close())
  service.start('owner')
  try {
    await started
    assert.equal(service.status('owner').status, 'running')
    assert.equal(service.status('other').status, 'idle')
    assert.equal(service.status('other').total, 0)
    assert.equal(service.status('other').busy, true)
    assert.throws(() => service.start('other'), /正在执行/)
  } finally { release() }
  const wait = async () => {
    for (let i = 0; i < 100; i++) {
      const state = service.status('owner')
      if (!state.busy) return state
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    throw new Error('品书任务未结束')
  }
  const finished = await wait()
  assert.equal(finished.status, 'succeeded')
  assert.equal(finished.total, 2)
  assert.equal(finished.completed, 2)
  assert.equal(finished.skipped, 1)
  time = new Date(time.getTime() + SHINAGAKI_LATEST_INTERVAL + 1)
  store.row.numberId = '22'
  let calls = 0
  const warnings: unknown[][] = [], errors: unknown[][] = []
  t.mock.method(console, 'warn', (...args: unknown[]) => warnings.push(args))
  t.mock.method(console, 'error', (...args: unknown[]) => errors.push(args))
  source.shinagaki = async () => { calls++; throw new TwitterAccessError('Twitter HTTP 429') }
  service.start('owner')
  const failed = await wait()
  assert.equal(failed.status, 'failed')
  assert.equal(failed.completed, 1)
  assert.equal(failed.failed, 1)
  assert.equal(failed.items[0]?.status, 'failed')
  assert.match(failed.items[0]?.message ?? '', /429/)
  assert.equal(failed.items[1]?.status, 'pending')
  assert.match(failed.message!, /429/)
  assert.equal(calls, 1)
  assert.deepEqual(warnings, [['Shinagaki batch failed:', 'Twitter HTTP 429']])
  assert.deepEqual(errors, [])
  source.shinagaki = async () => { throw new TwitterAccessError('TweetAPI 访问被拒绝（HTTP 403）') }
  service.start('owner')
  const forbidden = await wait()
  assert.deepEqual(forbidden.items.map(item => item.status), ['failed', 'pending'])
  calls = 0
  source.shinagaki = async () => { calls++; throw new TwitterQuotaError(120) }
  service.start('owner')
  const limited = await wait()
  assert.equal(limited.status, 'failed')
  assert.equal(calls, 1)
  source.shinagaki = async () => { throw new Error('test failure') }
  service.start('owner')
  const partial = await wait()
  assert.equal(partial.status, 'failed')
  assert.equal(partial.completed, 2)
  assert.equal(partial.failed, 1)
  assert.equal(partial.skipped, 1)
  assert.ok(errors.some(args => args[0] === 'Shinagaki booth check failed:' && args[2] instanceof Error))
  source.shinagaki = async (_username, _id, _signal, period) => {
    throw new Error(period === 'latest' ? '最新采集失败' : '历史采集失败')
  }
  service.start('owner')
  const multiple = await wait()
  assert.match(multiple.items[0]?.message ?? '', /最新采集失败/)
  assert.match(multiple.items[0]?.message ?? '', /历史采集失败/)
})

test('品書 routes require authentication and a favorite and enforce same-origin refresh', async t => {
  const { root, store, source, storage, listStore } = await fixture(t)
  const shinagaki = new ShinagakiService(store, source, new PixivStorage(root, 'shinagaki'), listStore)
  const service = new TwitterService(store, source, storage, undefined, listStore, shinagaki)
  t.after(() => service.close())
  source.shinagaki = async (_username, _id, _signal, period) => period === 'c108' ? [twitterImage('31')] : []
  source.large = async () => ({ body: png, extension: 'png' })
  const auth = new MemoryAuthStore()
  auth.users.set('owner', { id: 'owner', username: 'owner', isAdmin: false, passwordHash: '' })
  await auth.createSession(tokenHash('a'.repeat(64)), 'owner', new Date(Date.now() + 60_000))
  const server = createApp({ checkDatabase: async () => {}, authStore: auth, twitter: service }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/social/twitter`
  const headers = { Cookie: `comike_session=${'a'.repeat(64)}` }
  assert.equal((await fetch(`${base}/shinagaki/booths/1`)).status, 401)
  assert.equal((await fetch(`${base}/shinagaki/indicators`)).status, 401)
  assert.equal((await fetch(`${base}/shinagaki/start`, { method: 'POST' })).status, 401)
  assert.equal((await fetch(`${base}/shinagaki/cancel`, { method: 'POST' })).status, 401)
  assert.equal((await fetch(`${base}/shinagaki/history/clear`, { method: 'POST' })).status, 401)
  store.shinagakiIndicators = async userId => userId === 'owner' ? { '1': { status: 'latest', count: 2 } } : {}
  assert.deepEqual(await (await fetch(`${base}/shinagaki/indicators`, { headers })).json(), { '1': { status: 'latest', count: 2 } })
  assert.equal((await fetch(`${base}/shinagaki/start`, { method: 'POST', headers: { ...headers, Origin: 'https://other.invalid' } })).status, 403)
  assert.equal((await fetch(`${base}/shinagaki/cancel`, { method: 'POST', headers: { ...headers, Origin: 'https://other.invalid' } })).status, 403)
  assert.equal((await fetch(`${base}/shinagaki/history/clear`, { method: 'POST', headers: { ...headers, Origin: 'https://other.invalid' } })).status, 403)
  assert.equal((await fetch(`${base}/shinagaki/history/clear`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ all: true }),
  })).status, 400)
  assert.equal((await fetch(`${base}/shinagaki/start`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: 'other' }),
  })).status, 400)
  assert.equal((await fetch(`${base}/shinagaki/booths/1`, { method: 'POST', headers: { ...headers, Origin: 'https://other.invalid' } })).status, 403)
  store.isFavorite = async () => false
  assert.equal((await fetch(`${base}/shinagaki/booths/1`, { method: 'POST', headers })).status, 403)
  store.isFavorite = async () => true
  const result = await (await fetch(`${base}/shinagaki/booths/1`, { method: 'POST', headers })).json()
  assert.equal(result.images[0].postUrl, 'https://x.com/artist/status/100')
  assert.equal(result.images[0].badge, 'C108')
  const image = await fetch(new URL(result.images[0].url, base), { headers })
  assert.equal(image.status, 200)
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png)
  assert.equal((await fetch(new URL(result.images[0].url, base))).status, 401)
  assert.equal((await fetch(`${base}/shinagaki/start`, { method: 'POST', headers })).status, 202)
  for (let i = 0; i < 100 && shinagaki.status('owner').busy; i++) await new Promise(resolve => setTimeout(resolve, 10))
  const status = await (await fetch(`${base}/shinagaki/status`, { headers })).json()
  assert.equal(status.status, 'succeeded')
  assert.equal(status.total, 1)
  const cleared = await fetch(`${base}/shinagaki/history/clear`, { method: 'POST', headers })
  assert.equal(cleared.status, 200)
  assert.deepEqual(await cleared.json(), { cleared: 1 })
  store.row.numberId = '22'
  source.shinagaki = async () => { throw new TwitterAccessError('Twitter 搜索暂不可用（HTTP 404）') }
  const warnings: unknown[][] = [], errors: unknown[][] = []
  t.mock.method(console, 'warn', (...args: unknown[]) => warnings.push(args))
  t.mock.method(console, 'error', (...args: unknown[]) => errors.push(args))
  const unavailable = await fetch(`${base}/shinagaki/booths/1`, { method: 'POST', headers })
  assert.equal(unavailable.status, 503)
  assert.match((await unavailable.json()).message, /搜索暂不可用.*HTTP 404/)
  assert.deepEqual(warnings, [['Twitter image request failed:', 'Twitter 搜索暂不可用（HTTP 404）']])
  assert.deepEqual(errors, [])
  let entered!: () => void
  const started = new Promise<void>(resolve => { entered = resolve })
  source.shinagaki = async (_username, _id, signal) => {
    entered()
    await new Promise<void>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
    return []
  }
  assert.equal((await fetch(`${base}/shinagaki/start`, { method: 'POST', headers })).status, 202)
  await started
  assert.equal((await fetch(`${base}/shinagaki/cancel`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: 'other' }),
  })).status, 400)
  const cancelled = await fetch(`${base}/shinagaki/cancel`, { method: 'POST', headers })
  assert.equal(cancelled.status, 202)
  for (let i = 0; i < 100 && shinagaki.status('owner').busy; i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(shinagaki.status('owner').status, 'cancelled')
})

test('Twitter previews request large photos and video covers without changing thumbnail downloads', async () => {
  const urls: string[] = []
  const source = new RettiwtSource({}, undefined, async (input, options) => {
    urls.push(String(input))
    assert.equal(options?.redirect, 'manual')
    assert.equal(new Headers(options?.headers).get('authorization'), null)
    return new Response(png)
  })
  const signal = AbortSignal.timeout(2000)
  await source.large('https://pbs.twimg.com/media/photo?format=jpg&name=thumb', signal)
  assert.equal(new URL(urls[0]!).searchParams.get('name'), 'large')
  await source.large('https://pbs.twimg.com/ext_tw_video_thumb/12.jpg:thumb', signal)
  assert.equal(urls[1], 'https://pbs.twimg.com/ext_tw_video_thumb/12.jpg:large')
  await source.download('https://pbs.twimg.com/media/photo.jpg', signal)
  assert.equal(new URL(urls[2]!).searchParams.get('name'), 'thumb')
  await assert.rejects(source.large('https://evil.invalid/photo.jpg', signal), /URL/)
  assert.equal(urls.length, 3)
  const oversized = new RettiwtSource({}, undefined, async () => new Response(png, { headers: { 'Content-Length': String(20 * 1024 * 1024 + 1) } }))
  await assert.rejects(oversized.large('https://pbs.twimg.com/media/photo.jpg', signal), /20 MiB/)
})

test('Twitter following reads all cursor pages and deduplicates numeric users', async () => {
  const calls: (string | undefined)[] = []
  const progress: number[][] = []
  const client: TwitterClient = {
    async details(username) { assert.equal(username, 'my_account'); return { id: '11', followingsCount: 3 } },
    async media() { throw new Error('Following import must not fetch media') },
    async following(id, count, cursor) {
      assert.equal(id, '11'); assert.equal(count, 100); calls.push(cursor)
      if (!cursor) return { list: [{ id: '21', userName: 'Artist_A' }, { id: '22', userName: 'artist_b' }], next: 'second' }
      if (cursor === 'second') return { list: [{ id: '22', userName: 'ARTIST_B' }, { id: '23', userName: 'Artist_C' }], next: 'end' }
      return { list: [], next: 'changing-empty-cursor' }
    },
  }
  const source = new RettiwtSource({}, client)
  const signal = new AbortController().signal
  assert.deepEqual(await source.following('my_account', signal, (...values) => progress.push(values)),
    ['artist_a', 'artist_b', 'artist_c'])
  assert.deepEqual(calls, [undefined, 'second', 'end'])
  assert.deepEqual(progress, [[1, 2, 3], [2, 3, 3], [3, 3, 3]])

  let pages = 0
  client.details = async () => ({ id: '11', followingsCount: 101 })
  client.following = async () => {
    pages++
    return { list: [{ id: String(1000 + pages), userName: `artist_${pages}` }], next: pages < 101 ? `page-${pages}` : '' }
  }
  assert.equal((await source.following('my_account', signal)).length, 101)
  assert.equal(pages, 101, 'Do not inherit the 100-page media cutoff')
})

test('Twitter following accepts count mismatches but rejects malformed, looping, inaccessible and aborted lists', async () => {
  const client: TwitterClient = {
    async details() { return { id: '11', followingsCount: 2 } },
    async media() { throw new Error('Unused') },
    async following() { return { list: [{ id: '21', userName: 'artist' }], next: '' } },
  }
  const source = new RettiwtSource({}, client)
  const signal = new AbortController().signal
  assert.deepEqual(await source.following('owner', signal), ['artist'])
  client.following = async () => ({ list: [], next: 'not-an-end' })
  assert.deepEqual(await source.following('owner', signal), [])
  client.following = async () => ({ list: [{ id: '21', userName: 'artist' }], next: 'same' })
  await assert.rejects(source.following('owner', signal), /无进展/)
  client.following = async () => ({ list: [{ id: '21', userName: 'invalid@name' }], next: '' })
  await assert.rejects(source.following('owner', signal), /账号格式/)
  client.details = async () => ({ id: '11' })
  await assert.rejects(source.following('owner', signal), /关注总数/)
  client.details = async () => ({ id: '11', followingsCount: 0 })
  client.following = async () => ({ list: [], next: '' })
  assert.deepEqual(await source.following('owner', signal), [])
  client.following = async () => { throw { status: 429, config: { secret: 'must-not-log' } } }
  await assert.rejects(source.following('owner', signal),
    error => error instanceof TwitterAccessError && error.message.includes('429') && !error.message.includes('must-not-log'))
  await assert.rejects(new RettiwtSource().following('owner', signal), /TWITTER_API_KEY/)
  const controller = new AbortController()
  controller.abort(new Error('test following cancellation'))
  await assert.rejects(source.following('owner', controller.signal), /test following cancellation/)
})

test('Rettiwt resolves permanent IDs, paginates media and downloads only thumb photos/video covers', async () => {
  const cursors: (string | undefined)[] = []
  const tweet = (id: string, owner = '11') => ({
    id, createdAt: new Date(Date.UTC(2026, 10, 1, 0, Number(id))).toISOString(),
    tweetBy: { id: owner },
    raw: { legacy: { extended_entities: { media: [{ id_str: id, media_url_https: `https://pbs.twimg.com/ext_tw_video_thumb/${id}.jpg` }] } } },
  })
  const client: TwitterClient = {
    async details(name) { assert.equal(name, 'artist'); return { id: '11' } },
    async media(id, count, cursor) {
      assert.equal(id, '11'); assert.equal(count, 20); cursors.push(cursor)
      return cursor ? { list: Array.from({ length: 10 }, (_, i) => tweet(String(20 - i))), next: '' }
        : { list: [
          { ...tweet('1'), raw: { legacy: {} } },
          { ...tweet('2'), raw: { legacy: { extended_entities: { media: [] } } } },
          tweet('22'), tweet('99', '22'),
        ], next: 'page2' }
    },
  }
  const source = new RettiwtSource({}, client, async (input, options) => {
    const url = new URL(String(input))
    assert.equal(url.hostname, 'pbs.twimg.com')
    assert.ok(url.pathname.endsWith('.jpg:thumb'))
    assert.equal(url.searchParams.has('name'), false)
    assert.equal(url.searchParams.has('format'), false)
    assert.equal(new Headers(options?.headers).get('authorization'), null)
    return new Response(png)
  })
  const signal = new AbortController().signal
  assert.equal(await source.resolve('artist', signal), '11')
  const images = await source.latest('11', signal)
  assert.deepEqual(images.map(image => image.id), ['22', '20', '19', '18', '17', '16', '15', '14', '13', '12'])
  assert.deepEqual(cursors, [undefined, 'page2'])
  assert.deepEqual(await source.download(images[0]!.url, signal), { body: png, extension: 'png' })
  await assert.rejects(source.download('https://pbs.twimg.com.evil.invalid/a.jpg', signal), /URL/)
  await assert.rejects(new RettiwtSource().latest('11', signal), /TWITTER_API_KEY/)
  client.media = async () => ({ list: [{ ...tweet('1'), raw: {} }], next: '' })
  await assert.rejects(source.latest('11', signal), /媒体条目格式无效/)
  client.media = async () => ({ list: [{ ...tweet('1'), createdAt: 'invalid' }], next: '' })
  await assert.rejects(source.latest('11', signal), /发布时间或 ID 无效/)
  client.media = async () => ({ list: [tweet('3')], next: 'repeated' })
  await assert.rejects(source.latest('11', signal), /分页无进展/)
  client.media = async () => { throw { status: 429, config: { secret: 'must-not-log' } } }
  await assert.rejects(source.latest('11', signal), error => error instanceof TwitterAccessError && error.message.includes('429'))
})

test('latest media use publication time and attachment order, confirm pagination and ignore old pinned media IDs', async () => {
  const tweet = (id: string, createdAt: string, ids: string[]) => ({
    id, createdAt, tweetBy: { id: '11' },
    raw: { legacy: { extended_entities: { media: ids.map(id_str => ({
      id_str, media_url_https: `https://pbs.twimg.com/media/${id_str}.jpg`,
    })) } } },
  })
  const calls: (string | undefined)[] = []
  const client: TwitterClient = {
    async details() { return { id: '11' } },
    async media(_id, _count, cursor) {
      calls.push(cursor)
      if (!cursor) return { list: [
        tweet('10', '2020-01-01T00:00:00Z', ['1', ...Array.from({ length: 12 }, (_, i) => String(9900 + i))]),
        tweet('300', '2026-11-18T00:00:00Z', ['1', '900']),
      ], next: 'newer-than-pin' }
      if (cursor === 'newer-than-pin') return {
        list: [tweet('200', '2026-11-17T00:00:00Z', ['10', '30', '20', '40', '50', '60', '70', '80', '90', '100'])], next: 'older',
      }
      assert.equal(cursor, 'older')
      return { list: [tweet('100', '2026-11-16T00:00:00Z', ['99999'])], next: 'unneeded' }
    },
  }
  const images = await new RettiwtSource({}, client).latest('11', new AbortController().signal)
  assert.deepEqual(images.map(image => image.id), ['1', '900', '10', '30', '20', '40', '50', '60', '70', '80'])
  assert.equal(images[0]!.tweetId, '300')
  assert.equal(images[0]!.publishedAt.toISOString(), '2026-11-18T00:00:00.000Z')
  assert.deepEqual(images.slice(2).map(image => image.mediaIndex), [0, 1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(calls, [undefined, 'newer-than-pin', 'older'])
})

test('empty media pages end pagination even when X keeps issuing new cursors', async () => {
  for (const count of [0, 4, 14]) {
    let pages = 0
    const client: TwitterClient = {
      async details() { return { id: '11' } },
      async media() {
        pages++
        return {
          list: pages === 1 ? Array.from({ length: count }, (_, index) => ({
            id: String(100 - index), createdAt: new Date(Date.UTC(2026, 10, 18) - index * 1000).toISOString(),
            tweetBy: { id: '11' },
            raw: { legacy: { extended_entities: { media: [{
              id_str: String(200 - index), media_url_https: `https://pbs.twimg.com/media/${200 - index}.jpg`,
            }] } } },
          })) : [],
          next: `cursor-${pages}`,
        }
      },
    }
    const images = await new RettiwtSource({}, client).latest('11', new AbortController().signal)
    assert.deepEqual(images.map(image => image.id), Array.from({ length: Math.min(count, 10) }, (_, index) => String(200 - index)))
    assert.equal(pages, count ? 2 : 1, 'An empty page must stop pagination without waiting for a missing cursor')
  }
})

test('photo and video cover URLs keep thumb size without requesting originals or retrying real 404s', async () => {
  const requests: string[] = []
  const source = new RettiwtSource({}, undefined, async input => {
    requests.push(String(input))
    return requests.length <= 5 ? new Response(png) : new Response(null, { status: 404 })
  })
  const signal = new AbortController().signal
  for (const bucket of ['amplify_video_thumb', 'ext_tw_video_thumb', 'tweet_video_thumb']) {
    await source.download(`https://pbs.twimg.com/${bucket}/11/img/cover.jpg?format=jpg&name=orig`, signal)
    assert.equal(requests.at(-1), `https://pbs.twimg.com/${bucket}/11/img/cover.jpg:thumb`)
  }
  await source.download('https://pbs.twimg.com/amplify_video_thumb/11/img/cover.jpg:thumb', signal)
  assert.equal(requests.at(-1), 'https://pbs.twimg.com/amplify_video_thumb/11/img/cover.jpg:thumb')
  await source.download('https://pbs.twimg.com/media/photo.jpg?name=orig', signal)
  const photo = new URL(requests.at(-1)!)
  assert.equal(photo.pathname, '/media/photo')
  assert.equal(photo.searchParams.get('format'), 'jpg')
  assert.equal(photo.searchParams.get('name'), 'thumb')
  await assert.rejects(source.download('https://pbs.twimg.com/media/missing.jpg', signal), /HTTP 404/)
  assert.equal(requests.length, 6)
})

test('browser Cookie keys accept separator whitespace without changing credential values', () => {
  const canonical = 'other=a=b%3D;auth_token=abc123;ct0=def456;twid=u%3D11;'
  for (const cookie of [
    'other=a=b%3D; auth_token=abc123; ct0=def456; twid=u%3D11',
    '  other=a=b%3D; \tauth_token=abc123;  ct0=def456; twid=u%3D11;  ; ',
    canonical,
  ]) {
    const key = normalizeTwitterApiKey(Buffer.from(cookie, 'ascii').toString('base64'))
    assert.equal(Buffer.from(key, 'base64').toString('ascii'), canonical)
  }
})

test('Twitter API errors preserve safe network/status diagnostics without exposing credentials', async () => {
  const cases = [
    { error: { code: 'ECONNRESET', config: { secret: 'must-not-log' } }, match: /ECONNRESET.*TWITTER_PROXY_URL/ },
    { error: { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }, match: /UND_ERR_CONNECT_TIMEOUT.*TWITTER_PROXY_URL/ },
    { error: { response: { status: 403, data: 'must-not-log' } }, match: /HTTP 403/ },
    { error: { response: { status: 401, data: 'must-not-log' } }, match: /HTTP 401.*TWITTER_API_KEY/ },
    { error: { response: { status: 502 } }, match: /HTTP 502/ },
    { error: { code: 'KEY_BYTE_INDICES_EXTRACTION_ERROR', message: 'must-not-log' }, match: /请求标识初始化失败/ },
    { error: new Error('must-not-log'), match: /Twitter API 请求失败/ },
  ]
  for (const { error, match } of cases) {
    const source = new RettiwtSource({}, {
      async details() { throw error },
      async media() { throw error },
    })
    await assert.rejects(source.resolve('artist', new AbortController().signal), reason => {
      assert.ok(reason instanceof Error)
      assert.match(reason.message, match)
      assert.ok(!reason.stack?.includes('must-not-log'))
      assert.equal(reason.cause, undefined)
      return true
    })
  }
})

test('Twitter search 404 stops both event checks without saving a successful C108 check', async t => {
  const { root, store, listStore } = await fixture(t)
  store.row.numberId = '11'
  let calls = 0
  const source = new RettiwtSource({ twitterApiIoKey: 'test-key', apiIoMinIntervalMs: 0 }, {
    async details() { throw { response: { status: 404 } } },
    async media() { return { list: [], next: '' } },
  }, async input => {
    const url = new URL(String(input))
    if (url.pathname === '/oapi/my/info') return Response.json({ recharge_credits: 1000 })
    calls++
    return new Response('must-not-log', { status: 404 })
  })
  t.after(() => source.close())
  const service = new ShinagakiService(store, source, new PixivStorage(root, 'shinagaki'), listStore)
  t.after(() => service.close())
  await assert.rejects(service.gallery('owner', '1', true), error => {
    assert.ok(error instanceof TwitterAccessError)
    assert.match(error.message, /搜索接口不可用.*HTTP 404/)
    assert.ok(!error.stack?.includes('must-not-log'))
    return true
  })
  assert.equal(calls, 1)
  assert.equal(await listStore.read('shinagaki-v2', '11'), null)
  assert.equal(await listStore.read('shinagaki-new', '11'), null)
  await assert.rejects(source.resolve('artist', new AbortController().signal), error =>
    error instanceof Error && !(error instanceof TwitterAccessError) && /HTTP 404/.test(error.message))
})

test('Rettiwt internal native fetch uses only its own request-scoped proxy', async t => {
  const previous = getGlobalDispatcher()
  const direct = new MockAgent(), proxied = new MockAgent()
  direct.disableNetConnect(); proxied.disableNetConnect()
  direct.get('https://abs.twimg.com').intercept({ path: '/probe' }).reply(200, '22')
  proxied.get('https://abs.twimg.com').intercept({ path: '/probe' }).reply(200, '11')
  setGlobalDispatcher(direct)
  t.mock.method(ProxyAgent.prototype, 'dispatch', (options, handler) => proxied.dispatch(options, handler))
  const source = new RettiwtSource({ proxyUrl: 'http://127.0.0.1:9999' }, {
    async details() { return { id: await (await fetch('https://abs.twimg.com/probe')).text() } },
    async media() { return { list: [], next: '' } },
  })
  try {
    const [id, unrelated] = await Promise.all([
      source.resolve('artist', new AbortController().signal),
      fetch('https://abs.twimg.com/probe').then(response => response.text()),
    ])
    assert.equal(id, '11')
    assert.equal(unrelated, '22')
    direct.assertNoPendingInterceptors(); proxied.assertNoPendingInterceptors()
  } finally {
    await source.close()
    setGlobalDispatcher(previous)
    await Promise.all([direct.close(), proxied.close()])
  }
})

test('Twitter cached galleries stay local-only, batches persist thumbnails, resolve once and preserve cache on failures', async t => {
  const { root, storage, store, source, service, calls, setTime } = await fixture(t)
  assert.deepEqual(await service.gallery('1'), { images: [], missingCount: 0, refreshNeeded: true })
  assert.deepEqual(calls, [])
  assert.equal(await service.checkBooth('1'), 'updated')
  assert.deepEqual((await service.gallery('1'))!.images.map(image => image.id), ['11', '13', '12'])
  assert.deepEqual(await readdir(root), ['twitter'])
  assert.equal(store.row.numberId, '11')
  assert.equal(await service.checkBooth('1'), 'skipped')
  assert.equal(calls.filter(call => call.startsWith('resolve:')).length, 1)
  setTime(new Date('2026-11-18T01:00:00Z'))
  const originalTime = store.row.updatedAt
  source.latest = async () => [twitterImage('14')]
  source.download = async () => { throw new Error('Download failed') }
  await assert.rejects(service.checkBooth('1'), /Download failed/)
  assert.equal(store.row.updatedAt, originalTime)
  assert.deepEqual(store.records, ['11', '13', '12'])
  assert.equal((await storage.list('11')).length, 3)
})

test('Twitter detail and batches share persisted lists, repair missing files within ten minutes and refresh after the strict boundary', async t => {
  const { service, source, store, storage, calls, listStore, setTime } = await fixture(t)
  const start = new Date('2026-11-18T00:00:00Z')
  const signal = new AbortController().signal
  await service.liveGallery('1', signal)
  assert.equal(await service.checkBooth('1'), 'updated', 'Batch fills files missing after a detail list fetch')
  const file = (await storage.list('11'))[0]!
  await unlink(join(storage.directory('11'), file.name))
  assert.equal(await service.checkBooth('1'), 'updated', 'Fresh lists must not block missing-file repairs')
  assert.equal(calls.filter(call => call === 'media:11').length, 1)
  setTime(new Date(start.getTime() + IMAGE_LIST_INTERVAL))
  assert.equal((await service.gallery('1'))!.refreshNeeded, false)
  await service.liveGallery('1', signal)
  assert.equal(calls.filter(call => call === 'media:11').length, 1)
  const restarted = new TwitterService(store, source, storage, () => new Date(start.getTime() + IMAGE_LIST_INTERVAL), listStore)
  try { await restarted.liveGallery('1', signal) } finally { await restarted.close() }
  assert.equal(calls.filter(call => call === 'media:11').length, 1, 'Restarted services reuse persisted list metadata')
  setTime(new Date(start.getTime() + IMAGE_LIST_INTERVAL + 1))
  assert.equal((await service.gallery('1'))!.refreshNeeded, true)
  assert.equal(calls.filter(call => call === 'media:11').length, 1, 'Status inspection must not fetch the provider list')
  await service.liveGallery('1', signal)
  assert.equal(calls.filter(call => call === 'media:11').length, 2)
})

test('Twitter live galleries share ten-minute lists with batches and forward new images while saving in the background', async t => {
  const { service, store, source, storage, calls, setTime } = await fixture(t)
  await service.checkBooth('1')
  const timestamp = store.row.updatedAt
  source.latest = async () => { calls.push('live'); return [twitterImage('14'), twitterImage('11')] }
  setTime(new Date('2026-11-18T00:10:00.001Z'))
  const stage = storage.stage.bind(storage)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  t.mock.method(storage, 'stage', async (...args: Parameters<PixivStorage['stage']>) => {
    await gate
    return stage(...args)
  })
  const signal = new AbortController().signal
  const result = await service.liveGallery('1', signal)
  assert.equal(result!.missingCount, 1)
  assert.equal(result!.images[1]!.url, '/api/social/twitter/images/11/11.png')
  assert.deepEqual(store.records, ['14', '11'])
  const token = result!.images[0]!.url.split('/').at(-1)!
  try {
    const images = await Promise.all([service.liveImage(token), service.liveImage(token)])
    assert.ok(images.every(image => image.body.equals(png)))
    assert.equal(calls.filter(call => call.includes('/14.jpg')).length, 1)
    assert.deepEqual((await service.gallery('1'))!.images.map(image => image.id), ['11'])
    await assert.rejects(service.liveImage(`${token}bad`), /图片链接无效/)
  } finally { release() }
  await service.liveGallery('1', signal)
  assert.equal(calls.filter(call => call === 'live').length, 1)
  assert.equal(store.row.updatedAt, timestamp, 'Detail sync must not mark a whole batch crawl completed')
  await service.close()
  assert.deepEqual((await service.gallery('1'))!.images.map(image => image.id), ['14', '11'])
  assert.equal((await storage.list('11')).length, 4)
})

test('Twitter live galleries resolve IDs without downloading thumbnails, preserve cache on failures and persist empty latest lists', async t => {
  const { service, store, source, calls, setTime } = await fixture(t)
  await service.liveGallery('1', new AbortController().signal)
  assert.equal(store.row.numberId, '11')
  assert.deepEqual(calls, ['resolve:artist', 'media:11'])
  source.latest = async () => { throw new Error('List unavailable') }
  setTime(new Date('2026-11-18T00:10:00.001Z'))
  await assert.rejects(service.liveGallery('1', new AbortController().signal), /List unavailable/)
  assert.deepEqual(store.records, ['11', '13', '12'])
  source.latest = async () => []
  assert.deepEqual(await service.liveGallery('1', new AbortController().signal), { images: [], missingCount: 0 })
  assert.deepEqual(store.records, [])
})

test('Twitter routes enforce session ownership, protect live requests and serve cached galleries publicly', async t => {
  const { service, source, store, calls, setTime } = await fixture(t)
  const auth = new MemoryAuthStore()
  auth.users.set('owner', { id: 'owner', username: 'owner', isAdmin: false, passwordHash: '' })
  await auth.createSession(tokenHash('a'.repeat(64)), 'owner', new Date(Date.now() + 60_000))
  const server = createApp({ checkDatabase: async () => {}, authStore: auth, twitter: service }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/social/twitter`
  const headers = { Cookie: `comike_session=${'a'.repeat(64)}`, 'Content-Type': 'application/json' }
  assert.equal((await fetch(`${base}/status`)).status, 401)
  assert.equal((await fetch(`${base}/start`, { method: 'POST' })).status, 401)
  assert.equal((await fetch(`${base}/live/booths/1`)).status, 401)
  assert.equal((await fetch(`${base}/live/images/invalid`)).status, 401)
  assert.equal((await fetch(`${base}/preview/1/14`)).status, 401)
  assert.deepEqual(await (await fetch(`${base}/booths/1`)).json(), { images: [], missingCount: 0, refreshNeeded: true })
  assert.deepEqual(calls, [])
  const post = (body: object, extra = {}) => fetch(`${base}/start`, { method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(body) })
  assert.equal((await post({ mode: 'missing' }, { Origin: 'https://other.invalid' })).status, 403)
  assert.equal((await post({ mode: 'missing', userId: 'other' })).status, 400)
  assert.equal((await post({ mode: 'missing' })).status, 202)
  assert.equal((await finished(service)).status, 'succeeded')
  assert.deepEqual(store.scopes, [{ userId: 'owner', missingOnly: true }])
  const gallery = await (await fetch(`${base}/booths/1`)).json()
  const image = await fetch(new URL(gallery.images[0].url, base))
  assert.equal(image.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png)
  assert.equal((await fetch(`${base}/images/11/bad.svg`)).status, 400)
  source.latest = async () => [twitterImage('14'), twitterImage('11')]
  setTime(new Date('2026-11-18T00:10:00.001Z'))
  const liveResponse = await fetch(`${base}/live/booths/1`, { headers })
  assert.equal(liveResponse.status, 200)
  assert.match(liveResponse.headers.get('cache-control')!, /private/)
  const live = await liveResponse.json()
  assert.equal(live.images.length, 2)
  let previews = 0
  source.large = async url => {
    assert.equal(url, twitterImage('14').url)
    previews++
    return { body: png, extension: 'png' }
  }
  assert.equal((await fetch(`${base}/preview/1/999`, { headers })).status, 404)
  assert.equal((await fetch(`${base}/preview/1/bad`, { headers })).status, 400)
  assert.equal((await fetch(`${base}/preview/999/14`, { headers })).status, 404)
  assert.equal(previews, 0)
  t.mock.method(service.storage, 'stage', async () => { throw new Error('Previews must not be stored') })
  const preview = await fetch(`${base}/preview/1/14`, { headers })
  assert.equal(preview.status, 200)
  assert.equal(preview.headers.get('cache-control'), 'private, no-store')
  assert.equal(preview.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), png)
  assert.equal(previews, 1)
  t.mock.restoreAll()
  const forwarded = await fetch(new URL(live.images[0].url, base), { headers })
  assert.equal(forwarded.status, 200)
  assert.equal(forwarded.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await forwarded.arrayBuffer()), png)
  assert.equal((await fetch(`${base}/live/images/invalid`, { headers })).status, 400)
  assert.equal((await post({ mode: 'missing' })).status, 202)
  assert.equal((await finished(service)).total, 0)
  store.row.updatedAt = null
  source.latest = async () => { throw new TwitterAccessError('Twitter HTTP 429') }
  setTime(new Date('2026-11-18T00:20:00.002Z'))
  await post({ mode: 'refresh' })
  assert.equal((await finished(service)).status, 'failed')
  assert.deepEqual(store.records, ['14', '11'])
})

test('MySQL Twitter migration, numeric ID preservation/invalidation, index and favorite ownership',
  { skip: !db && 'Requires server .env' }, async t => {
    t.after(() => pool!.end())
    const id = `${Date.now()}99201`, userId = randomUUID(), twitterId = `${Date.now()}99211`
    const handle = `t${Date.now()}`
    try {
      await db!.insert(users).values({ id: userId, username: `tw_${userId.slice(0, 20)}`, password_hash: 'test', created_at: new Date() })
      const [owner] = await db!.select().from(users).where(eq(users.id, userId))
      const catalog = new MysqlJobRepository(), store = new MysqlTwitterStore()
      const booth = {
        id, circle_id: `000${id}`, event_id: '9999', comiket: 9999, circle_name: 'Synthetic Twitter fixture',
        weekday: '土', hall: '東', island_code: 'ア', booth_number: '01',
        twitter_id: handle, images: JSON.stringify([`${id}_1.jpg`]), source_url: 'https://example.invalid/', last_crawled_at: '2026-11-18 00:00:00',
      }
      await catalog.saveBooth(booth)
      await db!.insert(userFavorites).values({ user_id: owner!.internal_id, circle_id: booth.circle_id, colour: '#FF0000', memo: '' })
      assert.equal(await store.isFavorite(userId, id), true)
      assert.equal(await store.isFavorite(randomUUID(), id), false)
      assert.deepEqual(await store.favorites(userId, true), [id])
      assert.deepEqual(await store.favorites(randomUUID(), true), [])
      assert.deepEqual(await store.shinagakiFavorites(userId), [{
        id, name: 'Synthetic Twitter fixture', username: handle, imageUrl: `/api/booths/images/c9999/${id}_1.jpg`,
      }])
      assert.deepEqual(await store.shinagakiFavorites(randomUUID()), [])
      await db!.update(userFavorites).set({ colour: null }).where(eq(userFavorites.user_id, owner!.internal_id))
      assert.equal(await store.isFavorite(userId, id), false)
      assert.deepEqual(await store.favorites(userId, false), [])
      await db!.update(userFavorites).set({ colour: '#FF0000' }).where(eq(userFavorites.user_id, owner!.internal_id))
      await store.resolve(handle, twitterId)
      const lists = new MysqlImageListStore()
      const savedList = {
        images: [{ id: '31', url: 'https://pbs.twimg.com/media/test.jpg', tweetId: '30', publishedAt: '2026-08-08T00:00:00Z', mediaIndex: 0 }],
        checkedAt: new Date('2026-11-18T00:00:00Z'),
      }
      await lists.save('shinagaki', twitterId, savedList)
      assert.deepEqual(await store.shinagakiIndicators(userId), { [id]: { status: 'history', count: 1 } })
      assert.deepEqual(await store.shinagakiIndicators(randomUUID()), {})
      await lists.save('shinagaki-v2', twitterId, { ...savedList, images: [] })
      assert.deepEqual(await store.shinagakiIndicators(userId), {})
      await lists.save('shinagaki-v2', twitterId, savedList)
      await lists.save('shinagaki-new', twitterId, {
        ...savedList,
        images: [
          { ...savedList.images[0]!, eventId: 'c107' },
          { ...savedList.images[0]!, id: '32', eventId: 'c107', mediaIndex: 1 },
        ],
      })
      assert.deepEqual(await store.shinagakiIndicators(userId, 'c9999'), { [id]: { status: 'history', count: 2 } })
      assert.deepEqual(await store.shinagakiIndicators(userId, 'c107'), { [id]: { status: 'latest', count: 2 } })
      await lists.save('shinagaki-new', twitterId, {
        ...savedList,
        images: [{ ...savedList.images[0]!, eventId: 'c9999', kind: 'new_release' }],
      })
      assert.deepEqual(await store.shinagakiIndicators(userId, 'c9999'), { [id]: { status: 'latest_release', count: 2 } })
      await db!.update(userFavorites).set({ colour: null }).where(eq(userFavorites.user_id, owner!.internal_id))
      assert.deepEqual(await store.shinagakiIndicators(userId), {})
      await db!.update(userFavorites).set({ colour: '#FF0000' }).where(eq(userFavorites.user_id, owner!.internal_id))
      const imageIds = Array.from({ length: 4 }, (_, i) => String(BigInt(twitterId) + BigInt(i + 1)))
      await store.complete(twitterId, [
        { ...twitterImage(imageIds[3]!), tweetId: '100', publishedAt: new Date('2020-01-01T00:00:00Z') },
        { ...twitterImage(imageIds[0]!, 1), tweetId: '200' },
        { ...twitterImage(imageIds[1]!, 0), tweetId: '200' },
        { ...twitterImage(imageIds[2]!, 0), tweetId: '199' },
      ], new Date('2026-11-18T00:00:00Z'))
      assert.deepEqual(await new MysqlTwitterStore().images(twitterId), [imageIds[1], imageIds[0], imageIds[2], imageIds[3]])
      const [saved] = await db!.select().from(imagesTwitter).where(eq(imagesTwitter.image_id, imageIds[0]!))
      assert.equal(saved!.tweet_id, '200')
      assert.equal(saved!.media_index, 1)
      assert.equal(saved!.tweet_created_at!.toISOString(), '2026-11-18T00:00:00.000Z')
      assert.deepEqual(await store.favorites(userId, true), [])
      const completedAt = (await store.booth(id))!.updatedAt
      await store.replace(twitterId, [twitterImage(imageIds[0]!)])
      assert.deepEqual(await store.images(twitterId), [imageIds[0]])
      assert.equal((await store.booth(id))!.updatedAt!.getTime(), completedAt!.getTime())
      await catalog.saveBooth({ ...booth, twitter_id: handle.toUpperCase() })
      assert.equal((await store.booth(id))!.numberId, twitterId)
      assert.ok((await store.booth(id))!.updatedAt)
      await store.markShinagakiLatestChecked(twitterId, new Date('2026-11-18T00:00:00Z'))
      assert.ok((await store.booth(id))!.shinagakiUpdatedAt)
      await store.markShinagakiHistoryChecked(twitterId, 'c108', new Date('2026-11-18T00:00:00Z'))
      assert.equal(await store.hasShinagakiHistoryCheck(twitterId, 'c108'), true)
      assert.equal(await store.clearShinagakiHistoryChecks(userId), 1)
      assert.equal(await store.hasShinagakiHistoryCheck(twitterId, 'c108'), false)
      await catalog.saveBooth({ ...booth, twitter_id: `${handle}x` })
      assert.equal((await store.booth(id))!.numberId, null)
      assert.equal((await store.booth(id))!.updatedAt, null)
      assert.equal((await store.booth(id))!.shinagakiUpdatedAt, null)
      assert.deepEqual(await store.shinagakiIndicators(userId), {})
    } finally {
      await db!.delete(imagesTwitter).where(eq(imagesTwitter.twitter_number_id, twitterId))
      await db!.delete(shinagakiHistoryChecks).where(eq(shinagakiHistoryChecks.twitter_number_id, twitterId))
      await db!.delete(socialImageLists).where(eq(socialImageLists.artist_id, twitterId))
      await db!.delete(users).where(eq(users.id, userId))
      await db!.delete(booths).where(eq(booths.id, id))
      await db!.delete(circles).where(eq(circles.circle_id, `000${id}`))
    }
  })
