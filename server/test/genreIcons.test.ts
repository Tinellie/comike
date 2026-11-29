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

function booth(id: string, suffix: string, genre = 'one', number = '01', weekday = '土'): IconBooth {
  return { id, event_id: '1', comiket: 100, weekday, hall: '東', island_code: 'A',
    booth_number: number, booth_suffix: suffix, genre, genre_code: '1', images: JSON.stringify([`${id}_1.png`]) }
}

class Store implements GenreIconStore {
  events: GenreIconEvent[] = []
  candidates = new Map<string, IconBooth[]>()
  scans = 0
  async genreIconEvents() { return this.events }
  async genreIconCandidates() { this.scans++; return this.candidates }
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
