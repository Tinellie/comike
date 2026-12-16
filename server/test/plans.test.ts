import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { tokenHash } from '../src/auth/routes.js'
import { MemoryAuthStore } from './authFixture.js'
import type { PlanBoothItem, PlanData, PlanItemPatch, PlanStore } from '../src/plans/repository.js'

function makeBooth(id: string, sort_order: number): PlanBoothItem {
  return {
    id,
    event_id: '109',
    comiket: 109,
    circle_name: `Circle ${id}`,
    author_name: `Author ${id}`,
    weekday: '土',
    hall: '東',
    island_code: 'ア',
    booth_number: '01',
    booth_suffix: 'a',
    genre: 'オリジナル',
    genre_code: '100',
    circle_id: `c-${id}`,
    pixiv_id: null,
    twitter_id: `tw_${id}`,
    tags: null,
    images: [],
    imageUrls: [],
    dayLabel: '一日目（土）',
    dayOrder: 1,
    hallGroup: '東1',
    colour: '#ff0000',
    memo: 'memo',
    sort_order,
    enabled: true,
    budget: null,
    buy_new: false,
    buy_old: false,
    buy_old_count: 1,
    buy_set: false,
    buy_other: false,
    buy_other_text: '',
    stopKey: JSON.stringify(['東1', 'ア', '01', 'a']),
  }
}

class MemoryPlanStore implements PlanStore {
  plan: PlanData | null = null
  reordered: string[] = []

  async getByUserAndDay(userId: string, eventId: string, weekday: string, viewerUserId?: string): Promise<PlanData | null> {
    if (!this.plan || userId !== 'owner' || this.plan.eventId !== eventId || this.plan.weekday !== weekday) return null
    return { ...this.plan, isOwner: viewerUserId === 'owner' }
  }

  async getByUsernameAndDay(username: string, eventId: string, weekday: string, viewerUserId?: string): Promise<PlanData | null> {
    if (!this.plan || username !== 'alice' || this.plan.eventId !== eventId || this.plan.weekday !== weekday) return null
    return { ...this.plan, isOwner: viewerUserId === 'owner' }
  }

  async getByShareToken(shareToken: string, viewerUserId?: string): Promise<PlanData | null> {
    if (!this.plan || this.plan.shareToken !== shareToken) return null
    return { ...this.plan, isOwner: viewerUserId === 'owner' }
  }

  async listHiddenStopKeys(): Promise<string[]> {
    return (this.plan?.items ?? []).filter(i => !i.enabled).map(i => i.stopKey)
  }

  async generateFromRoute(_userId: string, eventId: string, weekday: string): Promise<PlanData> {
    this.plan = {
      id: 'plan-1',
      eventId,
      weekday,
      shareToken: '0123456789abcdef01234567',
      ownerUsername: 'alice',
      isOwner: true,
      updatedAt: new Date().toISOString(),
      items: [makeBooth('b1', 0), makeBooth('b2', 1)],
    }
    return this.plan
  }

  async updateItem(userId: string, planId: string, boothId: string, patch: PlanItemPatch): Promise<boolean> {
    if (userId !== 'owner' || !this.plan || this.plan.id !== planId) return false
    const target = this.plan.items.find(i => i.id === boothId)
    if (!target) return false
    Object.assign(target, patch)
    return true
  }

  async reorderItems(userId: string, planId: string, boothIds: string[]): Promise<void> {
    if (userId !== 'owner' || !this.plan || this.plan.id !== planId) throw new Error('forbidden')
    this.reordered = boothIds
    this.plan.items = boothIds.map((id, idx) => ({ ...this.plan!.items.find(i => i.id === id)!, sort_order: idx }))
  }
}

test('Plan API generates, updates, reorders, shares, and exposes hidden stops', async t => {
  const authStore = new MemoryAuthStore()
  const owner = { id: 'owner', username: 'alice', isAdmin: false }
  const token = 'a'.repeat(64)
  authStore.users.set(owner.username, { ...owner, passwordHash: '' })
  authStore.sessions.set(tokenHash(token), { userId: owner.id, expiresAt: new Date(Date.now() + 60_000) })

  const planStore = new MemoryPlanStore()
  const app = createApp({ checkDatabase: async () => {}, authStore, planStore })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const ownerHeaders = { Cookie: `comike_session=${token}`, Origin: base, 'Content-Type': 'application/json' }

  // Unauthenticated access to personal plan is rejected.
  const unauth = await fetch(`${base}/api/plans/current?eventId=109&weekday=%E5%9C%9F`)
  assert.equal(unauth.status, 401)

  // Generate plan from route.
  const genRes = await fetch(`${base}/api/plans/generate`, {
    method: 'POST', headers: ownerHeaders, body: JSON.stringify({ eventId: '109', weekday: '土' }),
  })
  assert.equal(genRes.status, 200)
  const genBody = await genRes.json() as { plan: PlanData }
  assert.equal(genBody.plan.items.length, 2)
  assert.equal(genBody.plan.isOwner, true)

  // Update item (budget, 4 checkboxes, disable item).
  const patchRes = await fetch(`${base}/api/plans/plan-1/items/b1`, {
    method: 'PATCH',
    headers: ownerHeaders,
    body: JSON.stringify({ enabled: false, budget: 3500, buy_new: true, buy_old: true, buy_old_count: 3, buy_set: true, buy_other: true, buy_other_text: '挂画' }),
  })
  assert.equal(patchRes.status, 204)

  // Hidden stops endpoint returns disabled booth stopKey.
  const hiddenRes = await fetch(`${base}/api/plans/hidden-stops?eventId=109&weekday=%E5%9C%9F`, { headers: ownerHeaders })
  assert.equal(hiddenRes.status, 200)
  const hiddenBody = await hiddenRes.json() as { hiddenStopKeys: string[] }
  assert.equal(hiddenBody.hiddenStopKeys.length, 1)

  // Reorder items.
  const orderRes = await fetch(`${base}/api/plans/plan-1/order`, {
    method: 'PUT', headers: ownerHeaders, body: JSON.stringify({ boothIds: ['b2', 'b1'] }),
  })
  assert.equal(orderRes.status, 204)
  assert.deepEqual(planStore.reordered, ['b2', 'b1'])

  // Public share link works without login and marks isOwner = false.
  const shareRes = await fetch(`${base}/api/plans/share/${genBody.plan.shareToken}`)
  assert.equal(shareRes.status, 200)
  const shareBody = await shareRes.json() as { plan: PlanData }
  assert.equal(shareBody.plan.isOwner, false)
  assert.deepEqual(shareBody.plan.items.map(i => i.id), ['b2', 'b1'])
  assert.equal(shareBody.plan.items[1]?.budget, 3500)

  // Reserved user-plan interface works by username.
  const userPlanRes = await fetch(`${base}/api/plans/users/alice?eventId=109&weekday=%E5%9C%9F`)
  assert.equal(userPlanRes.status, 200)
  const userPlanBody = await userPlanRes.json() as { plan: PlanData }
  assert.equal(userPlanBody.plan.ownerUsername, 'alice')
})
