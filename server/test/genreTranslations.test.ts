import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { GenreService } from '../src/genres/service.js'
import type { GenreStore } from '../src/genres/service.js'
import { translateGenres } from '../src/genres/translation.js'
import type { Translation } from '../src/genres/translation.js'
import { routeStatistics } from '../../client/src/map/planner/statistics.ts'
import { isLanguage, storedLanguage, translationLanguage } from '../../client/src/genres/language.ts'

function response(data: unknown, status = 'completed') {
  return new Response(JSON.stringify({ status, output: [
    { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] },
  ] }), { headers: { 'Content-Type': 'application/json' } })
}

test('language defaults to Japanese and migrates the removed enable checkbox without activating disabled translations', () => {
  assert.equal(storedLanguage(null), 'ja')
  assert.equal(storedLanguage({ language: 'zh' }), 'zh')
  assert.equal(storedLanguage({ enabled: false, language: 'en' }), 'ja')
  assert.equal(storedLanguage({ enabled: true, language: 'mixed' }), 'mixed')
  assert.throws(() => storedLanguage({ language: 'unsupported' }), /Invalid genre language settings/)
})

test('mixed genre language selects translations by the original script, not punctuation or Latin words', () => {
  for (const source of ['TYPE-MOON', 'コスプレ', 'ウマムスメ', 'ｱｲﾄﾞﾙ', 'ゲーム (Other) 123']) {
    assert.equal(translationLanguage(source, 'mixed'), 'en', source)
  }
  for (const source of ['ウマ娘', 'ゲーム(その他)', 'FC(小説)', '艦これ', '創作', '𠮷', 'ゔ', 'ひらがな']) {
    assert.equal(translationLanguage(source, 'mixed'), 'zh', source)
  }
  assert.equal(translationLanguage('コスプレ', 'zh'), 'zh')
  assert.equal(translationLanguage('創作', 'en'), 'en')
  assert.equal(translationLanguage('創作', 'ja'), 'ja')
  assert.equal(isLanguage('mixed'), true)
  assert.equal(isLanguage('unsupported'), false)
})

test('DeepSeek request uses only genre names and validates complete multilingual JSON', async () => {
  let payload: Record<string, unknown> | undefined
  const request: typeof fetch = async (_url, init) => {
    assert.equal(_url, 'https://api.deepseek.com/responses')
    payload = JSON.parse(String(init?.body))
    return response({ translations: [{ source: '創作', zh: '原创', en: 'Original' }] })
  }
  const result = await translateGenres(['創作'], 'test-key', request)
  assert.deepEqual(result.map(row => [row.language, row.translation]), [['zh', '原创'], ['en', 'Original']])
  assert.equal(payload?.model, 'deepseek-flash')
  assert.deepEqual(payload?.reasoning, { effort: 'high' })
  assert.deepEqual(payload?.tools, [{ type: 'deepseek_web_search' }])
  assert.equal(payload?.text, undefined)
  assert.deepEqual(JSON.parse(String(payload?.input)), ['創作'])
  for (const invalid of [
    { translations: [] },
    { translations: [{ source: 'other', zh: '原创', en: 'Original', ja: '創作' }] },
    { translations: [{ source: '創作', zh: '', en: 'Original', ja: '創作' }] },
    { translations: [{ source: '創作', zh: '原创', en: 'x'.repeat(256), ja: '創作' }] },
  ]) {
    await assert.rejects(translateGenres(['創作'], 'test-key', async () => response(invalid)))
  }
  await assert.rejects(translateGenres(['創作'], 'test-key', async () => response({}, 'incomplete')))
  await assert.rejects(translateGenres(['創作'], 'test-key', async () => new Response(JSON.stringify({
    status: 'completed', output: [{ type: 'web_search_call', status: 'completed' }],
  }))), /未返回最终译文/)
  await assert.rejects(translateGenres(['創作'], 'test-key', async () => new Response('', { status: 503 })), /503/)
})

