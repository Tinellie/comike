import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { tokenHash } from '../src/auth/routes.js'
import { TextService } from '../src/boothTranslations/service.js'
import type { Source, TextStore } from '../src/boothTranslations/repository.js'
import { targetLanguage, translateText } from '../src/boothTranslations/translation.js'
import type { Field } from '../src/boothTranslations/translation.js'
import type { Language } from '../src/genres/translation.js'
import { nameHash } from '../src/genres/translation.js'
import { MemoryAuthStore } from './authFixture.js'
import { translatedText } from '../../client/src/booths/translations.ts'

class MemoryTextStore implements TextStore {
  favorites = new Map<string, Source[]>()
  cache = new Map<string, string>()
  async sources(userId: string, boothId: string, fields: Field[]) {
    return (this.favorites.get(`${userId}:${boothId}`) ?? []).filter(row => fields.includes(row.field))
  }
  async get(hash: string, field: Field, language: Language) {
    return this.cache.get(JSON.stringify([hash, field, language])) ?? null
  }
  async save(hash: string, field: Field, language: Language, translation: string) {
    this.cache.set(JSON.stringify([hash, field, language]), translation)
  }
  async withLock<T>(_key: string, task: () => Promise<T>) { return task() }
}

const settle = () => new Promise<void>(resolve => setImmediate(resolve))

test('text translations are limited to selected fields of the current user favorites, share cache and invalidate changed text', async () => {
  const store = new MemoryTextStore()
  store.favorites.set('a:1', [{ field: 'tags', source: 'タグ' }, { field: 'circle_appeal', source: '説明' }])
  store.favorites.set('b:2', [{ field: 'tags', source: 'タグ' }])
  const calls: string[] = []
  const service = new TextService(store, 'test-key', async source => { calls.push(source); return `translated:${source}` })
  assert.deepEqual(await service.read('a', '2', ['tags'], 'en', false), { fields: [], pending: false })
  assert.equal((await service.read('a', '1', ['tags'], 'en', false)).pending, true)
  await settle()
  assert.deepEqual(calls, ['タグ'])
  const result = await service.read('a', '1', ['tags'], 'en', false)
  assert.equal(result.fields[0]?.translation, 'translated:タグ')
  assert.equal(result.pending, false)
  assert.equal((await service.read('b', '2', ['tags'], 'en', false)).fields[0]?.translation, 'translated:タグ')
  assert.equal(calls.length, 1)
  store.favorites.delete('a:1')
  assert.deepEqual(await service.read('a', '1', ['tags'], 'en', false), { fields: [], pending: false })
  store.favorites.set('a:1', [{ field: 'tags', source: '新しいタグ' }])
  assert.equal((await service.read('a', '1', ['tags'], 'en', false)).pending, true)
  await settle()
  assert.deepEqual(calls, ['タグ', '新しいタグ'])
})

test('mixed language selects each full field separately and explicit languages are respected', async () => {
  const store = new MemoryTextStore()
  store.favorites.set('a:1', [{ field: 'tags', source: 'TYPE-MOON\nコスプレ' },
    { field: 'circle_appeal', source: 'TYPE-MOON作品の説明' }])
  const calls: { field: Field; language: Language }[] = []
  const service = new TextService(store, 'test-key', async (source, field, language) => {
    calls.push({ field, language }); return source
  })
  await service.read('a', '1', ['tags', 'circle_appeal'], 'mixed', false)
  await settle()
  assert.deepEqual(calls, [{ field: 'tags', language: 'en' }, { field: 'circle_appeal', language: 'zh' }])
  await service.read('a', '1', ['circle_appeal'], 'ja', false)
  await settle()
  assert.equal(calls.length, 2)
  assert.equal((await service.read('a', '1', ['circle_appeal'], 'ja', false)).pending, false)
  assert.equal(targetLanguage('コスプレ', 'mixed'), 'en')
  assert.equal(targetLanguage(`${'A'.repeat(512)}漢字`, 'mixed'), 'zh')
})

