import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import type { Browser, BrowserContextOptions } from 'playwright'
import { createApp } from '../src/app.js'
import { tokenHash } from '../src/auth/routes.js'
import type { AuthStore } from '../src/auth/repository.js'
import { CorporateMapService } from '../src/corporateMap/service.js'
import {
  assembleManifest,
  buildTileUrl,
  discoverAndFetchGrid,
  extractCssBackgroundUrl,
  inferAxisOrder,
  parseBoothPositions,
  parseImageDimensions,
  parseTileUrl,
} from '../src/corporateMap/tiles.js'

const SAMPLE_SAS_URL = 'https://webcatpublicj07.blob.core.windows.net/c109map-tiles/30/booth-c1/1-0.png?sv=2016-05-31&sr=c&sig=1ssqNDKfJtJed8shV96mHWk0dv597EmhF94OTK2EgHQ%3D&se=2026-12-23T04%3A30%3A59Z&sp=r'

function makePng(width: number, height: number): Buffer {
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

test('extractCssBackgroundUrl and parseTileUrl handle exact Circle.ms Azure Blob SAS tile URLs', () => {
  const css = `url("${SAMPLE_SAS_URL}")`
  assert.equal(extractCssBackgroundUrl(css), SAMPLE_SAS_URL)
  assert.equal(extractCssBackgroundUrl(`url('${SAMPLE_SAS_URL}')`), SAMPLE_SAS_URL)
  assert.equal(extractCssBackgroundUrl(`url(${SAMPLE_SAS_URL})`), SAMPLE_SAS_URL)
  assert.equal(extractCssBackgroundUrl('none'), null)

  const parsed = parseTileUrl(css)
  assert.ok(parsed)
  assert.equal(parsed.origin, 'https://webcatpublicj07.blob.core.windows.net')
  assert.equal(parsed.container, 'c109map-tiles')
  assert.equal(parsed.edition, 'c109')
  assert.equal(parsed.zoom, 30)
  assert.equal(parsed.mapSlug, 'booth-c1')
  assert.equal(parsed.coordA, 1)
  assert.equal(parsed.coordB, 0)
  assert.equal(parsed.ext, 'png')
  assert.equal(parsed.isContainerSas, true)

  const built = buildTileUrl(parsed, 100, 2, 3)
  assert.match(built, /^https:\/\/webcatpublicj07\.blob\.core\.windows\.net\/c109map-tiles\/100\/booth-c1\/2-3\.png\?sv=/)

  assert.equal(parseTileUrl('https://evil.example/c109map-tiles/30/booth-c1/0-0.png'), null)
  assert.equal(parseTileUrl('http://webcatpublicj07.blob.core.windows.net/c109map-tiles/30/booth-c1/0-0.png'), null)
  assert.equal(parseTileUrl('https://webcatpublicj07.blob.core.windows.net/not-a-tile.html'), null)
})

test('inferAxisOrder distinguishes col-row and row-col tile coordinate orders', () => {
  assert.equal(inferAxisOrder([
    { coordA: 0, coordB: 0, left: 0, top: 0 },
    { coordA: 1, coordB: 0, left: 256, top: 0 },
    { coordA: 0, coordB: 1, left: 0, top: 256 },
  ]), 'col-row')

  assert.equal(inferAxisOrder([
    { coordA: 0, coordB: 0, left: 0, top: 0 },
    { coordA: 1, coordB: 0, left: 0, top: 256 },
    { coordA: 0, coordB: 1, left: 256, top: 0 },
  ]), 'row-col')
})

test('parseBoothPositions filters by scale and area and deduplicates by id', () => {
  const payload = {
    boothList: [
      { Id: 2402511, X1: 1080, Y1: 570, X2: 1140, Y2: 720, Scale: 30, Number: 2511, AreaName: 'c1', Label: true },
      { Id: 2402511, X1: 4320, Y1: 2280, X2: 4560, Y2: 2880, Scale: 120, Number: 2511, AreaName: 'c1', Label: true },
      { Id: 2400111, X1: 3840, Y1: 5880, X2: 3960, Y2: 6000, Scale: 120, Number: 111, AreaName: 'c1', Label: true },
      { Id: 2400111, X1: 3840, Y1: 5880, X2: 3960, Y2: 6000, Scale: 120, Number: 111, AreaName: 'c1', Label: true },
      { Id: 9999999, X1: 10, Y1: 10, X2: 50, Y2: 50, Scale: 120, Number: 999, AreaName: 'w1', Label: true },
    ],
  }
  const booths = parseBoothPositions(payload, 120, 'c1')
  assert.deepEqual(booths, [
    { id: '2402511', label: '2511', x: 4320, y: 2280, width: 240, height: 600, areaName: 'c1' },
    { id: '2400111', label: '111', x: 3840, y: 5880, width: 120, height: 120, areaName: 'c1' },
  ])
})

test('parseImageDimensions parses PNG dimensions and rejects HTML responses', () => {
  assert.deepEqual(parseImageDimensions(makePng(512, 512)), { width: 512, height: 512, ext: 'png' })
  assert.deepEqual(parseImageDimensions(makePng(180, 320)), { width: 180, height: 320, ext: 'png' })
  assert.throws(() => parseImageDimensions(Buffer.from('<html>login</html>')), /不是有效/)
})

test('discoverAndFetchGrid probes highest zoom (120%), downloads overlay layer, and assembles manifest with 512 stride', async () => {
  const template = parseTileUrl(SAMPLE_SAS_URL)!
  const available = new Map<string, Buffer>([
    ['120/booth-c1/0-0.png', makePng(513, 513)],
    ['120/booth-c1/1-0.png', makePng(513, 513)],
    ['120/booth-c1/0-1.png', makePng(513, 513)],
    ['120/booth-c1/1-1.png', makePng(513, 513)],
    ['120/overlay-booth-c1/0-0.png', makePng(513, 513)],
    ['120/overlay-booth-c1/1-0.png', makePng(513, 513)],
    ['30/booth-c1/0-0.png', makePng(513, 513)],
  ])

  const fakeFetch: typeof fetch = async input => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const match = /\/(\d+)\/([^/]+)\/(\d+-\d+\.png)$/.exec(url.pathname)
    const body = match ? available.get(`${match[1]}/${match[2]}/${match[3]}`) : undefined
    if (!body) return new Response('Not Found', { status: 404 })
    return new Response(new Uint8Array(body), { status: 200, headers: { 'Content-Type': 'image/png' } })
  }

  const highest = await discoverAndFetchGrid({
    template,
    axisOrder: 'col-row',
    zoomMode: 'highest',
    fetchImpl: fakeFetch,
    signal: new AbortController().signal,
  })
  assert.equal(highest.zoom, 120)
  assert.deepEqual(highest.availableZooms, [120, 30])
  assert.equal(highest.cols, 2)
  assert.equal(highest.rows, 2)
  assert.equal(highest.tiles.length, 4)

  const manifest = assembleManifest({
    mapId: 'c1',
    sourceUrl: 'https://classic-webcatalog.circle.ms/Map/Booth/c1',
    edition: template.edition,
    zoom: highest.zoom,
    availableZooms: highest.availableZooms,
    tiles: highest.tiles,
    contentWidth: 1000,
    contentHeight: 980,
    crawledAt: '2026-12-23T04:00:00.000Z',
  })
  assert.equal(manifest.tileWidth, 513)
  assert.equal(manifest.tileHeight, 513)
  assert.equal(manifest.tileStepX, 512)
  assert.equal(manifest.tileStepY, 512)
  assert.equal(manifest.totalWidth, 1000)
  assert.equal(manifest.totalHeight, 980)
  assert.equal(manifest.hasOverlay, true)
  assert.equal(manifest.tileCount, 4)
  assert.deepEqual(manifest.tiles.map(t => [t.file, t.overlayFile, t.x, t.y]), [
    ['0-0.png', 'overlay-0-0.png', 0, 0],
    ['1-0.png', 'overlay-1-0.png', 512, 0],
    ['0-1.png', undefined, 0, 512],
    ['1-1.png', undefined, 512, 512],
  ])

  const pageOnly = await discoverAndFetchGrid({
    template,
    axisOrder: 'col-row',
    zoomMode: 'page',
    fetchImpl: fakeFetch,
    signal: new AbortController().signal,
  })
  assert.equal(pageOnly.zoom, 30)
  assert.equal(pageOnly.tiles.length, 1)
})

