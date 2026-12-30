import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { count, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/mysql2'
import { createApp } from '../src/app.js'
import { BoothFilterError, eventDays, hallGroup, parseBoothQuery, parseHallGroups } from '../src/booths/catalog.js'
import { pickDayByDate } from '../../client/src/locations/eventDay.ts'
import { nameReading } from '../src/booths/reading.js'
import { reconcileMapVacancies } from '../src/booths/reconcile.js'
import { MysqlBoothRepository } from '../src/booths/repository.js'
import type { BoothStore } from '../src/booths/repository.js'
import { db, pool } from '../src/db/index.js'
import { booths, circles, events, mapVacancies, userFavorites, users, pixivTwitterAbsences } from '../src/db/schema.js'
import { MysqlColourStore } from '../src/colours/repository.js'
import type { Booth } from '../src/db/schema.js'
import { MemoryAuthStore } from './authFixture.js'
import { tokenHash } from '../src/auth/routes.js'

const groups = parseHallGroups({ halls: [
  { name: '東123', islands: [{ code: 'ア' }] },
  { name: '東7', islands: [{ code: 'A' }] },
  { name: '西12', islands: [{ code: 'あ' }] },
  { name: '南12', islands: [{ code: 'a' }] },
] })
const emptyMapRegions = { vacancyRegions: [], genres: [], genreRegions: [], vacancyReady: false, genreReady: false }

test('hall groups preserve Latin case and kana distinctions', () => {
  assert.equal(hallGroup(groups, '東', 'Ａ'), '東7')
  assert.equal(hallGroup(groups, '南', 'a'), '南12')
  assert.equal(hallGroup(groups, '東', 'a'), '東（未匹配）')
  assert.equal(hallGroup(groups, '西', 'ア'), '西（未匹配）')
  assert.throws(() => parseHallGroups({ halls: [{ name: '東123', islands: [{ code: 'A' }, { code: 'Ａ' }] }] }), /重复/)
  assert.throws(() => parseHallGroups({ halls: [] }), /Hall/)
})

const actualMap = new URL('../../tools/booth-recognition/output/official-map/final.json', import.meta.url)
test('hall groups use the actual locally generated map',
  { skip: !existsSync(actualMap) && 'Local OCR output is not included in Git or CI' }, async () => {
  const actual = parseHallGroups(JSON.parse(await readFile(
    actualMap, 'utf8',
  )))
  assert.equal(hallGroup(actual, '東', 'ア'), '東123')
  assert.equal(hallGroup(actual, '東', 'Ａ'), '東7')
  assert.equal(hallGroup(actual, '西', 'あ'), '西12')
  assert.equal(hallGroup(actual, '南', 'a'), '南12')
  assert.equal(hallGroup(actual, '東', 'a'), '東（未匹配）')
  assert.equal(hallGroup(actual, '南', 'A'), '南（未匹配）')
  assert.equal(hallGroup(actual, '西', 'ア'), '西（未匹配）')
})

test('event days infer consecutive dates across the Sunday boundary and report ambiguity', () => {
  assert.deepEqual(eventDays(['水', '火', '火']).days.map(day => [day.weekday, day.label]),
    [['火', '一日目'], ['水', '二日目']])
  assert.deepEqual(eventDays(['月', '日', '土']).days.map(day => day.weekday), ['土', '日', '月'])
  assert.deepEqual(eventDays([]), { days: [], warning: null })
  assert.match(eventDays(['月', '水', '金', '日']).warning ?? '', /无法唯一推断/)
  assert.throws(() => eventDays(['x']), /曜日/)
})

test('pickDayByDate selects matching or nearest event day in JST', () => {
  const days = [
    { weekday: '火', order: 1, label: '一日目' },
    { weekday: '水', order: 2, label: '二日目' },
    { weekday: '木', order: 3, label: '三日目' },
  ]
  assert.equal(pickDayByDate([], '2026-12-29', new Date('2026-12-29T12:00:00+09:00')), null)
  assert.equal(pickDayByDate(days, null, new Date('2026-12-30T12:00:00+09:00'))?.weekday, '火')
  assert.equal(pickDayByDate(days, 'invalid', new Date('2026-12-30T12:00:00+09:00'))?.weekday, '火')
  assert.equal(pickDayByDate(days, '2026-12-29', new Date('2026-12-28T10:00:00+09:00'))?.weekday, '火')
  assert.equal(pickDayByDate(days, '2026-12-29', new Date('2026-12-29T12:00:00+09:00'))?.weekday, '火')
  assert.equal(pickDayByDate(days, '2026-12-29', new Date('2026-12-29T18:59:59+09:00'))?.weekday, '火')
  assert.equal(pickDayByDate(days, '2026-12-29', new Date('2026-12-29T19:00:00+09:00'))?.weekday, '水')
  assert.equal(pickDayByDate(days, '2026-12-29', new Date('2026-12-29T23:30:00+08:00'))?.weekday, '水')
  assert.equal(pickDayByDate(days, '2026-12-29', new Date('2026-12-30T18:59:59+09:00'))?.weekday, '水')
  assert.equal(pickDayByDate(days, '2026-12-29', new Date('2026-12-30T19:00:00+09:00'))?.weekday, '木')
  assert.equal(pickDayByDate(days, '2026-12-29', new Date('2026-12-31T15:00:00+09:00'))?.weekday, '木')
  assert.equal(pickDayByDate(days, '2026-12-29', new Date('2026-12-31T20:00:00+09:00'))?.weekday, '木')
  assert.equal(pickDayByDate(days, '2026-12-29', new Date('2027-01-02T10:00:00+09:00'))?.weekday, '木')
})

test('list queries are bounded, strict and distinguish all from no selected filters', () => {
  const parse = (query: string) => parseBoothQuery(new URLSearchParams(query))
  assert.deepEqual(parse('eventId=240'), {
    eventId: '240', search: '', offset: 0, limit: 40, sort: 'location', direction: 'asc', days: null, halls: null, genres: null, colours: null,
    favoritesOnly: false,
  })
  assert.equal(parse('eventId=240&favoritesOnly=true').favoritesOnly, true)
  assert.equal(parse('eventId=240&favoritesOnly=false').favoritesOnly, false)
  for (const invalid of ['1', '', 'yes', 'true&favoritesOnly=false']) {
    assert.throws(() => parse(`eventId=240&favoritesOnly=${invalid}`))
  }
  assert.deepEqual(parse('eventId=240&days=&halls=').days, [])
  assert.deepEqual(parse('eventId=240&days=土,日,土').days, ['土', '日'])
  assert.equal(parse('eventId=240&sort=genre').sort, 'genre')
  assert.equal(parse('eventId=240&sort=colour').sort, 'colour')
  assert.equal(parse('eventId=240&search=%20ABC%20').search, 'ABC')
  assert.equal(parse('eventId=240&search=%20%20').search, '')
  assert.equal(parse(`eventId=240&search=${'a'.repeat(255)}`).search.length, 255)
  assert.throws(() => parse(`eventId=240&search=${'a'.repeat(256)}`))
  assert.throws(() => parse('eventId=240&search=a&search=b'))
  const genreQuery = (values: unknown) => `eventId=240&genres=${encodeURIComponent(JSON.stringify(values))}`
  assert.deepEqual(parse(genreQuery(['Alpha,Two', null, '', 'Alpha,Two'])).genres, ['Alpha,Two', null, ''])
  assert.deepEqual(parse(genreQuery([])).genres, [])
  for (const invalid of [null, 'test', [1], ['a'.repeat(256)], Array(513).fill('test')]) {
    assert.throws(() => parse(genreQuery(invalid)))
  }
  assert.throws(() => parse('eventId=240&genres=invalid'))
  const colourQuery = (values: unknown) => `eventId=240&colours=${encodeURIComponent(JSON.stringify(values))}`
  assert.deepEqual(parse(colourQuery(['#ff0000', null, '#FF0000', '#00B54A'])).colours, ['#FF0000', null, '#00B54A'])
  assert.deepEqual(parse(colourQuery([])).colours, [])
  for (const invalid of [null, 'red', [1], ['red'], ['#123'], ['#12345678'], Array(513).fill('#FF0000')]) {
    assert.throws(() => parse(colourQuery(invalid)))
  }
  assert.throws(() => parse('eventId=240&colours=invalid'))
  assert.throws(() => parse(`${colourQuery([])}&colours=[]`))
  for (const invalid of ['', 'eventId=x', 'eventId=240&limit=101', 'eventId=240&offset=-1',
    'eventId=240&limit=1.5', 'eventId=240&offset=1000001', 'eventId=240&sort=id',
    'eventId=240&direction=no', 'eventId=240&limit=1&limit=2', 'eventId=240&foo=1',
    'eventId=240&days=星期六', 'eventId=240&halls=东123']) {
    assert.throws(() => parse(invalid), undefined, invalid)
  }
})

test('automatic name readings normalize kanji, katakana and full-width English', async () => {
  assert.equal(await nameReading('東京ＡＢＣカタカナ'), 'とうきょうabcかたかな')
  assert.equal(await nameReading('ひらがな'), 'ひらがな')
})

test('booth HTTP routes validate requests and expose only fixed image paths', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'comike-booths-test-'))
  await mkdir(join(directory, 'booths', 'c109'), { recursive: true })
  const image = Buffer.from('test-image')
  await writeFile(join(directory, 'booths', 'c109', '24001_1.png'), image)
  const scopes: (string | undefined)[] = []
  const optionScopes: (string | undefined)[] = []
  const mapScopes: string[] = []
  const statisticsScopes: string[] = []
  const favoritesScopes: string[] = []
  let statisticsUnavailable = false
  const edits: { id: string; userId: string; patch: { colour?: string | null; memo?: string } }[] = []
  const linkEdits: { id: string; field: string; value: string | null }[] = []
  const auth = new MemoryAuthStore()
  for (const [id, token] of [['first', 'a'], ['second', 'b']] as const) {
    auth.users.set(id, { id, username: id, isAdmin: false, passwordHash: '' })
    await auth.createSession(tokenHash(token.repeat(64)), id, new Date(Date.now() + 60_000))
  }
  await auth.createSession(tokenHash('c'.repeat(64)), 'first', new Date(Date.now() - 1000))
  const store: BoothStore = {
    async statistics(userId) {
      statisticsScopes.push(userId)
      if (statisticsUnavailable) throw new Error('test statistics unavailable')
      return { total: { booths: 12, pixiv: 8, twitter: 6, both: 5 }, favorites: { booths: 4, pixiv: 3, twitter: 2, both: 1 } }
    },
    async editFavorite(id, userId, patch) { edits.push({ id, userId, patch }); return { colour: patch.colour ?? null, memo: patch.memo ?? '' } },
    async editLink(id, field, value) { linkEdits.push({ id, field, value }); return { [field]: value } },
    async options(eventId, userId) {
      optionScopes.push(userId)
      if (eventId === '999') throw new Error('test database unavailable')
      return eventId ? null : { event: null, events: [], days: [], halls: [], genres: [], colours: [], warnings: [] }
    },
    async list(query, userId) {
      scopes.push(userId)
      if (query.favoritesOnly) { assert.ok(userId); favoritesScopes.push(userId) }
      if (query.search) assert.equal(query.search, '社团%_')
      if (query.days?.includes('月')) throw new BoothFilterError('筛选项不属于当前活动')
      return query.eventId === '240' ? { items: [], total: 0, nextOffset: null } : null
    },
    async detail(_id, userId) { scopes.push(userId); return null },
    async days(eventId) {
      return eventId ? null : { event: null, days: [], warnings: [] }
    },
    async atLocation(query) {
      return query.eventId === '240' ? { circles: [], vacancy: null } : null
    },
    async mapData(eventId, weekday) {
      if (eventId === '999') throw new Error('test map preload unavailable')
      assert.equal(weekday, '土')
      return { merged: { 'メ': ['10', '11'] }, vacancies: { 'メ': ['12a', '12b'] }, ...emptyMapRegions }
    },
    async mapImages(eventId, weekday) {
      assert.equal(weekday, '土')
      if (eventId === '999') throw new Error('test map images unavailable')
      return [{ hallGroup: '東123', island: 'ア', number: '01', suffix: 'ab',
        imageUrls: ['/api/booths/images/c109/24001_1.png', '/api/booths/images/c109/24001_2.png'] }]
    },
    async mapFavorites(eventId, weekday, userId) {
      mapScopes.push(userId)
      assert.equal(weekday, '土')
      if (eventId === '999') throw new Error('test favorite lookup unavailable')
      return [{ boothId: '24001', hallGroup: '東123', island: 'ア', number: '01', suffix: 'a',
        colour: userId === 'first' ? '#FF0000' : '#0000FF', genre: 'test', genreCode: '01' }]
    },
    async genreLocations(eventId, weekday, key) {
      assert.equal(weekday, '土')
      if (eventId === '999') throw new Error('test genre locations unavailable')
      return eventId === '240' && key === 'genre-key'
        ? [{ hallGroup: '東123', island: 'ア', number: '01', suffix: 'a' }] : null
    },
  }
  const server = createApp({ checkDatabase: async () => {}, boothStore: store, mediaRoot: directory, authStore: auth }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await rm(directory, { recursive: true })
  })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/booths`
  const page = await fetch(`${base}?eventId=240`)
  assert.deepEqual(await page.json(), { items: [], total: 0, nextOffset: null })
  assert.equal(page.headers.get('cache-control'), 'private, no-store')
  assert.match(page.headers.get('vary') ?? '', /Cookie/)
  assert.equal((await fetch(`${base}?eventId=240&search=${encodeURIComponent('社团%_')}`)).status, 200)
  const options = await fetch(`${base}/options`)
  assert.equal(options.status, 200)
  assert.deepEqual(await options.json(), { event: null, events: [], days: [], halls: [], genres: [], colours: [], warnings: [] })
  assert.equal(options.headers.get('cache-control'), 'private, no-store')
  assert.match(options.headers.get('vary') ?? '', /Cookie/)
  await t.test('statistics require an admin session and use only its own favorites across all events', async () => {
    assert.equal((await fetch(`${base}/statistics`)).status, 401)
    const headers = { Cookie: `comike_session=${'a'.repeat(64)}` }
    assert.equal((await fetch(`${base}/statistics`, { headers })).status, 403)
    assert.deepEqual(statisticsScopes, [])
    auth.users.get('first')!.isAdmin = true
    try {
      const response = await fetch(`${base}/statistics`, { headers })
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('cache-control'), 'private, no-store')
      assert.match(response.headers.get('vary') ?? '', /Cookie/)
      assert.deepEqual(await response.json(), {
        total: { booths: 12, pixiv: 8, twitter: 6, both: 5 }, favorites: { booths: 4, pixiv: 3, twitter: 2, both: 1 },
      })
      assert.deepEqual(statisticsScopes, ['first'])
      for (const query of ['userId=second', 'eventId=240', 'search=test', 'colours=[]']) {
        assert.equal((await fetch(`${base}/statistics?${query}`, { headers })).status, 400)
      }
      assert.deepEqual(statisticsScopes, ['first'])
      statisticsUnavailable = true
      const failed = await fetch(`${base}/statistics`, { headers })
      assert.equal(failed.status, 503)
      assert.match((await failed.json()).message, /统计数据读取失败/)
    } finally {
      statisticsUnavailable = false
      auth.users.get('first')!.isAdmin = false
    }
  })
  await t.test('map images are public, strictly scoped and expose only locations and image URLs', async () => {
    const query = new URLSearchParams({ eventId: '240', weekday: '土' })
    const result = await fetch(`${base}/map-images?${query}`)
    assert.equal(result.status, 200)
    assert.equal(result.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await result.json(), { booths: [{ hallGroup: '東123', island: 'ア', number: '01', suffix: 'ab',
      imageUrls: ['/api/booths/images/c109/24001_1.png', '/api/booths/images/c109/24001_2.png'] }] })
    for (const extra of ['&userId=first', '&eventId=other', '&weekday=日']) {
      assert.equal((await fetch(`${base}/map-images?${query}${extra}`)).status, 400)
    }
    assert.equal((await fetch(`${base}/map-images?eventId=240&weekday=x`)).status, 400)
    assert.equal((await fetch(`${base}/map-images?eventId=999&weekday=土`)).status, 503)
  })
  await t.test('genre locations are public, strictly scoped and expose only booth coordinates', async () => {
    const query = new URLSearchParams({ eventId: '240', weekday: '土', key: 'genre-key' })
    const result = await fetch(`${base}/genre-locations?${query}`)
    assert.equal(result.status, 200)
    assert.equal(result.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await result.json(), { booths: [{ hallGroup: '東123', island: 'ア', number: '01', suffix: 'a' }] })
    for (const extra of ['&userId=first', '&key=other', '&weekday=日']) {
      assert.equal((await fetch(`${base}/genre-locations?${query}${extra}`)).status, 400)
    }
    assert.equal((await fetch(`${base}/genre-locations?eventId=240&weekday=x&key=genre-key`)).status, 400)
    assert.equal((await fetch(`${base}/genre-locations?eventId=240&weekday=土&key=missing`)).status, 404)
    assert.equal((await fetch(`${base}/genre-locations?eventId=999&weekday=土&key=genre-key`)).status, 503)
  })
  for (const [path, status] of [
    ['', 400], ['?eventId=240&limit=101', 400], ['?eventId=240&days=月', 400],
    ['?eventId=241', 404], ['/options?eventId=241', 404], ['/options?eventId=999', 503],
    ['/options?eventId=240&eventId=241', 400], ['/options?foo=1', 400],
    ['/invalid', 400], ['/24001', 404], ['/images/c109/24001_0.png', 400],
    ['/images/c109/%2e%2e%2fsecret.png', 400], ['/images/c109/24001_2.png', 404],
    ['/images/c0/24001_1.png', 400],
    ['/location?eventId=240', 400],
    ['/location?eventId=240&weekday=土&hallGroup=東123&island=ア&number=01&suffix=ab', 400],
    ['/map-data', 400], ['/map-data?eventId=240&weekday=x', 400],
    ['/map-data?eventId=240&weekday=土&weekday=日', 400],
    ['/map-data?eventId=240&weekday=土&extra=1', 400],
    ['/map-data?eventId=999&weekday=土', 503],
  ] as const) {
    const response = await fetch(base + path)
    assert.equal(response.status, status, path)
    assert.match(response.headers.get('content-type') ?? '', /json/, path)
  }
  const response = await fetch(`${base}/images/c109/24001_1.png`)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), image)
  const location = await fetch(`${base}/location?eventId=240&weekday=土&hallGroup=東123&island=ア&number=01&suffix=a`)
  assert.equal(location.status, 200)
  assert.deepEqual(await location.json(), { circles: [], vacancy: null })
  const days = await fetch(`${base}/days`)
  assert.equal(days.status, 200)
  assert.deepEqual(await days.json(), { event: null, days: [], warnings: [] })
  assert.equal((await fetch(`${base}/days?eventId=123`)).status, 404)
  assert.equal((await fetch(`${base}/days?extra=1`)).status, 400)
  const mapData = await fetch(`${base}/map-data?eventId=240&weekday=土`)
  assert.equal(mapData.status, 200)
  assert.equal(mapData.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await mapData.json(), { merged: { 'メ': ['10', '11'] }, vacancies: { 'メ': ['12a', '12b'] }, ...emptyMapRegions })
  await t.test('personal map colors require a valid session, strict event/day queries and never accept a user id', async () => {
    const url = `${base}/map-favorites?eventId=240&weekday=${encodeURIComponent('土')}`
    assert.equal((await fetch(url)).status, 401)
    for (const [token, expected] of [['a', 'first'], ['b', 'second']] as const) {
      const response = await fetch(url, { headers: { Cookie: `comike_session=${token.repeat(64)}` } })
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('cache-control'), 'private, no-store')
      assert.match(response.headers.get('vary') ?? '', /Cookie/)
      assert.deepEqual(await response.json(), { favorites: [
        { boothId: '24001', hallGroup: '東123', island: 'ア', number: '01', suffix: 'a',
          colour: expected === 'first' ? '#FF0000' : '#0000FF', genre: 'test', genreCode: '01' },
      ] })
      assert.equal(mapScopes.at(-1), expected)
    }
    for (const token of ['c', 'd']) {
      assert.equal((await fetch(url, { headers: { Cookie: `comike_session=${token.repeat(64)}` } })).status, 401)
    }
    for (const query of ['eventId=240', 'eventId=x&weekday=土', 'eventId=240&weekday=x',
      'eventId=240&weekday=土&weekday=日', 'eventId=240&eventId=240&weekday=土',
      'eventId=240&weekday=土&userId=second', 'eventId=240&weekday=土&internal_id=2']) {
      assert.equal((await fetch(`${base}/map-favorites?${query}`, { headers: { Cookie: `comike_session=${'a'.repeat(64)}` } })).status, 400)
    }
    assert.equal((await fetch(`${base}/map-favorites?eventId=999&weekday=土`, { headers: { Cookie: `comike_session=${'a'.repeat(64)}` } })).status, 503)
  })
  await t.test('booth edits require session and same origin; only admins can edit public links', async () => {
    const edit = (kind: string, body: unknown, token = 'a', headers: Record<string, string> = {}) =>
      fetch(`${base}/24001/${kind}`, { method: 'PATCH', headers: {
        'Content-Type': 'application/json', Cookie: `comike_session=${token.repeat(64)}`, ...headers,
      }, body: JSON.stringify(body) })
    assert.equal((await edit('favorite', { memo: 'own memo' }, 'd')).status, 401)
    assert.equal((await edit('favorite', { memo: 'own memo' }, 'c')).status, 401)
    assert.equal((await edit('favorite', { memo: 'own memo' }, 'a', { Origin: 'https://other.invalid' })).status, 403)
    assert.equal((await edit('favorite', { memo: 'own memo' })).status, 200)
    assert.deepEqual(edits.at(-1), { id: '24001', userId: 'first', patch: { memo: 'own memo' } })
    assert.equal((await edit('favorite', { colour: null }, 'b')).status, 200)
    assert.deepEqual(edits.at(-1), { id: '24001', userId: 'second', patch: { colour: null } })
    for (const body of [{}, { memo: 1 }, { memo: '字'.repeat(21846) }, { colour: '#bad' }, { memo: '', userId: 'second' }]) {
      assert.equal((await edit('favorite', body)).status, 400)
    }
    assert.equal((await edit('link', { field: 'twitter_id', value: 'sample_user' })).status, 403)
    assert.equal(linkEdits.length, 0)
    auth.users.get('first')!.isAdmin = true
    try {
      assert.equal((await edit('link', { field: 'twitter_id', value: 'sample_user' })).status, 200)
      assert.deepEqual(linkEdits.at(-1), { id: '24001', field: 'twitter_id', value: 'sample_user' })
      assert.equal((await edit('link', { field: 'pixiv_id', value: null })).status, 200)
      for (const body of [{ field: 'twitter_id', value: 'https://x.com/invalid' }, { field: 'pixiv_id', value: 'abc' },
        { field: 'id', value: '123' }, { field: 'circle_id', value: '123', userId: 'second' }]) {
        assert.equal((await edit('link', body)).status, 400)
      }
    } finally { auth.users.get('first')!.isAdmin = false }
  })

  await t.test('favorites-only requires login and selects only the session account', async () => {
    const calls = scopes.length
    for (const token of [undefined, 'c', 'd']) {
      assert.equal((await fetch(`${base}?eventId=240&favoritesOnly=true`, {
        headers: token ? { Cookie: `comike_session=${token.repeat(64)}` } : {},
      })).status, 401)
    }
    assert.equal(scopes.length, calls)
    for (const token of ['a', 'b']) {
      assert.equal((await fetch(`${base}?eventId=240&favoritesOnly=true`, {
        headers: { Cookie: `comike_session=${token.repeat(64)}` },
      })).status, 200)
    }
    assert.deepEqual(favoritesScopes, ['first', 'second'])
  })

  await t.test('personalization comes only from the session; expired sessions are anonymous and lookup errors fail explicitly', async () => {
    for (const [token, expected] of [['a', 'first'], ['b', 'second'], ['c', undefined], ['d', undefined]] as const) {
      const response = await fetch(`${base}?eventId=240`, { headers: { Cookie: `comike_session=${token.repeat(64)}` } })
      assert.equal(response.status, 200)
      assert.equal(scopes.at(-1), expected)
      assert.equal(response.headers.get('cache-control'), 'private, no-store')
      assert.match(response.headers.get('vary') ?? '', /Cookie/)
      assert.equal((await fetch(`${base}/options`, { headers: { Cookie: `comike_session=${token.repeat(64)}` } })).status, 200)
      assert.equal(optionScopes.at(-1), expected)
      const detail = await fetch(`${base}/24001`, { headers: { Cookie: `comike_session=${token.repeat(64)}` } })
      assert.equal(detail.status, 404)
      assert.equal(scopes.at(-1), expected)
      assert.equal(detail.headers.get('cache-control'), 'private, no-store')
      assert.match(detail.headers.get('vary') ?? '', /Cookie/)
    }
    for (const parameter of ['userId=second', 'user_id=2', 'internal_id=2']) {
      assert.equal((await fetch(`${base}?eventId=240&${parameter}`, {
        headers: { Cookie: `comike_session=${'a'.repeat(64)}` },
      })).status, 400)
      assert.equal((await fetch(`${base}/options?${parameter}`)).status, 400)
    }
    const calls = scopes.length
    t.mock.method(auth, 'sessionUser', async () => { throw new Error('test auth database unavailable') })
    assert.equal((await fetch(`${base}?eventId=240`, { headers: { Cookie: `comike_session=${'a'.repeat(64)}` } })).status, 503)
    assert.equal(scopes.length, calls)
    assert.equal((await fetch(`${base}?eventId=240`)).status, 200)
    assert.equal(scopes.at(-1), undefined)
    assert.equal((await fetch(`${base}/options`, { headers: { Cookie: `comike_session=${'a'.repeat(64)}` } })).status, 503)
    assert.equal((await fetch(`${base}/24001`, { headers: { Cookie: `comike_session=${'a'.repeat(64)}` } })).status, 503)
    assert.equal((await fetch(`${base}/days`, { headers: { Cookie: `comike_session=${'a'.repeat(64)}` } })).status, 200)
    assert.equal((await fetch(`${base}/map-favorites?eventId=240&weekday=土`, { headers: { Cookie: `comike_session=${'a'.repeat(64)}` } })).status, 503)
  })
})

test('MySQL sorts, filters and paginates actual booth rows without changing existing data',
  { skip: !db && 'Run with the server .env loaded for the MySQL integration check' }, async t => {
    const queries: string[] = []
    const connection = drizzle({ client: pool!, logger: { logQuery(query) { queries.push(query) } } })
    t.after(async () => { await pool!.end() })
    const eventId = `${Date.now()}${Math.floor(Math.random() * 1000)}`
    const make = (index: number, patch: Partial<Booth> = {}): Booth => {
      const id = `${patch.event_id ?? eventId}${String(index).padStart(2, '0')}`
      return {
        id, event_id: eventId, comiket: 9999, circle_id: `000${id}`,
        circle_name: `テスト${index}`, circle_name_reading: `てすと${index}`, author_name: null,
        weekday: '土', hall: '東', island_code: 'ア', booth_number: '02', booth_suffix: 'a',
        genre: 'test', images: '[]', source_url: 'https://example.invalid/',
        last_crawled_at: '2026-01-01 00:00:00', ...patch,
      }
    }
    const rows = [
      make(1, { booth_number: '10', booth_suffix: 'b', circle_name: 'ねこ', circle_name_reading: 'ねこ', twitter_id: 'karory_test', twitter_number_id: '69681527' }),
      make(2, { circle_name: 'アオ', circle_name_reading: 'あお', genre: 'Zeta', pixiv_id: '1234567' }),
      make(3, { booth_suffix: 'ab', circle_name: 'ABC', circle_name_reading: 'abc', genre: 'Alpha,Two' }),
      make(4, { booth_suffix: 'b', circle_name: 'いぬ', circle_name_reading: 'いぬ', genre: 'Zeta' }),
      make(5, { island_code: 'A', booth_number: '01', genre: null }),
      make(6, { hall: '西', island_code: 'あ', booth_number: '01', author_name: '作者%_\\テスト' }),
      make(7, { hall: '南', island_code: 'a', booth_number: '01', genre: '' }),
      make(8, { weekday: '日', booth_number: '01', genre: 'Alpha,Two' }),
      make(9, { weekday: '月', booth_number: '01', genre: 'Zeta' }),
      make(10, { booth_number: '10', tags: `${'长'.repeat(797)}末尾标`, circle_appeal: '詳細\nテスト' }),
    ]
    const query = parseBoothQuery(new URLSearchParams({ eventId }))
    const directory = await mkdtemp(join(tmpdir(), 'comike-map-reconcile-sql-'))
    t.after(() => rm(directory, { recursive: true }))
    const mapFile = join(directory, 'map.json')
    await writeFile(mapFile, JSON.stringify({ halls: [{ name: '東123', islands: [{ code: 'ア', blocks: [{ booths: [
      { id: 'm1', number: '02', bbox: { x: 0, y: 0, width: 20, height: 20 }, split: { a: 'l', b: 'r' } },
      { id: 'm2', number: '99', bbox: { x: 20, y: 0, width: 20, height: 20 }, split: { a: 't', b: 'b' } },
    ] }] }] }] }))
    const rollback = new Error('Rollback synthetic booth test records')
    await assert.rejects(connection.transaction(async transaction => {
      await transaction.insert(events).values({
        id: eventId, series_code: 'c', branch_code: null, edition_code: '9999',
        name: 'テストComiket9999', short_name: 'C9999',
        start_date: '2099-12-30', end_date: '2099-12-31',
        venue_id: 'big-sight', catalog_prefix: null, has_data: true,
      }).onDuplicateKeyUpdate({ set: { has_data: true } })
      const insertBoothRows = async (list: Booth[]) => {
        await transaction.insert(circles).values(list)
        await transaction.insert(booths).values(list)
      }
      await insertBoothRows(rows)
      const store = new MysqlBoothRepository(async () => groups, transaction)
      const options = (await store.options(eventId))!
      assert.deepEqual(options.days.map(day => day.weekday), ['土', '日', '月'])
      assert.deepEqual(options.halls, ['東123', '東7', '西12', '南12'])
      assert.deepEqual(options.genres, ['Zeta', 'Alpha,Two', 'test', null, ''])
      t.mock.method(store, 'options', async () => { throw new Error('Non-options paths must not recompute full filter options') })
      const ids = (indices: number[]) => indices.map(index => rows[index - 1]!.id)
      queries.length = 0
      const full = (await store.list(query))!
      assert.equal(queries.length, 3)
      assert.ok(queries.every(query => !/row_number/i.test(query)))
      queries.length = 0
      assert.equal((await store.list({ ...query, sort: 'genre', genres: [] }))!.total, 0)
      assert.equal(queries.length, 1)
      assert.ok(queries.every(query => !/row_number/i.test(query)))
      assert.deepEqual(full.items.map(item => item.id), ids([2, 3, 4, 10, 1, 5, 6, 7, 8, 9]))
      assert.equal(full.total, 10)
      assert.equal(full.nextOffset, null)
      assert.ok(full.items.every(row => row.colour === null && row.memo === null))
      assert.equal(full.items.find(row => row.id === rows[9]!.id)!.tags!.length, 512)
      for (const [search, expected] of [
        ['ねこ', [1]], ['作者', [6]], ['Zeta', [2, 4, 9]], ['末尾标', [10]],
        ['%_', [6]], ['\\', [6]], ['ABC', [3]], ['absent-search', []],
        ["' OR 1=1 --", []], ['詳細', []],
        ['karory_test', [1]], ['@karory_test', [1]], ['69681527', [1]], ['1234567', [2]],
      ] as const) {
        const result = (await store.list({ ...query, search }))!
        assert.deepEqual(result.items.map(item => item.id), ids([...expected]), search)
        assert.equal(result.total, expected.length, search)
      }
      await t.test('own favourite colours and full memos are joined without exposing another user or changing pagination', async t => {
        const [firstId, secondId] = [randomUUID(), randomUUID()]
        await transaction.insert(users).values([
          { id: firstId, username: `list_${eventId}_a`, password_hash: 'test-only', created_at: new Date() },
          { id: secondId, username: `list_${eventId}_b`, password_hash: 'test-only', created_at: new Date() },
        ])
        const [first] = await transaction.select().from(users).where(eq(users.id, firstId))
        const [second] = await transaction.select().from(users).where(eq(users.id, secondId))
        const memo = 'private-first %_\\\n中文 <script>literal</script>'
        await transaction.insert(userFavorites).values([
          { user_id: first!.internal_id, circle_id: rows[1]!.circle_id, colour: '#FFF700', memo },
          { user_id: first!.internal_id, circle_id: rows[3]!.circle_id, colour: '#FF0000', memo: 'private-first Zeta' },
          { user_id: first!.internal_id, circle_id: rows[4]!.circle_id, colour: '#00B54A', memo: '' },
          { user_id: first!.internal_id, circle_id: rows[9]!.circle_id, colour: '#FF0000', memo: '' },
          { user_id: first!.internal_id, circle_id: rows[5]!.circle_id, colour: null, memo: 'memo-only' },
          { user_id: first!.internal_id, circle_id: `000${eventId}99`, colour: '#ABCDEF', memo: '' },
          { user_id: second!.internal_id, circle_id: rows[1]!.circle_id, colour: '#0000FF', memo: 'private-second' },
          { user_id: second!.internal_id, circle_id: rows[2]!.circle_id, colour: '#FF00FF', memo: 'private-second' },
        ])
        await t.test('statistics span events, count repeated accounts per booth and exclude memo-only or missing favorites', async () => {
          const before = await store.statistics(firstId)
          const secondBefore = await store.statistics(secondId)
          const otherEvent = `${eventId}77`
          const extra = [
            make(11, { event_id: otherEvent, pixiv_id: '111', twitter_id: 'same_account' }),
            make(12, { event_id: otherEvent, pixiv_id: '111', twitter_id: 'same_account' }),
            make(13, { event_id: otherEvent, pixiv_id: '222', twitter_id: '' }),
            make(14, { event_id: otherEvent, pixiv_id: '', twitter_id: 'twitter_only' }),
            make(15, { event_id: otherEvent, pixiv_id: ' ', twitter_id: ' ' }),
          ]
          await insertBoothRows(extra)
          await transaction.insert(userFavorites).values([
            { user_id: first!.internal_id, circle_id: extra[0]!.circle_id, colour: '#FF0000', memo: '' },
            { user_id: first!.internal_id, circle_id: extra[1]!.circle_id, colour: null, memo: 'memo only' },
            { user_id: first!.internal_id, circle_id: extra[2]!.circle_id, colour: '#FF0000', memo: '' },
            { user_id: second!.internal_id, circle_id: extra[1]!.circle_id, colour: '#0000FF', memo: '' },
          ])
          const result = await store.statistics(firstId)
          assert.deepEqual(result.total, {
            booths: before.total.booths + 5, pixiv: before.total.pixiv + 3, twitter: before.total.twitter + 3,
            both: before.total.both + 2,
          })
          assert.deepEqual(result.favorites, {
            booths: before.favorites.booths + 2, pixiv: before.favorites.pixiv + 2, twitter: before.favorites.twitter + 1,
            both: before.favorites.both + 1,
          })
          assert.equal(before.favorites.booths, 4)
          assert.deepEqual((await store.statistics(secondId)).favorites, {
            booths: secondBefore.favorites.booths + 1, pixiv: secondBefore.favorites.pixiv + 1, twitter: secondBefore.favorites.twitter + 1,
            both: secondBefore.favorites.both + 1,
          })
          assert.deepEqual((await store.statistics(randomUUID())).favorites, { booths: 0, pixiv: 0, twitter: 0, both: 0 })
          const pixivId = `${eventId}555`
          const candidates = [
            make(16, { event_id: otherEvent, pixiv_id: pixivId, twitter_id: null,
              twitter_number_id: '123', twitter_images_updated_at: new Date() }),
            make(17, { event_id: otherEvent, pixiv_id: pixivId, twitter_id: '' }),
            make(18, { event_id: otherEvent, pixiv_id: pixivId, twitter_id: 'existing_user' }),
          ]
          await insertBoothRows(candidates)
          const loadedIds = candidates.map(row => row.id)
          const unloaded = make(19, { event_id: otherEvent, pixiv_id: pixivId, twitter_id: null })
          await insertBoothRows([unloaded])
          assert.equal((await store.twitterCompletionCandidates(loadedIds)).filter(row => row.pixivId === pixivId).length, 2)
          await transaction.update(circles).set({ pixiv_id: `${pixivId}1` }).where(eq(circles.circle_id, candidates[1]!.circle_id))
          assert.deepEqual(await store.completeTwitter(loadedIds, pixivId, 'New_user'),
            [{ id: candidates[0]!.id, pixivId, twitterId: 'New_user' }])
          assert.deepEqual(await store.completeTwitter(loadedIds, pixivId, 'Other_user'), [])
          const [filled] = await transaction.select().from(circles).where(eq(circles.circle_id, candidates[0]!.circle_id))
          const [changed] = await transaction.select().from(circles).where(eq(circles.circle_id, candidates[1]!.circle_id))
          const [existing] = await transaction.select().from(circles).where(eq(circles.circle_id, candidates[2]!.circle_id))
          assert.equal(filled!.twitter_id, 'New_user')
          assert.equal(filled!.twitter_number_id, null)
          assert.equal(filled!.twitter_images_updated_at, null)
          assert.equal(filled!.pixiv_id, pixivId)
          assert.equal(filled!.circle_name, candidates[0]!.circle_name)
          assert.equal(changed!.twitter_id, '')
          assert.equal(existing!.twitter_id, 'existing_user')
          const [notLoaded] = await transaction.select().from(circles).where(eq(circles.circle_id, unloaded.circle_id))
          assert.equal(notLoaded!.twitter_id, null)
          await transaction.insert(pixivTwitterAbsences).values({ pixiv_id: `${pixivId}1`, checked_at: new Date(), source: 'app' })
          assert.deepEqual(await store.twitterCompletionCandidates([candidates[1]!.id]),
            [{ id: candidates[1]!.id, pixivId: `${pixivId}1` }])
          await store.recordPixivTwitterAbsence(`${pixivId}1`)
          assert.deepEqual(await store.twitterCompletionCandidates([candidates[1]!.id]), [])
          const [absence] = await transaction.select().from(pixivTwitterAbsences).where(eq(pixivTwitterAbsences.pixiv_id, `${pixivId}1`))
          assert.equal(absence!.source, 'web')
        })
        const personal = (await store.list(query, firstId))!
        const favoriteQuery = { ...query, favoritesOnly: true }
        const favorites = (await store.list(favoriteQuery, firstId))!
        assert.deepEqual(favorites.items.map(row => row.id), ids([2, 4, 10, 5]))
        assert.equal(favorites.total, 4)
        assert.deepEqual((await store.list(favoriteQuery, secondId))!.items.map(row => row.id), ids([2, 3]))
        assert.deepEqual((await store.list({ ...favoriteQuery, colours: ['#FF0000'] }, firstId))!.items.map(row => row.id), ids([4, 10]))
        const favoritePage1 = (await store.list({ ...favoriteQuery, limit: 2 }, firstId))!
        const favoritePage2 = (await store.list({ ...favoriteQuery, limit: 2, offset: favoritePage1.nextOffset! }, firstId))!
        assert.equal(favoritePage1.total, 4)
        assert.equal(favoritePage2.nextOffset, null)
        assert.deepEqual([...favoritePage1.items, ...favoritePage2.items].map(row => row.id), favorites.items.map(row => row.id))
        assert.deepEqual(personal.items.map(row => row.id), full.items.map(row => row.id))
        assert.equal(personal.total, full.total)
        const own = personal.items.find(row => row.id === rows[1]!.id)!
        assert.equal(own.colour, '#FFF700')
        assert.equal(own.memo, memo)
        assert.equal(personal.items.find(row => row.id === rows[2]!.id)!.colour, null)
        assert.equal(personal.items.find(row => row.id === rows[2]!.id)!.memo, null)
        assert.equal(personal.items.find(row => row.id === rows[4]!.id)!.memo, '')
        assert.equal('user_id' in own, false)
        assert.equal('internal_id' in own, false)
        const other = (await store.list(query, secondId))!
        assert.equal(other.items.find(row => row.id === rows[1]!.id)!.colour, '#0000FF')
        assert.equal(other.items.find(row => row.id === rows[1]!.id)!.memo, 'private-second')
        assert.equal((await store.detail(rows[1]!.id, firstId))!.memo, memo)
        assert.equal((await store.detail(rows[1]!.id, firstId))!.colour, '#FFF700')
        assert.equal((await store.detail(rows[1]!.id, secondId))!.colour, '#0000FF')
        assert.equal((await store.detail(rows[2]!.id, firstId))!.colour, null)
        assert.equal((await store.detail(rows[1]!.id, secondId))!.memo, 'private-second')
        assert.equal((await store.detail(rows[2]!.id, firstId))!.memo, null)
        assert.equal((await store.detail(rows[4]!.id, firstId))!.memo, '')
        for (const userId of [undefined, randomUUID()]) {
          assert.equal((await store.detail(rows[1]!.id, userId))!.memo, null)
          assert.equal((await store.detail(rows[1]!.id, userId))!.colour, null)
          assert.ok((await store.list(query, userId))!.items.every(row => row.colour === null && row.memo === null))
          assert.equal((await store.list({ ...query, search: 'private-first' }, userId))!.total, 0)
        }
        assert.equal((await store.list({ ...query, search: 'private-first' }, secondId))!.total, 0)
        assert.equal((await store.list({ ...query, search: 'private-second' }, firstId))!.total, 0)
        for (const [search, expected] of [['%_\\', [2, 6]], ['中文', [2]], ['<script>literal</script>', [2]]] as const) {
          const result = (await store.list({ ...query, search }, firstId))!
          assert.equal(result.total, expected.length)
          assert.deepEqual(result.items.map(row => row.id), ids([...expected]))
        }
        const search = { ...query, search: 'private-first', limit: 1 }
        const page1 = (await store.list(search, firstId))!
        const page2 = (await store.list({ ...search, offset: page1.nextOffset! }, firstId))!
        assert.equal(page1.total, 2)
        assert.equal(page2.total, 2)
        assert.equal(page1.nextOffset, 1)
        assert.equal(page2.nextOffset, null)
        assert.deepEqual([...page1.items, ...page2.items].map(row => row.id), ids([2, 4]))
        for (const sort of ['name', 'location', 'genre'] as const) {
          const result = (await store.list({ ...query, search: 'private-first', sort, genres: ['Zeta'], halls: ['東123'], days: ['土'] }, firstId))!
          assert.equal(result.total, 2)
          assert.deepEqual(new Set(result.items.map(row => row.id)), new Set(ids([2, 4])))
        }
        const overlap = (await store.list({ ...query, search: 'Zeta' }, firstId))!
        assert.equal(overlap.total, 3)
        assert.deepEqual(overlap.items.map(row => row.id), ids([2, 4, 9]))
        assert.equal((await store.list({ ...query, days: [] }, firstId))!.total, 0)
        const optionStore = new MysqlBoothRepository(async () => groups, transaction)
        const located = await store.mapFavorites(eventId, '土', firstId)
        assert.deepEqual(located, [
          { boothId: rows[1]!.id, hallGroup: '東123', island: 'ア', number: '02', suffix: 'a', colour: '#FFF700', genre: 'Zeta', genreCode: null },
          { boothId: rows[3]!.id, hallGroup: '東123', island: 'ア', number: '02', suffix: 'b', colour: '#FF0000', genre: 'Zeta', genreCode: null },
          { boothId: rows[4]!.id, hallGroup: '東7', island: 'A', number: '01', suffix: 'a', colour: '#00B54A', genre: null, genreCode: null },
          { boothId: rows[9]!.id, hallGroup: '東123', island: 'ア', number: '10', suffix: 'a', colour: '#FF0000', genre: 'test', genreCode: null },
        ])
        assert.deepEqual(await store.mapFavorites(eventId, '土', secondId), [
          { boothId: rows[1]!.id, hallGroup: '東123', island: 'ア', number: '02', suffix: 'a', colour: '#0000FF', genre: 'Zeta', genreCode: null },
          { boothId: rows[2]!.id, hallGroup: '東123', island: 'ア', number: '02', suffix: 'ab', colour: '#FF00FF', genre: 'Alpha,Two', genreCode: null },
        ])
        assert.deepEqual(await store.mapFavorites(eventId, '日', firstId), [])
        assert.deepEqual(await store.mapFavorites(`${eventId}0`, '土', firstId), [])
        assert.deepEqual(await store.mapFavorites(eventId, '土', randomUUID()), [])
        assert.deepEqual((await optionStore.options(eventId, firstId))!.colours, ['#00B54A', '#FF0000', '#FFF700'])
        assert.deepEqual((await optionStore.options(eventId, secondId))!.colours, ['#0000FF', '#FF00FF'])
        queries.length = 0
        assert.deepEqual((await optionStore.options(eventId))!.colours, [])
        assert.ok(queries.every(query => !/user_favorites/.test(query)))
        const colourCases: [(string | null)[] | null, number[]][] = [
          [['#00B54A', '#FF0000', '#FFF700'], [2, 4, 10, 5]],
          [['#FF0000'], [4, 10]],
          [[null], [3, 1, 6, 7, 8, 9]],
          [['#FFF700', null], [2, 3, 1, 6, 7, 8, 9]],
          [[], []],
          [['#0000FF'], []],
          [null, [2, 3, 4, 10, 1, 5, 6, 7, 8, 9]],
        ]
        for (const [colours, expected] of colourCases) {
          const result = (await store.list({ ...query, colours }, firstId))!
          assert.equal(result.total, expected.length)
          assert.deepEqual(result.items.map(row => row.id), ids(expected))
        }
        assert.equal((await store.list({ ...query, colours: ['#FF0000'] }, secondId))!.total, 0)
        assert.equal((await store.list({ ...query, colours: ['#FF0000'] }))!.total, 0)
        assert.equal((await store.list({ ...query, colours: [null] }))!.total, full.total)
        const combined = (await store.list({
          ...query, colours: ['#FF0000'], search: 'private-first', days: ['土'], halls: ['東123'], genres: ['Zeta'],
        }, firstId))!
        assert.equal(combined.total, 1)
        assert.deepEqual(combined.items.map(row => row.id), ids([4]))
        for (const [direction, expected] of [
          ['asc', [5, 4, 10, 2, 3, 1, 6, 7, 8, 9]],
          ['desc', [2, 4, 10, 5, 3, 1, 6, 7, 8, 9]],
        ] as const) {
          const sortedQuery = { ...query, sort: 'colour' as const, direction }
          const sorted = (await store.list(sortedQuery, firstId))!
          assert.deepEqual(sorted.items.map(row => row.id), ids([...expected]))
          const paged: string[] = []
          let offset: number | null = 0
          while (offset !== null) {
            const page = (await store.list({ ...sortedQuery, offset, limit: 3 }, firstId))!
            assert.equal(page.total, full.total)
            paged.push(...page.items.map(row => row.id))
            offset = page.nextOffset
          }
          assert.deepEqual(paged, ids([...expected]))
        }
        assert.deepEqual((await store.list({ ...query, sort: 'colour' }))!.items.map(row => row.id), full.items.map(row => row.id))
        const priorities = new MysqlColourStore(transaction)
        assert.deepEqual((await priorities.list(firstId)).map(entry => entry.colour), ['#00B54A', '#ABCDEF', '#FF0000', '#FFF700'])
        await priorities.reorder(firstId, ['#FFF700', '#FF0000', '#ABCDEF', '#00B54A'])
        assert.deepEqual((await optionStore.options(eventId, firstId))!.colours, ['#FFF700', '#FF0000', '#00B54A'])
        assert.deepEqual((await optionStore.options(eventId, secondId))!.colours, ['#0000FF', '#FF00FF'])
        for (const [direction, expected] of [
          ['asc', [2, 4, 10, 5, 3, 1, 6, 7, 8, 9]],
          ['desc', [5, 4, 10, 2, 3, 1, 6, 7, 8, 9]],
        ] as const) {
          const paged: string[] = []
          let offset: number | null = 0
          while (offset !== null) {
            const page = (await store.list({ ...query, sort: 'colour', direction, offset, limit: 3 }, firstId))!
            assert.equal(page.total, full.total)
            paged.push(...page.items.map(row => row.id))
            offset = page.nextOffset
          }
          assert.deepEqual(paged, ids([...expected]))
        }
        assert.deepEqual((await store.list({
          ...query, sort: 'colour', colours: ['#FF0000', '#FFF700'], search: 'private-first',
        }, firstId))!.items.map(row => row.id), ids([2, 4]))
        await t.test('editing favourites preserves memo on unfavourite and keeps all user data isolated', async () => {
          assert.deepEqual(await store.editFavorite(rows[1]!.id, firstId, { colour: null }), { colour: null, memo })
          assert.equal((await store.detail(rows[1]!.id, secondId))!.colour, '#0000FF')
          assert.equal((await store.detail(rows[1]!.id, firstId))!.memo, memo)
          assert.ok(!(await store.mapFavorites(eventId, '土', firstId)).some(row => row.boothId === rows[1]!.id))
          assert.ok((await store.list({ ...query, colours: [null] }, firstId))!.items.some(row => row.id === rows[1]!.id))
          assert.equal((await store.list({ ...query, search: 'private-first' }, firstId))!.total, 2)
          assert.ok((await optionStore.options(eventId, firstId))!.colours.every(colour => typeof colour === 'string'))
          assert.ok((await priorities.list(firstId)).every(entry => typeof entry.colour === 'string'))
          assert.deepEqual(await store.editFavorite(rows[1]!.id, firstId, { colour: '#00B54A' }), { colour: '#00B54A', memo })
          assert.deepEqual(await store.editFavorite(rows[1]!.id, firstId, { memo: 'edited\nmemo' }), { colour: '#00B54A', memo: 'edited\nmemo' })
          assert.deepEqual(await store.editFavorite(rows[5]!.id, firstId, { memo: 'memo without collection' }), { colour: null, memo: 'memo without collection' })
          assert.equal((await store.detail(rows[5]!.id, secondId))!.memo, null)
          await assert.rejects(store.editFavorite(rows[1]!.id, firstId, { colour: '#123456' }), BoothFilterError)
          assert.equal(await store.editFavorite('0', firstId, { memo: 'missing' }), null)
        })
        await t.test('link edits change only the requested public ID', async () => {
          const before = (await store.detail(rows[1]!.id))!
          await store.editLink(rows[1]!.id, 'twitter_id', 'updated_user')
          const after = (await store.detail(rows[1]!.id))!
          assert.equal(after.twitter_id, 'updated_user')
          assert.equal(after.pixiv_id, before.pixiv_id)
          assert.equal(after.circle_id, before.circle_id)
          await store.editLink(rows[1]!.id, 'twitter_id', null)
          assert.equal((await store.detail(rows[1]!.id))!.twitter_id, null)
          assert.equal(await store.editLink('0', 'pixiv_id', '123'), null)
        })
      })
      const searchedPage = (await store.list({ ...query, search: 'Zeta', limit: 1 }))!
      assert.equal(searchedPage.total, 3)
      assert.equal(searchedPage.nextOffset, 1)
      assert.deepEqual((await store.list({ ...query, search: 'Zeta', offset: 1, limit: 1 }))!.items.map(item => item.id), ids([4]))
      assert.deepEqual((await store.list({ ...query, search: 'Zeta', days: ['月'], genres: ['Zeta'], sort: 'genre' }))!.items.map(item => item.id), ids([9]))
      assert.equal((await store.list({ ...query, search: '作者', halls: ['東123'] }))!.total, 0)
      assert.equal((await store.list({ ...query, eventId: `${eventId}0`, search: '作者' })), null)
      const descending = (await store.list({ ...query, direction: 'desc' }))!
      assert.deepEqual(descending.items.map(item => item.id), [...full.items].reverse().map(item => item.id))
      const byName = (await store.list({ ...query, sort: 'name' }))!
      assert.deepEqual(byName.items.slice(0, 3).map(item => item.id), ids([3, 2, 4]))
      const byGenre = (await store.list({ ...query, sort: 'genre' }))!
      assert.deepEqual(byGenre.items.map(item => item.id), ids([2, 4, 9, 3, 8, 10, 1, 6, 5, 7]))
      const genreDescending = (await store.list({ ...query, sort: 'genre', direction: 'desc' }))!
      assert.deepEqual(genreDescending.items.map(item => item.id), ids([7, 5, 10, 1, 6, 3, 8, 2, 4, 9]))
      const genrePage = (await store.list({ ...query, sort: 'genre', offset: 2, limit: 3 }))!
      assert.deepEqual(genrePage.items.map(item => item.id), ids([9, 3, 8]))
      assert.equal(genrePage.nextOffset, 5)
      const genreFiltered = (await store.list({ ...query, sort: 'genre', genres: ['Alpha,Two', null] }))!
      assert.deepEqual(genreFiltered.items.map(item => item.id), ids([3, 8, 5]))
      assert.equal(genreFiltered.total, 3)
      assert.equal((await store.list({ ...query, genres: [] }))!.total, 0)
      assert.deepEqual((await store.list({ ...query, genres: [''], halls: ['南12'] }))!.items.map(item => item.id), ids([7]))
      assert.deepEqual((await store.list({ ...query, sort: 'genre', days: ['日'], genres: ['Alpha,Two'] }))!.items.map(item => item.id), ids([8]))
      assert.deepEqual((await store.list({ ...query, sort: 'genre', days: ['日', '月'] }))!.items.map(item => item.id), ids([9, 8]))
      await assert.rejects(store.list({ ...query, genres: ['absent'] }), BoothFilterError)
      const first = (await store.list({ ...query, limit: 3 }))!
      const second = (await store.list({ ...query, limit: 3, offset: first.nextOffset! }))!
      assert.equal(first.nextOffset, 3)
      assert.deepEqual([...first.items, ...second.items].map(item => item.id), full.items.slice(0, 6).map(item => item.id))
      const filtered = (await store.list({ ...query, days: ['日'], halls: ['東123'] }))!
      assert.deepEqual(filtered.items.map(item => item.id), ids([8]))
      assert.equal(filtered.items[0]!.dayLabel, '二日目')
      assert.equal((await store.list({ ...query, days: [] }))!.total, 0)
      assert.equal((await store.list({ ...query, halls: [] }))!.total, 0)
      await assert.rejects(store.list({ ...query, halls: ['東999'] }), BoothFilterError)
      await assert.rejects(store.list({ ...query, days: ['火'] }), BoothFilterError)
      queries.length = 0
      const detail = (await store.detail(rows[9]!.id))!
      assert.equal(queries.length, 2)
      assert.ok(queries.every(query => !/row_number|group by|order by/i.test(query)))
      assert.equal(detail.tags!.length, 800)
      assert.equal(detail.circle_appeal, '詳細\nテスト')
      const location = { eventId, weekday: '土', hallGroup: '東123', island: 'ア', number: '02', suffix: 'a' as const }
      queries.length = 0
      assert.deepEqual((await store.atLocation(location))!.circles.map(row => row.id), ids([2, 3]))
      assert.equal(queries.length, 3)
      assert.ok(queries.every(query => !/row_number|group by/i.test(query)))
      assert.deepEqual((await store.atLocation({ ...location, suffix: 'b' }))!.circles.map(row => row.id), ids([3, 4]))
      await assert.rejects(store.atLocation({ ...location, hallGroup: '東7' }), BoothFilterError)
      const empty = { ...location, number: '99' }
      await transaction.insert(mapVacancies).values({
        event_id: eventId, comiket: 9999, weekday: '土', hall: '東',
        hall_group: '東123', island_code: 'ア', booth_number: '99', booth_suffix: 'a',
        map_booth_id: 'test-map-cell', checked_at: '2026-01-01 00:00:00',
      })
      assert.equal((await store.atLocation(empty))!.vacancy!.map_booth_id, 'test-map-cell')
      assert.equal((await store.atLocation({ ...empty, suffix: 'b' }))!.vacancy, null)
      queries.length = 0
      assert.deepEqual(await store.mapData(eventId, '土'), {
        merged: { 'ア': ['02'] }, vacancies: { 'ア': ['99a'] },
        ...emptyMapRegions,
      })
      assert.equal(queries.length, 5)
      assert.ok(queries.every(query => !/row_number|group by/i.test(query)))
      assert.deepEqual(await store.mapData(eventId, '日'), { merged: {}, vacancies: {}, ...emptyMapRegions })
      assert.deepEqual(await store.mapData(`${eventId}0`, '土'), { merged: {}, vacancies: {}, ...emptyMapRegions })
      const reconciliation = await reconcileMapVacancies(mapFile, eventId, transaction)
      assert.equal(reconciliation.vacancies, 10)
      const savedVacancies = await transaction.select().from(mapVacancies).where(eq(mapVacancies.event_id, eventId))
      assert.equal(savedVacancies.length, 10)
      const positions = (rows: typeof savedVacancies) => rows.map(({ checked_at: _checkedAt, ...position }) => JSON.stringify(position)).sort()
      const firstPositions = positions(savedVacancies)
      assert.ok(savedVacancies.every(row => !('id' in row)))
      assert.equal((await reconcileMapVacancies(mapFile, eventId, transaction)).vacancies, 10)
      assert.deepEqual(positions(await transaction.select().from(mapVacancies).where(eq(mapVacancies.event_id, eventId))), firstPositions)
      await insertBoothRows([make(11, { booth_number: '99', booth_suffix: 'ab' })])
      assert.equal((await reconcileMapVacancies(mapFile, eventId, transaction)).vacancies, 8)
      assert.equal((await store.atLocation(empty))!.circles[0]!.booth_suffix, 'ab')
      assert.equal((await store.atLocation(empty))!.vacancy, null)
      assert.deepEqual((await store.mapData(eventId, '土')).merged, { 'ア': ['02', '99'] })
      assert.deepEqual((await store.mapData(eventId, '土')).vacancyRegions, [{ hallGroup: '東123', rectangles: [] }])
      await writeFile(mapFile, '{"halls":[]}')
      await assert.rejects(reconcileMapVacancies(mapFile, eventId, transaction), /Hall/)
      assert.equal((await transaction.select().from(mapVacancies).where(eq(mapVacancies.event_id, eventId))).length, 8)
      await insertBoothRows([
        make(12, { island_code: 'A', booth_number: '01', booth_suffix: 'ab' }),
        make(13, { island_code: 'a', booth_number: '02', booth_suffix: 'ab' }),
        make(14, { island_code: 'ｱ', booth_number: '02', booth_suffix: 'ab' }),
      ])
      assert.deepEqual((await store.mapData(eventId, '土')).merged, {
        'ア': ['02', '99'], A: ['01'], a: ['02'],
      })
      throw rollback
    }), error => error === rollback)
    const [remaining] = await connection.select({ total: count() }).from(booths).where(eq(booths.event_id, eventId))
    assert.equal(remaining!.total, 0)
  })
