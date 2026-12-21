import assert from 'node:assert/strict'
import test from 'node:test'
import { UserMediaCrawler } from '../src/social/twitter/mediaCrawler.js'
import { TwitterTargetAccountError } from '../src/social/twitter/errors.js'
import { DeepSeekShinagakiClassifier } from '../src/social/twitter/shinagakiClassifier.js'
import { isPotentialShinagakiTweet, matchShinagakiKeywords } from '../src/social/twitter/shinagakiKeywords.js'
import { ShinagakiService } from '../src/social/twitter/shinagaki.js'
import { TwitterToolkit } from '../src/social/twitter/toolkit.js'
import type { ImageList, ImageListStore, ImageProvider } from '../src/social/imageLists.js'
import type { PixivStorage } from '../src/social/pixiv/storage.js'
import type { TwitterStore } from '../src/social/twitter/repository.js'
import { RettiwtSource } from '../src/social/twitter/source.js'
import type { TwitterSource } from '../src/social/twitter/source.js'
import type { GlobalSettings, GlobalSettingsStore } from '../src/globalSettings.js'
import type { TwitterApiIoLogEntry, TwitterApiIoLogRecord, TwitterApiIoLogStore } from '../src/social/twitter/apiIoLogs.js'
import type { EventRecord } from '../src/db/schema.js'
import type { EventStore } from '../src/events/repository.js'

test('matchShinagakiKeywords matches JP, KR, EN, ZH and event short names while avoiding false positives', () => {
  assert.ok(matchShinagakiKeywords('C109のおしながきです！新刊とアクスタ頒布します').length >= 3)
  assert.ok(matchShinagakiKeywords('이번 서코 인포 및 신간 안내입니다').includes('인포'))
  assert.ok(matchShinagakiKeywords('이번 서코 인포 및 신간 안내입니다').includes('신간'))
  assert.ok(matchShinagakiKeywords('Here is my Comiket Catalog & Menu!').includes('catalog'))
  assert.ok(matchShinagakiKeywords('Here is my Comiket Catalog & Menu!').includes('menu'))
  assert.ok(matchShinagakiKeywords('这次CP30的摊宣和场贩来啦').includes('摊宣'))
  assert.ok(matchShinagakiKeywords('冬コミ参加します！').includes('冬コミ'))
  assert.ok(matchShinagakiKeywords('COMIC1☆29で頒布予定').includes('comic1'))
  assert.equal(isPotentialShinagakiTweet('Today I documented my morning coffee'), false)
  assert.equal(isPotentialShinagakiTweet('おはよう！今日もいい天気ですね'), false)
})