function fakeAuthStore(): AuthStore {
  const adminToken = 'a'.repeat(64)
  const userToken = 'b'.repeat(64)
  const users = new Map([
    [tokenHash(adminToken), { id: 1, username: 'admin', isAdmin: true }],
    [tokenHash(userToken), { id: 2, username: 'member', isAdmin: false }],
  ])
  return {
    async sessionUser(hash) {
      return users.get(hash) ?? null
    },
    async findUser() { return null },
    async listUsers() { return [] },
    async createUser() { throw new Error('unused') },
    async createSession() {},
    async deleteSession() {},
    async countRegistrationsByIp() { return 0 },
    async setAdmin() { return null },
  } as unknown as AuthStore
}

test('corporate map API enforces admin auth, logs in via Playwright, saves tiles, rejects traversal, and reuses session', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'comike-corporate-map-'))
  const mediaRoot = join(dir, 'media')
  const stateDir = join(dir, 'state')
  const browsers: Browser[] = []
  let tileRequests = 0

  const tiles = new Map<string, Buffer>([
    ['30/booth-c1/0-0.png', makePng(256, 256)],
    ['30/booth-c1/1-0.png', makePng(128, 256)],
    ['30/booth-c1/0-1.png', makePng(256, 128)],
    ['30/booth-c1/1-1.png', makePng(128, 128)],
    ['30/overlay-booth-c1/0-0.png', makePng(256, 256)],
  ])

  const fakeFetch: typeof fetch = async input => {
    tileRequests++
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const match = /\/(\d+)\/([^/]+)\/(\d+-\d+\.png)$/.exec(url.pathname)
    const body = match ? tiles.get(`${match[1]}/${match[2]}/${match[3]}`) : undefined
    if (!body) return new Response('Not Found', { status: 404 })
    return new Response(new Uint8Array(body), { status: 200, headers: { 'Content-Type': 'image/png' } })
  }

  function createFakeBrowser(): Browser {
    const fake: Partial<Browser> = {
      async close() {},
      async newContext(options?: BrowserContextOptions) {
        let authenticated = false
        if (typeof options?.storageState === 'string') {
          try {
            const state = await readFile(options.storageState, 'utf8')
            if (state.includes('corp_session')) authenticated = true
          } catch {
            authenticated = false
          }
        }
        let currentUrl = 'about:blank'
        let filledUser = ''
        let filledPass = ''

        const context = {
          async route() {},
          async cookies() {
            return authenticated ? [{ name: 'corp_session', value: 'ok' }] : []
          },
          async storageState({ path }: { path?: string } = {}) {
            const payload = { cookies: authenticated ? [{ name: 'corp_session', value: 'ok' }] : [], origins: [] }
            if (path) await writeFile(path, JSON.stringify(payload), 'utf8')
            return payload
          },
          async newPage() {
            const page = {
              on() {},
              async goto(url: string) {
                currentUrl = authenticated
                  ? url
                  : 'https://classic-webcatalog.circle.ms/Account/Login'
                return { status: () => 200, ok: () => true }
              },
              url() {
                return currentUrl
              },
              async content() {
                if (!authenticated) {
                  return '<form id="login"><input name="Username" type="text"><input name="Password" type="password"><button type="submit">Login</button></form>'
                }
                return '<div id="boothmap-container"><div class="boothmap-viewport"></div></div>'
              },
              async waitForLoadState() {},
              locator(selector: string) {
                const isPassword = selector.includes('password')
                const isSubmit = selector.includes('submit') || selector.includes('button')
                const isUsername = selector.includes('Username') || selector.includes('text')
                const item = {
                  first() { return item },
                  async count() {
                    if (isSubmit || isPassword || isUsername || selector.includes('boothmap-viewport')) return 1
                    return 0
                  },
                  async isVisible() { return true },
                  async fill(value: string) {
                    if (isPassword) filledPass = value
                    else if (isUsername) filledUser = value
                  },
                  async click() {
                    if (isSubmit && filledUser && filledPass) {
                      authenticated = true
                      currentUrl = 'https://classic-webcatalog.circle.ms/Map/Booth/c1'
                    }
                  },
                  async press(key: string) {
                    if (key === 'Enter' && filledUser && filledPass) {
                      authenticated = true
                      currentUrl = 'https://classic-webcatalog.circle.ms/Map/Booth/c1'
                    }
                  },
                  async waitFor() {},
                }
                return item
              },
              async evaluate() {
                return {
                  items: [
                    {
                      bg: `url("${SAMPLE_SAS_URL.replace('1-0.png', '0-0.png')}")`,
                      left: 0,
                      top: 0,
                      width: 256,
                      height: 256,
                    },
                    {
                      bg: `url("${SAMPLE_SAS_URL}")`,
                      left: 256,
                      top: 0,
                      width: 128,
                      height: 256,
                    },
                  ],
                  booths: [
                    { id: '2402511', label: '2511', x: 100, y: 50, width: 60, height: 150 },
                  ],
                  hintWidth: 384,
                  hintHeight: 384,
                }
              },
            }
            return page
          },
        }
        return context as unknown as Awaited<ReturnType<Browser['newContext']>>
      },
    }
    return fake as Browser
  }

  async function launchBrowser() {
    const browser = createFakeBrowser()
    browsers.push(browser)
    return browser
  }

  const service = new CorporateMapService(mediaRoot, stateDir, { launchBrowser, fetchImpl: fakeFetch })
  const app = createApp({
    checkDatabase: async () => {},
    authStore: fakeAuthStore(),
    corporateMap: service,
  })
  const server = app.listen(0)
  t.after(async () => {
    await service.close()
    await Promise.all(browsers.map(b => b.close()))
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(dir, { recursive: true, force: true })
  })

  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const adminCookie = `comike_session=${'a'.repeat(64)}`
  const userCookie = `comike_session=${'b'.repeat(64)}`

  // Auth enforcement
  assert.equal((await fetch(`${base}/api/corporate-map/status`)).status, 401)
  assert.equal((await fetch(`${base}/api/corporate-map/status`, { headers: { Cookie: userCookie } })).status, 403)
  assert.equal((await fetch(`${base}/api/corporate-map/crawl`, {
    method: 'POST',
    headers: { Cookie: userCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'a', password: 'b' }),
  })).status, 403)

  // Validation error when missing credentials
  assert.equal((await fetch(`${base}/api/corporate-map/crawl`, {
    method: 'POST',
    headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })).status, 400)

  // Start crawl with account/password
  const startRes = await fetch(`${base}/api/corporate-map/crawl`, {
    method: 'POST',
    headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin-user', password: 'secret-password', zoomMode: 'highest' }),
  })
  assert.equal(startRes.status, 202)

  // Poll until completed
  let statusJson: { status: string; hasSavedSession: boolean; hasManifest: boolean; error: string | null } | undefined
  const deadline = Date.now() + 25_000
  while (Date.now() < deadline) {
    const res = await fetch(`${base}/api/corporate-map/status`, { headers: { Cookie: adminCookie } })
    assert.equal(res.status, 200)
    statusJson = await res.json()
    if (statusJson?.status === 'completed' || statusJson?.status === 'failed') break
    await delay(100)
  }
  assert.equal(statusJson?.status, 'completed', `Expected completed, got ${statusJson?.status}: ${statusJson?.error}`)
  assert.equal(statusJson?.hasSavedSession, true)
  assert.equal(statusJson?.hasManifest, true)
  assert.ok(tileRequests > 0)

  // Manifest endpoint
  const manifestRes = await fetch(`${base}/api/corporate-map/manifest`, { headers: { Cookie: adminCookie } })
  assert.equal(manifestRes.status, 200)
  const manifest = await manifestRes.json()
  assert.equal(manifest.tileCount, 4)
  assert.equal(manifest.boothCount, 1)
  assert.equal(manifest.booths[0].id, '2402511')
  assert.equal(manifest.booths[0].label, '2511')
  assert.equal(manifest.totalWidth, 384)
  assert.equal(manifest.totalHeight, 384)
  assert.equal(manifest.edition, 'c109')

  // Tile and overlay serving
  const tileRes = await fetch(`${base}/api/corporate-map/tiles/0-0.png`, { headers: { Cookie: adminCookie } })
  assert.equal(tileRes.status, 200)
  assert.deepEqual(Buffer.from(await tileRes.arrayBuffer()), makePng(256, 256))
  const overlayRes = await fetch(`${base}/api/corporate-map/tiles/overlay-0-0.png`, { headers: { Cookie: adminCookie } })
  assert.equal(overlayRes.status, 200)
  assert.deepEqual(Buffer.from(await overlayRes.arrayBuffer()), makePng(256, 256))

  // Path traversal rejected
  assert.equal((await fetch(`${base}/api/corporate-map/tiles/..%2Fmanifest.json`, {
    headers: { Cookie: adminCookie },
  })).status, 400)
  assert.equal((await fetch(`${base}/api/corporate-map/tiles/manifest.json`, {
    headers: { Cookie: adminCookie },
  })).status, 400)

  // Session file exists and never stores password
  const sessionText = await readFile(join(stateDir, 'corporate-auth.json'), 'utf8')
  assert.equal(sessionText.includes('secret-password'), false)

  // Reuse saved session without credentials
  const reuseRes = await fetch(`${base}/api/corporate-map/crawl`, {
    method: 'POST',
    headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ useSavedSession: true, zoomMode: 'page' }),
  })
  assert.equal(reuseRes.status, 202)
  while (Date.now() < deadline + 15_000) {
    const res = await fetch(`${base}/api/corporate-map/status`, { headers: { Cookie: adminCookie } })
    statusJson = await res.json()
    if (statusJson?.status === 'completed' || statusJson?.status === 'failed') break
    await delay(100)
  }
  assert.equal(statusJson?.status, 'completed')
})
