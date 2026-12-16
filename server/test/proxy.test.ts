import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ProxyAgent } from 'undici'
import { AutoProxy } from '../src/social/proxy.js'

test('AutoProxy switches between proxy and direct automatically on transport errors', async t => {
  const auto = new AutoProxy('Twitter', 'http://127.0.0.1:7890', 'TWITTER_PROXY_URL')
  t.after(() => auto.close())
  assert.equal(auto.configured, true)
  assert.equal(auto.currentMode, 'proxy')

  // Simulate Hong Kong: proxy connection fails (ECONNRESET), direct succeeds -> switches to direct.
  const calls: boolean[] = []
  let scenario: 'hk' | 'mainland' = 'hk'
  const mockFetch: typeof fetch = async (_input, init) => {
    const hasProxy = Boolean(init && 'dispatcher' in init && init.dispatcher instanceof ProxyAgent)
    calls.push(hasProxy)
    if (scenario === 'hk' && hasProxy) {
      throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) })
    }
    if (scenario === 'mainland' && !hasProxy) {
      throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect timeout'), { code: 'UND_ERR_CONNECT_TIMEOUT' }) })
    }
    return new Response('ok', { status: 200 })
  }

  const res1 = await auto.fetch(mockFetch, 'https://pbs.twimg.com/media/1.jpg')
  assert.equal(res1.status, 200)
  assert.deepEqual(calls, [true, false])
  assert.equal(auto.currentMode, 'direct')

  // Next request in HK goes direct immediately without hitting proxy first.
  const res2 = await auto.fetch(mockFetch, 'https://pbs.twimg.com/media/2.jpg')
  assert.equal(res2.status, 200)
  assert.deepEqual(calls, [true, false, false])

  // Simulate moving back to Mainland China: direct times out, proxy succeeds -> switches back to proxy.
  scenario = 'mainland'
  const res3 = await auto.fetch(mockFetch, 'https://pbs.twimg.com/media/3.jpg')
  assert.equal(res3.status, 200)
  assert.deepEqual(calls, [true, false, false, false, true])
  assert.equal(auto.currentMode, 'proxy')
})

test('AutoProxy does not retry when caller signal is aborted', async t => {
  const auto = new AutoProxy('Pixiv', 'http://127.0.0.1:7890', 'PIXIV_PROXY_URL')
  t.after(() => auto.close())
  const controller = new AbortController()
  let attempts = 0
  const mockFetch: typeof fetch = async () => {
    attempts++
    controller.abort()
    throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) })
  }

  await assert.rejects(auto.fetch(mockFetch, 'https://app-api.pixiv.net/v1/user/illusts', {}, controller.signal))
  assert.equal(attempts, 1)
})
