import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { EventRecord, NewEventRecord } from '../src/db/schema.js'
import { eventEndCutoffJstMs, isPublishedBeforeEventEnd } from '../src/events/repository.js'
import type { EventStore } from '../src/events/repository.js'
import { DeepSeekShinagakiClassifier } from '../src/social/twitter/shinagakiClassifier.js'
import type { ShinagakiCandidateTweet } from '../src/social/twitter/shinagakiClassifier.js'

function memoryEventStore(initial: EventRecord[]): EventStore & { saved: EventRecord[] } {
  const map = new Map(initial.map(ev => [ev.id, ev]))
  const saved: EventRecord[] = []
  return {
    saved,
    async list() { return [...map.values()].sort((a, b) => b.start_date.localeCompare(a.start_date)) },
    async getById(id) { return map.get(id) ?? null },
    async upsert(record: NewEventRecord) {
      const full: EventRecord = {
        id: record.id,
        series_code: record.series_code,
        branch_code: record.branch_code ?? null,
        edition_code: record.edition_code,
        name: record.name,
        short_name: record.short_name,
        start_date: record.start_date,
        end_date: record.end_date,
        venue_id: record.venue_id ?? null,
        catalog_prefix: record.catalog_prefix ?? null,
        created_at: new Date(),
        updated_at: new Date(),
      }
      map.set(full.id, full)
      saved.push(full)
      return full
    },
  }
}

function deepseekResponse(json: unknown) {
  return new Response(JSON.stringify({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(json) }] }],
  }), { status: 200, headers: { 'content-type': 'application/json' } })
}

test('JST end-of-day cutoff accepts up to 23:59:59.999+09:00 and rejects 00:00:00+09:00 next day', () => {
  assert.equal(eventEndCutoffJstMs('2026-08-16'), Date.parse('2026-08-16T14:59:59.999Z'))
  assert.equal(isPublishedBeforeEventEnd('2026-08-16T12:00:00Z', '2026-08-16'), true) // 21:00 JST
  assert.equal(isPublishedBeforeEventEnd('2026-08-16T14:59:59.999Z', '2026-08-16'), true) // 23:59:59.999 JST
  assert.equal(isPublishedBeforeEventEnd('2026-08-16T15:00:00.000Z', '2026-08-16'), false) // 00:00:00 next day JST
})

test('two-stage classifier filters false positives, enforces JST cutoff, and researches unknown events with web search', async t => {
  t.mock.method(console, 'info', () => {})
  const store = memoryEventStore([
    {
      id: 'c108', series_code: 'c', branch_code: null, edition_code: '108',
      name: 'コミックマーケット108', short_name: 'C108', start_date: '2026-08-15', end_date: '2026-08-16',
      venue_id: 'big-sight', catalog_prefix: null, created_at: new Date(), updated_at: new Date(),
    },
    {
      id: 'c109', series_code: 'c', branch_code: null, edition_code: '109',
      name: 'コミックマーケット109', short_name: 'C109', start_date: '2026-12-29', end_date: '2026-12-31',
      venue_id: 'big-sight', catalog_prefix: '240', created_at: new Date(), updated_at: new Date(),
    },
  ])

  const calls: { body: Record<string, unknown> }[] = []
  const fakeFetch: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>
    calls.push({ body })
    if (calls.length === 1) {
      // Stage 1: classification without web search
      assert.equal('tools' in body, false)
      return deepseekResponse({
        results: [
          { tweetId: '1001', isShinagaki: false, eventId: null, unknownEventName: null, reason: '只是说要开始做品书，不是品书本体' },
          { tweetId: '1002', isShinagaki: true, eventId: 'c108', unknownEventName: null, reason: 'AI 误判为已结束的 C108' },
          { tweetId: '1003', isShinagaki: true, eventId: 'c109', unknownEventName: null, reason: '推文含 #C109' },
          { tweetId: '1004', isShinagaki: true, eventId: null, unknownEventName: '第十三回博麗神社秋季例大祭', reason: '推文含 #秋季例大祭13' },
        ],
      })
    }
    // Stage 2: web search for unknown event
    assert.deepEqual(body.tools, [{ type: 'deepseek_web_search' }])
    return deepseekResponse({
      found: true,
      event: {
        seriesCode: 'rts',
        branchCode: 'au',
        editionCode: '13',
        name: '第十三回博麗神社秋季例大祭',
        shortName: '秋季例大祭13',
        startDate: '2026-10-18',
        endDate: '2026-10-18',
        venueId: 'big-sight',
      },
    })
  }

  const makeTweet = (tweetId: string, publishedAt: string, text: string): ShinagakiCandidateTweet => ({
    tweetId,
    text,
    publishedAt: new Date(publishedAt),
    images: [{ id: `${tweetId}1`, url: `https://pbs.twimg.com/media/${tweetId}.jpg?name=thumb`, tweetId, publishedAt: new Date(publishedAt), mediaIndex: 0 }],
  })

  const classifier = new DeepSeekShinagakiClassifier(store, 'test-deepseek-key', fakeFetch)
  const results = await classifier.classify('artist1', [
    makeTweet('1001', '2026-12-01T10:00:00+09:00', 'そろそろお品書き作らないと…'),
    makeTweet('1002', '2026-08-17T00:05:00+09:00', 'お品書き振り返り'), // 5 min AFTER C108 ended -> must be rejected by hard JST check!
    makeTweet('1003', '2026-12-20T18:00:00+09:00', '#C109 お品書きです！'),
    makeTweet('1004', '2026-10-15T19:00:00+09:00', '#秋季例大祭13 お品書き公開しました！'),
  ], new AbortController().signal)

  assert.equal(calls.length, 2)
  assert.equal(store.saved.length, 1)
  assert.equal(store.saved[0]!.id, 'rts-au-13')
  assert.equal(store.saved[0]!.short_name, '秋季例大祭13')

  // Sorted newest first: 1003 (C109) then 1004 (秋季例大祭13); 1001 (false positive) & 1002 (hard JST rejected) excluded!
  assert.deepEqual(results.map(item => ({ tweetId: item.tweet.tweetId, eventId: item.event.id, badge: item.event.short_name })), [
    { tweetId: '1003', eventId: 'c109', badge: 'C109' },
    { tweetId: '1004', eventId: 'rts-au-13', badge: '秋季例大祭13' },
  ])
})