test('DeepSeek search output accepts split and fenced final JSON without using reasoning as the answer', async () => {
  const json = JSON.stringify({ translations: [{ source: '創作', zh: '原创', en: 'Original', ja: '創作' }] })
  const result = await translateGenres(['創作'], 'test-key', async () => new Response(JSON.stringify({
    status: 'completed', output: [
      { type: 'reasoning', content: [{ type: 'reasoning_text', text: 'not the answer' }] },
      { type: 'web_search_call', status: 'completed' },
      { type: 'message', content: [
        { type: 'output_text', text: `\`\`\`json\n${json.slice(0, 20)}` },
        { type: 'output_text', text: `${json.slice(20)}\n\`\`\`` },
      ] },
    ],
  })))
  assert.equal(result.find(row => row.language === 'en')?.translation, 'Original')
})

test('DeepSeek request and error response bodies are logged without the API key', async t => {
  const lines: string[] = []
  t.mock.method(console, 'info', (...args: unknown[]) => { lines.push(args.join(' ')) })
  await assert.rejects(translateGenres(['test-key'], 'test-key', async () =>
    new Response('upstream error: test-key', { status: 400 })), /HTTP 400/)
  assert.equal(lines.length, 2)
  assert.match(lines[0]!, /DeepSeek 请求正文/)
  assert.match(lines[1]!, /HTTP 400.*upstream error: \[REDACTED\]/)
  assert.ok(lines.every(line => !line.includes('test-key')))
})

test('background scan shares work, batches missing names and retains completed batches on failure', async () => {
  const saved: Translation[] = []
  let calls = 0
  let release: (() => void) | undefined
  const waiting = new Promise<void>(resolve => { release = resolve })
  const names = Array.from({ length: 11 }, (_, i) => `genre ${i}`)
  const store: GenreStore = {
    list: async () => saved,
    missing: async () => names,
    save: async rows => { saved.push(...rows) },
    withLock: async task => task(),
  }
  const service = new GenreService(store, 'test-key', async batch => {
    calls++
    if (calls === 1) {
      await waiting
      return batch.map(source => ({ source, language: 'en', translation: source }))
    }
    throw new Error('test failure')
  })
  service.start()
  service.start()
  assert.equal((await service.list()).status, 'running')
  release!()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls, 2)
  assert.equal(saved.length, 10)
  const state = await service.list()
  assert.equal(state.status, 'failed')
  assert.match(state.message!, /test failure/)
  assert.ok(service.start())
  assert.equal(calls, 2)
})

test('genre API is public for reads and same-origin writes and reports missing configuration', async t => {
  const store: GenreStore = {
    list: async () => [],
    missing: async () => ['創作'],
    save: async () => { throw new Error('unexpected save') },
    withLock: async task => task(),
  }
  const service = new GenreService(store, undefined)
  const server = createApp({ checkDatabase: async () => {}, genres: service }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/genres`
  assert.equal((await fetch(base)).status, 200)
  assert.equal((await fetch(`${base}/translate`, { method: 'POST', headers: { Origin: 'https://evil.invalid' } })).status, 403)
  assert.equal((await fetch(`${base}/translate`, { method: 'POST' })).status, 202)
  await new Promise(resolve => setImmediate(resolve))
  const result = await (await fetch(base)).json()
  assert.equal(result.status, 'failed')
  assert.match(result.message, /DEEPSEEK_API_KEY/)
  assert.equal((await fetch(`${base}/translate`, { method: 'POST' })).status, 429)
})

test('statistics keep original genre identity and do not translate uncategorized placeholders', () => {
  const base = { hallGroup: '東123', island: 'A', number: '01', suffix: 'a', colour: '#FF0000', genreCode: null }
  const favorites = [
    { ...base, boothId: '1', genre: '創作' },
    { ...base, boothId: '2', genre: null },
    { ...base, boothId: '3', genre: '' },
  ]
  const result = routeStatistics([], favorites, [], { halls: false, genres: true, colours: false, allFavorites: true })
  assert.equal(result.groups.find(group => group.label === '創作')?.genreName, '創作')
  assert.equal(result.groups.find(group => group.label === '未分类')?.genreName, undefined)
  assert.equal(result.groups.find(group => group.label === '未分类（空文本）')?.genreName, undefined)
})
