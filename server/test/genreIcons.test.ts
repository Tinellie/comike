import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { genreKey } from '../src/booths/genres.js'
import { genreTableCandidates } from '../src/genreIcons/selection.js'
import type { GenreIconEvent, IconBooth } from '../src/genreIcons/selection.js'
import { GenreIconService } from '../src/genreIcons/service.js'
import type { GenreIconStore } from '../src/genreIcons/service.js'
import { MemoryAuthStore } from './authFixture.js'
import { tokenHash } from '../src/auth/routes.js'

function booth(id: string, suffix: string, genre = 'one', number = '01', weekday = '土'): IconBooth {
  return { id, event_id: '1', comiket: 100, weekday, hall: '東', island_code: 'A',
    booth_number: number, booth_suffix: suffix, genre, genre_code: '1', images: JSON.stringify([`${id}_1.png`]) }
}

class Store implements GenreIconStore {
  events: GenreIconEvent[] = []
  candidates = new Map<string, IconBooth[]>()
  scans = 0
  booths = new Map<string, IconBooth>()
  async genreIconEvents() { return this.events }
  async genreIconCandidates() { this.scans++; return this.candidates }
  async genreIconBooth(id: string) { return this.booths.get(id) ?? null }
}

test('genre candidates use whole-table order, same-genre b before a, combined ab, and cross-day identity', () => {
  const rows = [booth('10', 'a'), booth('11', 'b'), booth('12', 'a', 'two', '02'),
    booth('13', 'b', 'one', '02'), booth('14', 'ab', 'two', '03'),
    booth('15', 'ab', 'one', '01', '日')]
  const result = genreTableCandidates(rows)
  assert.deepEqual(result.get(genreKey('one', '1'))?.map(row => row.id), ['11', '13', '15'])
  assert.deepEqual(result.get(genreKey('two', '1'))?.map(row => row.id), ['12', '14'])
  assert.equal(genreTableCandidates([booth('20', 'a'), booth('21', 'b', 'two')])
    .get(genreKey('one', '1'))?.[0]?.id, '20')
  assert.equal(rows[0]?.booth_suffix, 'a')
})

test('a missing icon scans every genre, skips tables with unavailable first images, and persists shared latest-event sources', async t => {
  const root = await mkdtemp(join(tmpdir(), 'comike-genre-icons-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const directory = join(root, 'booths', 'c100')
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, '11_2.png'), 'second image is not a substitute')
  await writeFile(join(directory, '14_1.png'), 'first combined image')
  await writeFile(join(directory, '14_2.png'), 'second combined image')
  await writeFile(join(directory, '16_1.png'), 'next table')
  await writeFile(join(directory, '20_1.png'), 'other genre')
  const one = genreKey('one', '1'), two = genreKey('two', '1')
  const store = new Store()
  store.events = [{ key: one, eventId: '1', comiket: 100 }, { key: two, eventId: '1', comiket: 100 }]
  store.candidates.set(one, [{ ...booth('11', 'b'), images: '["11_1.png","11_2.png"]' },
    booth('14', 'ab', 'one', '02'), booth('16', 'b', 'one', '03')])
  store.candidates.set(two, [booth('20', 'ab', 'two')])
  const service = new GenreIconService(store, root)
  const result = await service.load([one])
  assert.match(result.icons[0]!.url!, /c100\/14_1\.png\?v=/)
  assert.equal(store.scans, 1)
  const cached = JSON.parse(await readFile(join(root, 'genre-icons', 'index.json'), 'utf8'))
  assert.equal(cached.length, 2)
  assert.equal(cached.find((icon: { key: string }) => icon.key === one).boothId, '14')
  const restarted = new GenreIconService(store, root)
  assert.match((await restarted.load([two])).icons[0]!.url!, /c100\/20_1\.png/)
  assert.equal(store.scans, 1)
  await unlink(join(directory, '14_1.png'))
  assert.match((await restarted.load([one])).icons[0]!.url!, /c100\/16_1\.png/)
  assert.equal(store.scans, 2)
  await mkdir(join(root, 'booths', 'c101'), { recursive: true })
  await writeFile(join(root, 'booths', 'c101', '30_1.png'), 'newest event')
  store.events[0] = { key: one, eventId: '2', comiket: 101 }
  store.candidates.set(one, [{ ...booth('30', 'b'), event_id: '2', comiket: 101 }])
  assert.match((await restarted.load([one])).icons[0]!.url!, /c101\/30_1\.png/)
  assert.equal(store.scans, 3)
})

