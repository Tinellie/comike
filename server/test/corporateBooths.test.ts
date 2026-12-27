import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { tokenHash } from '../src/auth/routes.js'
import type { AuthStore } from '../src/auth/repository.js'
import { parseCorporateDetail, parseCorporateSyllabary } from '../src/corporateBooths/parser.js'
import { CorporateBoothCrawlerService } from '../src/corporateBooths/service.js'
import type { CorporateBoothRecord, CorporateBoothRepository } from '../src/corporateBooths/types.js'
import { LoginRequiredError } from '../src/crawler/parser.js'

function makePng(width = 16, height = 16): Buffer {
  const buf = Buffer.alloc(33)
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buf, 0)
  buf.writeUInt32BE(13, 8)
  buf.write('IHDR', 12, 'ascii')
  buf.writeUInt32BE(width, 16)
  buf.writeUInt32BE(height, 20)
  buf[24] = 8
  buf[25] = 6
  return buf
}

test('parseCorporateSyllabary extracts unique numeric booth IDs and detects login page', () => {
  const html = `
    <a href="/Booth/2402342">AI PikattoAnime</a>
    <a href="/Booth/2401422">アイマリン</a>
    <a href="/Booth/2402342">duplicate</a>
    <a href="/Booth/Syllabary">ignored</a>
    <a href="/Circle/12345">ignored</a>
  `
  assert.deepEqual(
    parseCorporateSyllabary(html, 'https://classic-webcatalog.circle.ms/Booth/Syllabary'),
    ['2402342', '2401422'],
  )
  assert.throws(
    () => parseCorporateSyllabary('<input type="password">', 'https://auth.circle.ms/Login'),
    LoginRequiredError,
  )
  assert.throws(
    () => parseCorporateSyllabary('<div>empty</div>', 'https://classic-webcatalog.circle.ms/Booth/Syllabary'),
    /未在企业五十音列表页/,
  )
})

test('parseCorporateDetail parses booth name, number, description, official link, and image URL', () => {
  const html = `
    <div class="m-media__image"><img src="/Booth/Image/2402342"></div>
    <table class="md-itemtable">
      <tr><th>ブース名</th><td>AI PikattoAnime/ピカットアニメ</td></tr>
      <tr><th>ブース番号</th><td>２３４２</td></tr>
      <tr><th>出展内容</th><td><p>新作描き下ろしイラストグッズ</p><p>ガラガラくじも販売します。</p></td></tr>
      <tr><th>公式リンク</th><td><a href="https://www.pikatto.jp/">https://www.pikatto.jp/</a></td></tr>
    </table>
  `
  const { booth, imageUrl } = parseCorporateDetail(html, '2402342')
  assert.equal(booth.id, '2402342')
  assert.equal(booth.event_id, '240')
  assert.equal(booth.booth_name, 'AI PikattoAnime/ピカットアニメ')
  assert.equal(booth.booth_number, '2342')
  assert.equal(booth.description, '新作描き下ろしイラストグッズ\n\nガラガラくじも販売します。')
  assert.equal(booth.official_url, 'https://www.pikatto.jp/')
  assert.equal(imageUrl, 'https://classic-webcatalog.circle.ms/Booth/Image/2402342')
})

function fakeAuthStore(): AuthStore {
  const adminToken = 'c'.repeat(64)
  const userToken = 'd'.repeat(64)
  const users = new Map([
    [tokenHash(adminToken), { id: 1, username: 'admin', isAdmin: true }],
    [tokenHash(userToken), { id: 2, username: 'member', isAdmin: false }],
  ])
  return {
    async sessionUser(hash) { return users.get(hash) ?? null },
    async findUser() { return null },
    async listUsers() { return [] },
    async createUser() { throw new Error('unused') },
    async createSession() {},
    async deleteSession() {},
    async countRegistrationsByIp() { return 0 },
    async setAdmin() { return null },
  } as unknown as AuthStore
}