test('Japanese returns original favorite fields without reading cached translations or calling DeepSeek', async t => {
  const store = new MemoryTextStore()
  const sources: Source[] = [{ field: 'tags', source: 'TYPE-MOON, コスプレ，漢字作品' },
    { field: 'circle_appeal', source: 'English text\n説明' }]
  store.favorites.set('a:1', sources)
  t.mock.method(store, 'get', async () => { throw new Error('Japanese must not read translation caches') })
  const service = new TextService(store, undefined, async () => { throw new Error('Japanese must not translate') })
  assert.deepEqual(await service.read('a', '1', ['tags', 'circle_appeal'], 'ja', false), {
    fields: sources.map(row => ({ ...row, translation: row.source })), pending: false,
  })
  assert.deepEqual(await service.read('b', '1', ['tags'], 'ja', false), { fields: [], pending: false })
})

test('comma-separated tags translate and cache independently with per-tag mixed language and preserved separators', async () => {
  const store = new MemoryTextStore()
  const source = ' コスプレ, 漢字作品 ，TYPE-MOON,, コスプレ, '
  store.favorites.set('a:1', [{ field: 'tags', source },
    { field: 'circle_appeal', source: '説明,全文' }])
  const calls: { source: string; field: Field; language: Language }[] = []
  const service = new TextService(store, 'test-key', async (text, field, language) => {
    calls.push({ source: text, field, language }); return `${language}:${text}`
  })
  assert.equal((await service.read('a', '1', ['tags', 'circle_appeal'], 'mixed', false)).pending, true)
  await settle()
  assert.deepEqual(calls, [
    { source: 'コスプレ', field: 'tags', language: 'en' },
    { source: '漢字作品', field: 'tags', language: 'zh' },
    { source: 'TYPE-MOON', field: 'tags', language: 'en' },
    { source: '説明,全文', field: 'circle_appeal', language: 'zh' },
  ])
  const result = await service.read('a', '1', ['tags', 'circle_appeal'], 'mixed', false)
  assert.equal(result.pending, false)
  assert.equal(result.fields[0]?.translation, ' en:コスプレ, zh:漢字作品 ，en:TYPE-MOON,, en:コスプレ, ')
  assert.equal(result.fields[1]?.translation, 'zh:説明,全文')
  store.favorites.set('b:2', [{ field: 'tags', source: 'TYPE-MOON,コスプレ' }])
  assert.equal((await service.read('b', '2', ['tags'], 'mixed', false)).fields[0]?.translation,
    'en:TYPE-MOON,en:コスプレ')
  assert.equal(calls.length, 4)
})

test('duplicate text requests are merged, concurrency is bounded and canceled favorites are checked before translation', async () => {
  const store = new MemoryTextStore()
  for (let i = 1; i <= 3; i++) store.favorites.set(`a:${i}`, [{ field: 'tags', source: `source ${i}` }])
  const calls: string[] = []
  let release: (() => void) | undefined
  const wait = new Promise<void>(resolve => { release = resolve })
  const service = new TextService(store, 'test-key', async source => {
    calls.push(source); await wait; return source
  })
  await service.read('a', '1', ['tags'], 'en', false)
  await service.read('a', '1', ['tags'], 'en', false)
  await service.read('a', '2', ['tags'], 'en', false)
  await service.read('a', '3', ['tags'], 'en', false)
  await settle()
  assert.deepEqual(calls, ['source 1', 'source 2'])
  store.favorites.delete('a:3')
  release!()
  await settle()
  assert.deepEqual(calls, ['source 1', 'source 2'])
})

