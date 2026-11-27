import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { eq } from 'drizzle-orm'
import { createApp } from '../src/app.js'
import { tokenHash } from '../src/auth/routes.js'
import { db, pool } from '../src/db/index.js'
import { userMapRoutes, users } from '../src/db/schema.js'
import type { SavedRoute } from '../src/db/schema.js'
import { MysqlMapRouteStore } from '../src/mapRoutes/repository.js'
import type { MapRouteStore } from '../src/mapRoutes/repository.js'
import { MemoryAuthStore } from './authFixture.js'

const route: SavedRoute = { side: '東', stops: [
  { hallGroup: '東123', island: 'ア', number: '73', suffix: 'ab' },
  { hallGroup: '東123', island: 'ア', number: '72', suffix: 'a' },
] }
const waypoint = { type: 'waypoint', id: '0123456789abcdef0123456789abcdef',
  x: 15500000, y: -4300000, anchorX: 15500001, anchorY: -4300002, level: 1, insideHall: true } as const

test('route API isolates users and days, validates input and protects writes', async t => {
  const auth = new MemoryAuthStore()
  for (const [id, token] of [['first', 'a'], ['second', 'b']] as const) {
    auth.users.set(id, { id, username: id, isAdmin: false, passwordHash: '' })
    await auth.createSession(tokenHash(token.repeat(64)), id, new Date(Date.now() + 60_000))
  }
  const records = new Map<string, SavedRoute>()
  const store: MapRouteStore = {
    async get(user, event, day) { return records.get(JSON.stringify([user, event, day])) ?? null },
    async save(user, event, day, value) { records.set(JSON.stringify([user, event, day]), value) },
  }
  const server = createApp({ checkDatabase: async () => {}, authStore: auth, mapRouteStore: store }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/planner-route?eventId=123&weekday=火`
  const first = { Cookie: `comike_session=${'a'.repeat(64)}`, 'Content-Type': 'application/json', 'X-Route-Owner': 'first' }
  const second = { Cookie: `comike_session=${'b'.repeat(64)}`, 'X-Route-Owner': 'second' }
  assert.equal((await fetch(url)).status, 401)
  const get = await fetch(url, { headers: first })
  assert.equal(get.headers.get('cache-control'), 'private, no-store')
  assert.match(get.headers.get('vary') ?? '', /Cookie/)
  assert.deepEqual(await get.json(), { route: null })
  const put = (body: unknown, headers = first, target = url) =>
    fetch(target, { method: 'PUT', headers, body: JSON.stringify(body) })
  assert.equal((await put(route, { ...first, Origin: 'https://other.invalid' })).status, 403)
  assert.equal((await put(route, { ...second, 'Content-Type': 'application/json', 'X-Route-Owner': 'first' })).status, 409)
  for (const invalid of [null, {}, { ...route, userId: 'second' }, { ...route, stops: [] },
    { ...route, stops: [route.stops[0], route.stops[0]] },
    { ...route, stops: [{ ...route.stops[0], suffix: 'x' }] },
    { ...route, stops: [waypoint, waypoint] },
    { ...route, stops: [{ ...waypoint, x: 20037510 }] },
    { ...route, stops: [{ ...waypoint, id: 'invalid' }] }]) {
    assert.equal((await put(invalid)).status, 400)
  }
  assert.equal((await put(route, first, `${url}&userId=second`)).status, 400)
  assert.equal((await put(route)).status, 204)
  assert.deepEqual(await (await fetch(url, { headers: first })).json(), { route })
  assert.deepEqual(await (await fetch(url, { headers: second })).json(), { route: null })
  assert.deepEqual(await (await fetch(url.replace('火', '水'), { headers: first })).json(), { route: null })
  const mixed: SavedRoute = { ...route, stops: [route.stops[0], waypoint, route.stops[1]] }
  assert.equal((await put(mixed)).status, 204)
  assert.deepEqual(await (await fetch(url, { headers: first })).json(), { route: mixed })
  t.mock.method(store, 'save', async () => { throw new Error('test database unavailable') })
  assert.equal((await put(route)).status, 503)
})

test('MySQL routes persist independently per user, event and day', { skip: !db && 'MySQL is not configured' }, async t => {
  t.after(() => pool!.end())
  const rollback = new Error('Rollback synthetic route records')
  await assert.rejects(db!.transaction(async tx => {
    const first = randomUUID(), second = randomUUID()
    await tx.insert(users).values([
      { id: first, username: `rt_${first.slice(0, 20)}`, password_hash: 'test-only', created_at: new Date() },
      { id: second, username: `rt_${second.slice(0, 20)}`, password_hash: 'test-only', created_at: new Date() },
    ])
    const [firstUser] = await tx.select({ id: users.internal_id }).from(users).where(eq(users.id, first))
    const store = new MysqlMapRouteStore(tx)
    await store.save(first, '123', '火', route)
    assert.deepEqual(await store.get(first, '123', '火'), route)
    assert.equal(await store.get(first, '123', '水'), null)
    assert.equal(await store.get(second, '123', '火'), null)
    assert.equal(await store.get(first, '124', '火'), null)
    const updated = { ...route, side: '西南' as const, stops: [route.stops[1], waypoint, route.stops[0]] }
    await store.save(first, '123', '火', updated)
    assert.deepEqual(await store.get(first, '123', '火'), updated)
    await tx.delete(users).where(eq(users.id, first))
    assert.deepEqual(await tx.select().from(userMapRoutes).where(eq(userMapRoutes.user_id, firstUser!.id)), [])
    throw rollback
  }), error => error === rollback)
})