test('concurrent icon misses share a scan and missing source images are reported without fake icon URLs', async t => {
  const root = await mkdtemp(join(tmpdir(), 'comike-genre-icons-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new Store()
  const key = genreKey('missing', '1')
  store.events = [{ key, eventId: '1', comiket: 100 }]
  store.candidates.set(key, [])
  let scans = 0
  let release: (() => void) | undefined
  const gate = new Promise<void>(resolve => { release = resolve })
  store.genreIconCandidates = async () => { scans++; await gate; return store.candidates }
  const service = new GenreIconService(store, root)
  const first = service.load([key]), second = service.load([key])
  while (scans === 0) await new Promise(resolve => setImmediate(resolve))
  assert.equal(scans, 1)
  release!()
  assert.deepEqual(await first, { icons: [{ key, url: null }] })
  assert.deepEqual(await second, { icons: [{ key, url: null }] })
  assert.equal(scans, 1)
})

test('icon API permits public same-origin loading, rejects unknown fields and cross-origin writes, and surfaces cache corruption', async t => {
  const root = await mkdtemp(join(tmpdir(), 'comike-genre-icons-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new Store(), key = genreKey('missing', '1')
  store.events = [{ key, eventId: '1', comiket: 100 }]
  const server = createApp({ checkDatabase: async () => {}, genreIcons: new GenreIconService(store, root) }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/genre-icons`
  const post = (body: unknown, headers = {}) => fetch(base, { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })
  assert.equal((await post({ keys: [key] }, { Origin: 'https://evil.invalid' })).status, 403)
  for (const body of [{ keys: [] }, { keys: [key, key] }, { keys: [key], text: 'injected' },
    { keys: [key], refresh: 'yes' }, { keys: [1] }]) assert.equal((await post(body)).status, 400)
  const ok = await post({ keys: [key] })
  assert.equal(ok.status, 200)
  assert.equal(ok.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await ok.json(), { icons: [{ key, url: null }] })
  await writeFile(join(root, 'genre-icons', 'index.json'), '[{"image":"../unsafe"}]')
  assert.equal((await post({ keys: [key] })).status, 503)
})

test('manual image selection survives restart, all-genre refresh and newer events; missing sources revert to automatic selection', async t => {
  const root = await mkdtemp(join(tmpdir(), 'comike-manual-icons-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'booths', 'c100'), { recursive: true })
  await mkdir(join(root, 'booths', 'c101'), { recursive: true })
  for (const name of ['11_1.png', '40_1.png', '40_2.png', '20_1.png']) {
    await writeFile(join(root, 'booths', 'c100', name), name)
  }
  await writeFile(join(root, 'booths', 'c101', '30_1.png'), 'new event automatic source')
  const one = genreKey('one', '1'), two = genreKey('two', '1'), store = new Store()
  store.events = [{ key: one, eventId: '1', comiket: 100 }, { key: two, eventId: '1', comiket: 100 }]
  store.candidates.set(one, [booth('11', 'b')])
  store.candidates.set(two, [booth('20', 'ab', 'two')])
  store.booths.set('40', { ...booth('40', 'a', 'one', '09'), images: '["40_1.png","40_2.png"]' })
  const service = new GenreIconService(store, root)
  await service.load([one, two])
  assert.match((await service.selectBooth('40')).icons[0]!.url, /c100\/40_1\.png/)
  assert.match((await service.selectBooth('40', 2)).icons[0]!.url, /c100\/40_2\.png/)
  store.events[0] = { key: one, eventId: '2', comiket: 101 }
  store.candidates.set(one, [{ ...booth('30', 'b'), event_id: '2', comiket: 101 }])
  const restarted = new GenreIconService(store, root)
  const icons = (await restarted.load([one, two], true)).icons
  assert.match(icons[0]!.url!, /c100\/40_2\.png/)
  assert.match(icons[1]!.url!, /c100\/20_1\.png/)
  await unlink(join(root, 'booths', 'c100', '40_2.png'))
  assert.match((await restarted.load([one])).icons[0]!.url!, /c101\/30_1\.png/)
})

test('automatic generation and administrator selections cannot overwrite each other out of order', async t => {
  const root = await mkdtemp(join(tmpdir(), 'comike-manual-icons-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'booths', 'c100'), { recursive: true })
  for (const id of ['11', '40', '41']) await writeFile(join(root, 'booths', 'c100', `${id}_1.png`), id)
  const store = new Store(), key = genreKey('one', '1')
  store.events = [{ key, eventId: '1', comiket: 100 }]
  store.candidates.set(key, [booth('11', 'b')])
  store.booths.set('40', booth('40', 'a'))
  store.booths.set('41', booth('41', 'ab'))
  let start!: () => void, release!: () => void
  const started = new Promise<void>(resolve => { start = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  store.genreIconCandidates = async () => { start(); await gate; return store.candidates }
  const service = new GenreIconService(store, root)
  const generating = service.load([key])
  await started
  const selecting = service.selectBooth('40')
  release()
  await Promise.all([generating, selecting])
  assert.match((await service.load([key])).icons[0]!.url!, /40_1\.png/)
  await Promise.all([service.selectBooth('41'), service.load([key], true)])
  assert.match((await new GenreIconService(store, root).load([key])).icons[0]!.url!, /41_1\.png/)
})

test('manual icon API requires an active administrator and same origin, validates image index, and never substitutes another image', async t => {
  const root = await mkdtemp(join(tmpdir(), 'comike-manual-icons-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'booths', 'c100'), { recursive: true })
  await writeFile(join(root, 'booths', 'c100', '40_1.png'), 'selected image')
  await writeFile(join(root, 'booths', 'c100', '40_2.png'), 'selected second image')
  await writeFile(join(root, 'booths', 'c100', '42_2.png'), 'not a substitute')
  await writeFile(join(root, 'booths', 'c100', '43_1.png'), 'first is not a substitute for missing second')
  const store = new Store(), key = genreKey('one', '1'), auth = new MemoryAuthStore()
  store.events = [{ key, eventId: '1', comiket: 100 }]
  store.booths.set('40', { ...booth('40', 'a'), images: '["40_1.png","40_2.png"]' })
  store.booths.set('41', { ...booth('41', 'a'), images: '[]' })
  store.booths.set('42', { ...booth('42', 'b'), images: '["42_1.png","42_2.png"]' })
  store.booths.set('43', { ...booth('43', 'b'), images: '["43_1.png","43_2.png"]' })
  for (const [name, token, isAdmin, expired] of [
    ['admin', 'a', true, false], ['reader', 'b', false, false], ['expired', 'c', true, true],
  ] as const) {
    auth.users.set(name, { id: name, username: name, passwordHash: '', isAdmin })
    auth.sessions.set(tokenHash(token.repeat(64)), { userId: name,
      expiresAt: new Date(Date.now() + (expired ? -60_000 : 60_000)) })
  }
  const service = new GenreIconService(store, root)
  const server = createApp({ checkDatabase: async () => {}, genreIcons: service, authStore: auth }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/genre-icons`
  const put = (id: string, token?: string, body: unknown = {}, headers = {}) => fetch(`${base}/${id}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json',
      ...(token ? { Cookie: `comike_session=${token.repeat(64)}` } : {}), ...headers }, body: JSON.stringify(body),
  })
  assert.equal((await put('40')).status, 401)
  assert.equal((await put('40', 'c')).status, 401)
  assert.equal((await put('40', 'b')).status, 403)
  assert.equal((await put('40', 'b', { imageIndex: 2 })).status, 403)
  assert.equal((await put('40', 'a', {}, { Origin: 'https://evil.invalid' })).status, 403)
  assert.equal((await put('40', 'a', {}, { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  for (const body of [null, [], { key }, { url: '/injected.png' },
    { imageIndex: 0 }, { imageIndex: 3 }, { imageIndex: '2' }, { imageIndex: null }]) {
    assert.equal((await put('40', 'a', body)).status, 400)
  }
  assert.equal((await put('bad', 'a')).status, 400)
  assert.equal((await put('40?refresh=true', 'a')).status, 400)
  assert.equal((await put('999', 'a')).status, 404)
  assert.equal((await put('41', 'a')).status, 409)
  assert.equal((await put('42', 'a')).status, 409)
  assert.equal((await put('42', 'a', { imageIndex: 2 })).status, 200)
  const saved = await put('40', 'a')
  assert.equal(saved.status, 200)
  assert.equal(saved.headers.get('cache-control'), 'no-store')
  assert.match((await saved.json()).icons[0].url, /40_1\.png/)
  assert.match((await service.load([key])).icons[0]!.url!, /40_1\.png/)
  const second = await put('40', 'a', { imageIndex: 2 })
  assert.equal(second.status, 200)
  assert.match((await second.json()).icons[0].url, /40_2\.png/)
  assert.equal((await put('41', 'a', { imageIndex: 2 })).status, 409)
  assert.equal((await put('43', 'a', { imageIndex: 2 })).status, 409)
  assert.match((await service.load([key], true)).icons[0]!.url!, /40_2\.png/)
  auth.sessionUser = async () => { throw new Error('test authentication database unavailable') }
  assert.equal((await put('40', 'a')).status, 503)
  assert.match((await service.load([key])).icons[0]!.url!, /40_2\.png/)
})