test('UserMediaCrawler truncates dense accounts at 10 pages/year quota', async () => {
  const now = new Date('2026-12-08T00:00:00Z')
  let calls = 0
  const mockFetch: typeof fetch = async (input) => {
    calls++
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    assert.equal(url.pathname, '/tw-v2/user/photos')
    // Each page goes back only 10 days, so 10 pages = 100 days (< 1 year)
    const dayOffset = calls * 10
    const created = new Date(now.getTime() - dayOffset * 86400_000).toISOString()
    return new Response(JSON.stringify({
      data: [{
        id: String(100000 + calls),
        createdAt: created,
        text: `C109 新刊サンプル ${calls}`,
        media: [{ id_str: String(200000 + calls), type: 'photo', url: `https://pbs.twimg.com/media/test${calls}.jpg` }],
      }],
      pagination: { nextCursor: `cursor_${calls}` },
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }

  const crawler = new UserMediaCrawler({
    tweetApiKey: 'test-tweetapi-key',
    minIntervalMs: 0,
    fetchOptions: (signal, headers) => ({ signal, ...(headers ? { headers } : {}) }),
    request: mockFetch,
  })

  const res = await crawler.crawl({
    username: 'dense_artist',
    userId: '12345',
    now,
    windowYears: 10,
    pagesPerYear: 10,
  }, AbortSignal.timeout(10_000))

  assert.equal(res.provider, 'tweetapi')
  assert.equal(res.pagesCalled, 10)
  assert.equal(res.truncated, true)
  assert.equal(res.stoppedReason, 'quota_limit_10_pages')
  assert.equal(res.tweets.length, 10)
})

test('TweetAPI account errors expose only recognized account explanations', async () => {
  for (const [status, message, explanation] of [
    [403, 'User is suspended', '账号已被封禁'],
    [404, 'User is unavailable', '账号不可用'],
  ] as const) {
    const request: typeof fetch = async () => Response.json({ message, secret: 'must-not-expose' }, { status })
    const crawler = new UserMediaCrawler({
      tweetApiKey: 'test-key', minIntervalMs: 0,
      fetchOptions: (signal, headers) => ({ signal, ...(headers ? { headers } : {}) }), request,
    })
    await assert.rejects(crawler.crawl({ username: 'artist', userId: '11' }, AbortSignal.timeout(5000)), error => {
      assert.ok(error instanceof TwitterTargetAccountError)
      assert.match(error.message, new RegExp(explanation))
      assert.ok(!error.message.includes('must-not-expose'))
      return true
    })
    const toolkit = new TwitterToolkit({ tweetApiKey: 'test-key' }, undefined, request)
    await assert.rejects(toolkit.tweetApiUserDetails('artist', AbortSignal.timeout(5000)), error => {
      assert.ok(error instanceof TwitterTargetAccountError)
      assert.match(error.message, new RegExp(explanation))
      assert.ok(!error.message.includes('must-not-expose'))
      return true
    })
    await toolkit.close()
  }
  const toolkit = new TwitterToolkit({ tweetApiKey: 'test-key' }, undefined, async () => Response.json({ message: 'not found' }, { status: 404 }))
  assert.equal(await toolkit.tweetApiUserDetails('missing', AbortSignal.timeout(5000)), undefined)
  await toolkit.close()
})

test('UserMediaCrawler falls back to GetXAPI and ignores pinned old tweet on page 1', async () => {
  const now = new Date('2026-12-08T00:00:00Z')
  let calls = 0
  const mockFetch: typeof fetch = async (input) => {
    calls++
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    assert.equal(url.pathname, '/twitter/user/media')
    assert.equal(url.searchParams.get('userName'), 'fallback_artist')
    if (calls === 1) {
      return new Response(JSON.stringify({
        media: [
          // Pinned tweet from 12 years ago (should NOT trigger 10-year stop)
          { id: '90001', created_at: '2014-01-01T00:00:00Z', text: 'pinned old', media: [{ id_str: '80001', type: 'photo', media_url_https: 'https://pbs.twimg.com/media/p1.jpg' }] },
          { id: '90002', created_at: '2026-11-01T00:00:00Z', text: 'C109 お品書き', media: [{ id_str: '80002', type: 'photo', media_url_https: 'https://pbs.twimg.com/media/p2.jpg' }] },
        ],
        has_more: true,
        next_cursor: 'next_2',
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({
      media: [
        { id: '90003', created_at: '2015-05-01T00:00:00Z', text: 'older than 10 years', media: [{ id_str: '80003', type: 'photo', media_url_https: 'https://pbs.twimg.com/media/p3.jpg' }] },
      ],
      has_more: false,
      next_cursor: null,
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }

  const crawler = new UserMediaCrawler({
    getXApiKey: 'test-getx-key',
    minIntervalMs: 0,
    fetchOptions: (signal, headers) => ({ signal, ...(headers ? { headers } : {}) }),
    request: mockFetch,
  })

  const res = await crawler.crawl({
    username: 'fallback_artist',
    userId: '54321',
    now,
    windowYears: 10,
    pagesPerYear: 10,
  }, AbortSignal.timeout(10_000))

  assert.equal(res.provider, 'getxapi')
  assert.equal(res.pagesCalled, 2)
  assert.equal(res.truncated, false)
  assert.equal(res.stoppedReason, 'reached_10_years')
  assert.deepEqual(res.tweets.map(t => t.id), ['90002'])
})

test('DeepSeekShinagakiClassifier batches candidates and distinguishes shinagaki vs new_release', async () => {
  const c109: EventRecord = {
    id: 'c109',
    series_code: 'c',
    branch_code: null,
    edition_code: '109',
    name: 'コミックマーケット109',
    short_name: 'C109',
    start_date: '2026-12-30',
    end_date: '2026-12-31',
    venue_id: 'big-sight',
    catalog_prefix: 'c109',
    has_data: true,
    created_at: new Date(),
  }
  const eventStore: EventStore = {
    list: async () => [c109],
    findById: async (id) => (id === 'c109' ? c109 : null),
    upsert: async (rec) => ({ ...rec, created_at: new Date() }),
  }

  let batchCalls = 0
  const mockFetch: typeof fetch = async (_input, init) => {
    batchCalls++
    const body = JSON.parse(String(init?.body)) as { input: string }
    const userMsg = JSON.parse(body.input) as { tweets: { tweetId: string }[] }
    const results = userMsg.tweets.map(t => {
      if (t.tweetId === '101') return { tweetId: '101', kind: 'shinagaki', eventId: 'c109', unknownEventName: null, reason: '完整品书' }
      if (t.tweetId === '102') return { tweetId: '102', kind: 'new_release', eventId: 'c109', unknownEventName: null, reason: '新刊展示' }
      return { tweetId: t.tweetId, kind: 'none', eventId: null, unknownEventName: null, reason: '无关' }
    })
    return new Response(JSON.stringify({
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ results }) }] }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }

  const classifier = new DeepSeekShinagakiClassifier(eventStore, 'fake-deepseek-key', mockFetch, 2)
  const makeCandidate = (tweetId: string) => ({
    tweetId,
    text: `tweet ${tweetId}`,
    publishedAt: new Date('2026-12-20T00:00:00Z'),
    images: [{ id: `99${tweetId}`, url: `https://pbs.twimg.com/media/${tweetId}.jpg`, tweetId, publishedAt: new Date('2026-12-20T00:00:00Z'), mediaIndex: 0 }],
  })

  const classified = await classifier.classify('test_artist', [
    makeCandidate('101'),
    makeCandidate('102'),
    makeCandidate('103'),
    makeCandidate('104'),
    makeCandidate('105'),
  ], AbortSignal.timeout(10_000))

  assert.equal(batchCalls, 3)
  assert.equal(classified.length, 2)
  const byId = new Map(classified.map(c => [c.tweet.tweetId, c]))
  assert.equal(byId.get('101')?.kind, 'shinagaki')
  assert.equal(byId.get('102')?.kind, 'new_release')
})

test('TwitterToolkit creditStatus reads TweetAPI /tw-v2/account/usage and records media crawl logs', async () => {
  let currentSettings: GlobalSettings = {
    activityLogEnabled: true,
    twitterApiIoCredits: null,
    twitterApiIoMaxCredits: null,
    twitterApiIoCreditsUpdatedAt: null,
  }
  const settingsStore: GlobalSettingsStore = {
    async read() { return { ...currentSettings } },
    async setActivityLogEnabled(enabled) { currentSettings = { ...currentSettings, activityLogEnabled: enabled }; return { ...currentSettings } },
    async updateTwitterApiIoCredits(credits, maxCredits, updatedAt = new Date()) {
      currentSettings = {
        ...currentSettings,
        twitterApiIoCredits: credits,
        twitterApiIoMaxCredits: maxCredits ?? currentSettings.twitterApiIoMaxCredits,
        twitterApiIoCreditsUpdatedAt: updatedAt,
      }
      return { ...currentSettings }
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

  let availableUnits = 99780
  let usedUnits = 220
  const mockFetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    assert.equal(new Headers(init?.headers).get('x-api-key'), 'test-tweetapi-key')
    if (url.pathname === '/tw-v2/account/usage') {
      return Response.json({
        data: {
          availableUnits,
          plan: { active: true, requestLimit: 100000, usedUnits, remainingUnits: availableUnits, periodEnd: '2027-01-08T11:40:25.000Z' },
        },
      })
    }
    if (url.pathname === '/tw-v2/user/photos') {
      availableUnits -= 1
      usedUnits += 1
      return Response.json({
        data: [{
          id: '123456',
          createdAt: '2026-12-01T00:00:00Z',
          text: 'C109 お品書き',
          media: [{ id_str: '654321', type: 'photo', url: 'https://pbs.twimg.com/media/c109.jpg' }],
        }],
        pagination: { nextCursor: null },
      })
    }
    throw new Error(`Unexpected path: ${url.pathname}`)
  }

  const toolkit = new TwitterToolkit({
    tweetApiKey: 'test-tweetapi-key',
    mediaMinIntervalMs: 0,
    globalSettings: settingsStore,
    apiIoLogs: logStore,
    now: () => new Date('2026-12-08T12:00:00Z'),
  }, undefined, mockFetch)

  const initialStatus = await toolkit.creditStatus()
  assert.equal(initialStatus.provider, 'tweetapi')
  assert.equal(initialStatus.configured, true)
  assert.equal(initialStatus.credits, 99780)
  assert.equal(initialStatus.maxCredits, 100000)
  assert.equal(initialStatus.usedUnits, 220)
  assert.equal(initialStatus.periodEnd, '2027-01-08T11:40:25.000Z')

  await toolkit.crawlUserPhotosMedia({
    username: 'mignon',
    userId: '5175071',
    summary: '采集 @mignon 近10年品书',
  }, AbortSignal.timeout(5000))

  assert.equal(currentSettings.twitterApiIoCredits, 99779)
  assert.equal(recorded.length, 1)
  assert.equal(recorded[0]!.summary, '采集 @mignon 近10年品书 (tweetapi)')
  assert.equal(recorded[0]!.creditsUsed, 1)
  assert.equal(recorded[0]!.status, 'succeeded')
  assert.equal(recorded[0]!.resultCount, 1)
})

test('UserMediaCrawler stops immediately at sinceDate in incremental mode', async () => {
  const now = new Date('2026-12-09T00:00:00Z')
  const sinceDate = new Date('2026-12-01T00:00:00Z')
  let calls = 0
  const mockFetch: typeof fetch = async () => {
    calls++
    if (calls === 1) {
      return Response.json({
        data: [
          { id: '301', createdAt: '2026-12-05T00:00:00Z', text: 'new tweet', media: [{ id_str: '401', type: 'photo', url: 'https://pbs.twimg.com/media/new.jpg' }] },
          { id: '300', createdAt: '2026-11-28T00:00:00Z', text: 'old tweet', media: [{ id_str: '400', type: 'photo', url: 'https://pbs.twimg.com/media/old.jpg' }] },
        ],
        pagination: { nextCursor: 'should_not_be_fetched' },
      })
    }
    throw new Error('Should not fetch page 2 when sinceDate reached')
  }

  const crawler = new UserMediaCrawler({
    tweetApiKey: 'test-key',
    minIntervalMs: 0,
    fetchOptions: (signal, headers) => ({ signal, ...(headers ? { headers } : {}) }),
    request: mockFetch,
  })
  const res = await crawler.crawl({ username: 'artist', userId: '11', now, sinceDate }, AbortSignal.timeout(5000))
  assert.equal(res.pagesCalled, 1)
  assert.equal(res.stoppedReason, 'reached_incremental_cutoff')
  assert.deepEqual(res.tweets.map(t => t.id), ['301'])
})

test('ShinagakiService runs incremental refresh, skips AI for already cached tweets, and merges history', async () => {
  const prevCheck = new Date('2026-12-01T00:00:00Z')
  const now = new Date('2026-12-09T00:00:00Z') // > 1 hour since prevCheck
  const lists = new Map<string, ImageList>([
    ['shinagaki-new:11', {
      checkedAt: prevCheck,
      images: [{
        id: '800', url: 'https://pbs.twimg.com/media/old.jpg', tweetId: '700',
        publishedAt: '2026-11-30T12:00:00.000Z', mediaIndex: 0, eventId: 'c108', eventShortName: 'C108', kind: 'shinagaki',
      }],
    }],
  ])
  const listStore: ImageListStore = {
    async read(provider: ImageProvider, artistId: string) { return lists.get(`${provider}:${artistId}`) ?? null },
    async save(provider: ImageProvider, artistId: string, list: ImageList) { lists.set(`${provider}:${artistId}`, list) },
  }
  const files = [{ id: '800', name: '800.jpg' }]
  const storage = {
    async list() { return [...files] },
    async stage(_id: string, imageId: string) {
      return {
        async commit() { files.push({ id: imageId, name: `${imageId}.jpg` }) },
        async clean() {},
      }
    },
  } as unknown as PixivStorage

  let updatedAt: Date | null = prevCheck
  const store: TwitterStore = {
    async booth(id) { return { id, username: 'artist', numberId: '11', updatedAt: null, shinagakiUpdatedAt: updatedAt } },
    async isFavorite() { return true },
    async favorites() { return [] },
    async shinagakiFavorites() { return [{ id: '1', name: 'Circle', username: 'artist', imageUrl: null }] },
    async shinagakiIndicators() { return {} },
    async markShinagakiLatestChecked(_id, date) { updatedAt = date },
    async hasShinagakiHistoryCheck() { return false },
    async markShinagakiHistoryChecked() {},
    async clearShinagakiHistoryChecks() { return 0 },
    async resolve() {},
    async images() { return [] },
    async replace() {},
    async complete() {},
  }

  let receivedSinceDate: Date | undefined
  const source: TwitterSource = {
    async resolve() { return '11' },
    async latest() { return [] },
    async download() { throw new Error('unused') },
    async large() { return { body: Buffer.from('img'), extension: '.jpg' } },
    async shinagaki() { return [] },
    async shinagakiCandidates(_u, _id, _sig, _sum, _now, sinceDate) {
      receivedSinceDate = sinceDate
      return [
        // 700 is already in cache (within 24h overlap buffer) -> must NOT be sent to AI again
        {
          tweetId: '700', text: 'C108 お品書き', publishedAt: new Date('2026-11-30T12:00:00Z'),
          images: [{ id: '800', url: 'https://pbs.twimg.com/media/old.jpg', tweetId: '700', publishedAt: new Date('2026-11-30T12:00:00Z'), mediaIndex: 0 }],
        },
        // 701 is new -> should be sent to AI
        {
          tweetId: '701', text: 'C109 お品書き', publishedAt: new Date('2026-12-08T12:00:00Z'),
          images: [{ id: '801', url: 'https://pbs.twimg.com/media/new.jpg', tweetId: '701', publishedAt: new Date('2026-12-08T12:00:00Z'), mediaIndex: 0 }],
        },
      ]
    },
  }

  const aiTweetIds: string[] = []
  const c109: EventRecord = {
    id: 'c109', series_code: 'c', branch_code: null, edition_code: '109',
    name: 'C109', short_name: 'C109', start_date: '2026-12-30', end_date: '2026-12-31',
    venue_id: 'big-sight', catalog_prefix: 'c109', has_data: true, created_at: now,
  }
  const service = new ShinagakiService(store, source, storage, listStore, () => now, undefined, {
    async classify(_u, candidates) {
      aiTweetIds.push(...candidates.map(c => c.tweetId))
      return candidates.map(tweet => ({ tweet, event: c109, kind: 'shinagaki' as const, reason: 'new' }))
    },
  })

  const gallery = await service.gallery('owner', '1', true)
  assert.equal(receivedSinceDate?.toISOString(), '2026-11-30T00:00:00.000Z')
  assert.deepEqual(aiTweetIds, ['701'])
  assert.deepEqual(gallery?.images.map(i => i.id), ['801', '800'])
})

test('RettiwtSource resolve and latest use TweetAPI when tweetApiKey is configured', async () => {
  const calledPaths: string[] = []
  let rettiwtCalled = false
  const mockFetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    calledPaths.push(`${url.pathname}${url.search}`)
    const headers = new Headers(init?.headers)
    assert.equal(headers.get('X-API-Key'), 'tapi-key')

    if (url.pathname === '/tw-v2/user/by-username') {
      assert.equal(url.searchParams.get('username'), 'ogipote')
      return new Response(JSON.stringify({ data: { id: '252475597', followingCount: 120 } }), { status: 200 })
    }

    if (url.pathname === '/tw-v2/user/photos') {
      assert.equal(url.searchParams.get('userId'), '252475597')
      return new Response(JSON.stringify({
        data: [
          {
            id: '9001',
            createdAt: '2026-12-10T10:00:00Z',
            text: 'RT @other: repost',
            isRetweet: true,
            author: { id: '999' },
            media: [{ id_str: '5001', type: 'photo', media_url_https: 'https://pbs.twimg.com/media/rt.jpg' }],
          },
          ...Array.from({ length: 12 }, (_, idx) => ({
            id: String(9010 + idx),
            createdAt: new Date(Date.parse('2026-12-01T00:00:00Z') + idx * 60_000).toISOString(),
            text: `art ${idx}`,
            author: { id: '252475597' },
            media: [{ id_str: String(6000 + idx), type: 'photo', media_url_https: `https://pbs.twimg.com/media/art${idx}.jpg` }],
          })),
        ],
        pagination: { nextCursor: null },
      }), { status: 200 })
    }

    return new Response('not found', { status: 404 })
  }

  const source = new RettiwtSource(
    { tweetApiKey: 'tapi-key', mediaMinIntervalMs: 0 },
    {
      async details() { rettiwtCalled = true; throw new Error('should not call rettiwt details') },
      async media() { rettiwtCalled = true; throw new Error('should not call rettiwt media') },
    },
    mockFetch,
  )

  const resolvedId = await source.resolve('ogipote', new AbortController().signal)
  assert.equal(resolvedId, '252475597')

  const images = await source.latest('252475597', new AbortController().signal)
  assert.equal(rettiwtCalled, false)
  assert.equal(images.length, 10)
  assert.equal(images[0]?.id, '6011')
  assert.equal(images[9]?.id, '6002')
  assert.equal(images[0]?.url, 'https://pbs.twimg.com/media/art11?format=jpg&name=thumb')
  assert.deepEqual(calledPaths, [
    '/tw-v2/user/by-username?username=ogipote',
    '/tw-v2/user/photos?userId=252475597',
  ])
})