test('translation failure remains explicit and is not retried by polling', async t => {
  let time = 100_000
  t.mock.method(Date, 'now', () => time)
  const store = new MemoryTextStore()
  store.favorites.set('a:1', [{ field: 'tags', source: 'タグ' }])
  let calls = 0
  const service = new TextService(store, 'test-key', async () => { calls++; throw new Error('fixture failure') })
  await service.read('a', '1', ['tags'], 'en', false)
  await settle()
  assert.match((await service.read('a', '1', ['tags'], 'en', false)).fields[0]?.error ?? '', /fixture failure/)
  time += 61_000
  await service.read('a', '1', ['tags'], 'en', false)
  assert.equal(calls, 1)
  await service.read('a', '1', ['tags'], 'en', true)
  await settle()
  assert.equal(calls, 2)
  assert.equal(store.cache.size, 0)
})

test('text translation payload contains public text only and rejects empty or invalid output', async () => {
  let payload: Record<string, unknown> | undefined
  const source = 'タグ\nTYPE-MOON'
  const result = await translateText(source, 'tags', 'zh', 'test-key', async (_url, init) => {
    payload = JSON.parse(String(init?.body))
    return new Response(JSON.stringify({ status: 'completed', output: [
      { type: 'message', content: [{ type: 'output_text', text: '{"translation":"标签\\nTYPE-MOON"}' }] },
    ] }))
  })
  assert.equal(result, '标签\nTYPE-MOON')
  assert.deepEqual(JSON.parse(String(payload?.input)), { text: source, field: 'tags', language: 'zh' })
  await assert.rejects(translateText(source, 'tags', 'zh', 'test-key', async () =>
    new Response(JSON.stringify({ status: 'completed', output: [
      { type: 'message', content: [{ type: 'output_text', text: '{"translation":""}' }] },
    ] }))), /文本译文无效/)
})

test('text API requires authentication, validates field requests, and does not serve non-favorite text', async t => {
  const store = new MemoryTextStore()
  store.favorites.set('a:1', [{ field: 'tags', source: 'タグ' }])
  await store.save(nameHash('タグ'), 'tags', 'en', 'Tags')
  const auth = new MemoryAuthStore()
  const token = 'a'.repeat(64)
  auth.users.set('a', { id: 'a', username: 'a', passwordHash: '', isAdmin: false })
  auth.sessions.set(tokenHash(token), { userId: 'a', expiresAt: new Date(Date.now() + 60_000) })
  const server = createApp({ checkDatabase: async () => {}, authStore: auth,
    boothTranslations: new TextService(store, undefined) }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/booth-translations`
  const post = (id: string, body: unknown, cookie = true, extra = {}) => fetch(`${base}/${id}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: `comike_session=${token}` } : {}), ...extra },
    body: JSON.stringify(body),
  })
  const body = { fields: ['tags'], language: 'en' }
  assert.equal((await post('1', body, false)).status, 401)
  assert.equal((await post('1', body, true, { Origin: 'https://evil.invalid' })).status, 403)
  for (const invalid of [{ ...body, userId: 'b' }, { ...body, text: 'injected' }, { ...body, fields: ['memo'] },
    { ...body, fields: ['tags', 'tags'] }, { ...body, fields: [] }, { ...body, language: 'x' }, { ...body, retry: 'yes' }]) {
    assert.equal((await post('1', invalid)).status, 400)
  }
  const ok = await post('1', body)
  assert.equal(ok.headers.get('cache-control'), 'private, no-store')
  assert.match(ok.headers.get('vary') ?? '', /Cookie/)
  assert.equal((await ok.json()).fields[0].translation, 'Tags')
  assert.deepEqual(await (await post('2', body)).json(), { fields: [], pending: false })
})

test('display matches full source or the list prefix and never uses a stale translation', () => {
  const source = `${'𠮷'.repeat(512)}後半`
  const rows = [{ field: 'tags' as const, source, translation: '完整翻译' }]
  const prefix = Array.from(source).slice(0, 512).join('')
  assert.equal(translatedText(rows, 'tags', prefix, true), '完整翻译')
  assert.equal(translatedText(rows, 'tags', source), '完整翻译')
  assert.equal(translatedText(rows, 'tags', 'new source'), 'new source')
  assert.equal(translatedText(rows, 'circle_appeal', source), source)
  assert.equal(translatedText(rows, 'tags', null), null)
})