test('corporate booths API enforces auth, crawls list/details/images, and auto-updates repository', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'comike-corporate-booths-'))
  const mediaRoot = join(dir, 'media')
  const stateDir = join(dir, 'state')
  await mkdir(stateDir, { recursive: true })
  await writeFile(
    join(stateDir, 'corporate-auth.json'),
    JSON.stringify({ cookies: [{ name: 'corp_session', value: 'ok', domain: '.circle.ms' }] }),
    'utf8',
  )

  const stored = new Map<string, CorporateBoothRecord>()
  const favs = new Map<string, { colour: string | null; memo: string }>()
  let syncCalls = 0
  const repo: CorporateBoothRepository = {
    async list(eventId) {
      const all = [...stored.values()]
      return eventId ? all.filter(r => r.event_id === eventId) : all
    },
    async findById(id) {
      return stored.get(id) ?? [...stored.values()].find(b => b.booth_number === id) ?? null
    },
    async syncAll(rows) {
      syncCalls++
      stored.clear()
      for (const r of rows) stored.set(r.id, r)
      return rows.length
    },
    async listFavorites(userId) {
      const prefix = `${userId}:`
      return [...favs.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, v]) => {
          const boothId = k.slice(prefix.length)
          return {
            boothId,
            boothNumber: stored.get(boothId)?.booth_number ?? null,
            colour: v.colour,
            memo: v.memo,
          }
        })
    },
    async getFavorite(id, userId) {
      const resolvedId = stored.get(id)?.id ?? [...stored.values()].find(b => b.booth_number === id)?.id ?? id
      return favs.get(`${userId}:${resolvedId}`) ?? null
    },
    async editFavorite(id, userId, patch) {
      const resolvedId = stored.get(id)?.id ?? [...stored.values()].find(b => b.booth_number === id)?.id ?? id
      const key = `${userId}:${resolvedId}`
      const prev = favs.get(key) ?? { colour: null, memo: '' }
      const next = {
        colour: patch.colour !== undefined ? patch.colour : prev.colour,
        memo: patch.memo !== undefined ? patch.memo : prev.memo,
      }
      favs.set(key, next)
      return { boothId: resolvedId, ...next }
    },
  }

  const fakeFetch: typeof fetch = async input => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith('/Booth/Syllabary')) {
      return new Response('<a href="/Booth/2402342">AI PikattoAnime</a>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })
    }
    if (url.endsWith('/Booth/2402342')) {
      return new Response(`
        <img src="/Booth/Image/2402342">
        <table class="md-itemtable">
          <tr><th>ブース名</th><td>AI PikattoAnime</td></tr>
          <tr><th>ブース番号</th><td>2342</td></tr>
          <tr><th>出展内容</th><td>グッズ販売</td></tr>
          <tr><th>公式リンク</th><td><a href="https://www.pikatto.jp/">https://www.pikatto.jp/</a></td></tr>
        </table>
      `, { status: 200, headers: { 'Content-Type': 'text/html' } })
    }
    if (url.endsWith('/Booth/Image/2402342')) {
      return new Response(new Uint8Array(makePng(32, 32)), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      })
    }
    return new Response('Not Found', { status: 404 })
  }

  const service = new CorporateBoothCrawlerService(repo, mediaRoot, stateDir, { fetchImpl: fakeFetch })
  const app = createApp({
    checkDatabase: async () => {},
    authStore: fakeAuthStore(),
    corporateBooths: service,
  })
  const server = app.listen(0)
  t.after(async () => {
    await service.close()
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(dir, { recursive: true, force: true })
  })

  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const adminCookie = `comike_session=${'c'.repeat(64)}`
  const userCookie = `comike_session=${'d'.repeat(64)}`

  // Public list allowed, admin endpoints protected
  assert.equal((await fetch(`${base}/api/corporate-booths`)).status, 200)
  assert.equal((await fetch(`${base}/api/corporate-booths/status`)).status, 401)
  assert.equal((await fetch(`${base}/api/corporate-booths/status`, { headers: { Cookie: userCookie } })).status, 403)
  assert.equal((await fetch(`${base}/api/corporate-booths/crawl`, {
    method: 'POST',
    headers: { Cookie: userCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ useSavedSession: true }),
  })).status, 403)

  // Start crawl
  const startRes = await fetch(`${base}/api/corporate-booths/crawl`, {
    method: 'POST',
    headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ useSavedSession: true }),
  })
  assert.equal(startRes.status, 202)

  // Poll until completed
  let statusJson: { status: string; error: string | null; storedCount: number } | undefined
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    statusJson = await (await fetch(`${base}/api/corporate-booths/status`, { headers: { Cookie: adminCookie } })).json()
    if (statusJson?.status === 'completed' || statusJson?.status === 'failed') break
    await delay(50)
  }
  assert.equal(statusJson?.status, 'completed', `Expected completed, got ${statusJson?.status}: ${statusJson?.error}`)
  assert.equal(syncCalls, 1)
  assert.equal(statusJson?.storedCount, 1)

  // List returns synced row (and filters by eventId when provided)
  const listJson = await (await fetch(`${base}/api/corporate-booths`)).json() as { booths: CorporateBoothRecord[] }
  assert.equal(listJson.booths.length, 1)
  assert.equal(listJson.booths[0]!.event_id, '240')
  assert.equal(listJson.booths[0]!.booth_name, 'AI PikattoAnime')
  assert.equal(listJson.booths[0]!.booth_number, '2342')
  assert.equal(listJson.booths[0]!.description, 'グッズ販売')
  assert.equal(listJson.booths[0]!.official_url, 'https://www.pikatto.jp/')
  assert.equal(listJson.booths[0]!.image, '2402342.png')
  assert.equal(((await (await fetch(`${base}/api/corporate-booths?eventId=240`)).json()) as { booths: CorporateBoothRecord[] }).booths.length, 1)
  assert.equal(((await (await fetch(`${base}/api/corporate-booths?eventId=999`)).json()) as { booths: CorporateBoothRecord[] }).booths.length, 0)

  // Single booth detail endpoint
  const detailRes = await fetch(`${base}/api/corporate-booths/2402342`)
  assert.equal(detailRes.status, 200)
  const detailJson = await detailRes.json() as CorporateBoothRecord
  assert.equal(detailJson.booth_name, 'AI PikattoAnime')
  assert.equal((await fetch(`${base}/api/corporate-booths/9999999`)).status, 404)

  // Image served publicly and traversal rejected
  const imgRes = await fetch(`${base}/api/corporate-booths/images/2402342.png`)
  assert.equal(imgRes.status, 200)
  assert.deepEqual(Buffer.from(await imgRes.arrayBuffer()), makePng(32, 32))
  assert.equal((await fetch(`${base}/api/corporate-booths/images/..%2Ffoo.png`)).status, 400)

  // Favorites endpoints require authentication
  assert.equal((await fetch(`${base}/api/corporate-booths/favorites`)).status, 401)
  assert.equal((await fetch(`${base}/api/corporate-booths/2402342/favorite`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ colour: '#FF0000' }),
  })).status, 401)

  // Regular user can validate, save, list, and read back favorite colour & memo
  assert.equal((await fetch(`${base}/api/corporate-booths/2402342/favorite`, {
    method: 'PATCH',
    headers: { Cookie: userCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ colour: 'red' }),
  })).status, 400)

  const patchRes = await fetch(`${base}/api/corporate-booths/2402342/favorite`, {
    method: 'PATCH',
    headers: { Cookie: userCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ colour: '#FF5500', memo: '必买限定' }),
  })
  assert.equal(patchRes.status, 200)
  assert.deepEqual(await patchRes.json(), { boothId: '2402342', colour: '#FF5500', memo: '必买限定' })

  const favListRes = await fetch(`${base}/api/corporate-booths/favorites`, { headers: { Cookie: userCookie } })
  assert.equal(favListRes.status, 200)
  assert.deepEqual(await favListRes.json(), {
    favorites: [{ boothId: '2402342', boothNumber: '2342', colour: '#FF5500', memo: '必买限定' }],
  })

  const authedDetailRes = await fetch(`${base}/api/corporate-booths/2402342`, { headers: { Cookie: userCookie } })
  assert.equal(authedDetailRes.status, 200)
  const authedDetail = await authedDetailRes.json() as CorporateBoothRecord & { colour: string | null; memo: string }
  assert.equal(authedDetail.colour, '#FF5500')
  assert.equal(authedDetail.memo, '必买限定')
})
