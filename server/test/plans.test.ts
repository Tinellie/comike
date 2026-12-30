import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { createApp } from '../src/app.js'
import { tokenHash } from '../src/auth/routes.js'
import type { PlanSharePermission } from '../src/db/schema.js'
import { MemoryAuthStore } from './authFixture.js'
import type {
  HubData,
  PlanBoothItem,
  PlanData,
  PlanItemPatch,
  PlanStore,
  SentShareSummary,
} from '../src/plans/repository.js'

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
    dayLabel: '一日目',
    dayOrder: 1,
    hallGroup: '東1',
    colour: '#ff0000',
    memo: 'memo',
    sort_order,
    enabled: true,
    purchased: false,
    purchasedByUsername: null,
    purchasedByMe: false,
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
  shares: SentShareSummary[] = []
  receivedTokens = new Set<string>()

  async getByUserAndEvent(userId: string, eventId: string, viewerUserId?: string): Promise<PlanData | null> {
    if (!this.plan || userId !== 'owner' || (eventId && this.plan.eventId !== eventId)) return null
    return { ...this.plan, isOwner: viewerUserId === 'owner' }
  }

  async getOrGenerateByUserAndEvent(userId: string, eventId: string): Promise<PlanData | null> {
    return this.getByUserAndEvent(userId, eventId, userId)
  }

  async getByUsernameAndEvent(username: string, eventId: string, viewerUserId?: string): Promise<PlanData | null> {
    if (!this.plan || username !== 'alice' || (eventId && this.plan.eventId !== eventId)) return null
    return { ...this.plan, isOwner: viewerUserId === 'owner' }
  }

  async getByShareToken(shareToken: string, viewerUserId?: string): Promise<PlanData | null> {
    if (!this.plan) return null
    const share = this.shares.find(s => s.token === shareToken)
    if (share) {
      if (!share.active) return null
      const isOwner = viewerUserId === 'owner'
      if (viewerUserId && !isOwner) this.receivedTokens.add(shareToken)
      return {
        ...this.plan,
        shareToken: share.token,
        sharePermission: share.permission,
        shareName: share.name,
        isOwner,
        canEditProgress: isOwner || share.permission === 'progress' || share.permission === 'edit',
        canEditItems: isOwner || share.permission === 'edit',
      }
    }
    if (this.plan.shareToken !== shareToken) return null
    const isOwner = viewerUserId === 'owner'
    if (viewerUserId && !isOwner) this.receivedTokens.add(shareToken)
    return {
      ...this.plan,
      sharePermission: 'read',
      shareName: null,
      isOwner,
      canEditProgress: isOwner,
      canEditItems: isOwner,
    }
  }

  async listHiddenStopKeys(_userId: string, _eventId: string, weekday: string): Promise<string[]> {
    return (this.plan?.items ?? []).filter(i => !i.enabled && i.weekday === weekday).map(i => i.stopKey)
  }

  async generateFromRoute(_userId: string, eventId: string): Promise<PlanData> {
    this.plan = {
      id: 'plan-1',
      eventId,
      shareToken: '0123456789abcdef01234567',
      sharePermission: null,
      shareName: null,
      canEditProgress: true,
      canEditItems: true,
      ownerUsername: 'alice',
      isOwner: true,
      updatedAt: new Date().toISOString(),
      defaultWeekday: '土',
      days: [{ weekday: '土', label: '一日目', order: 1 }],
      items: [makeBooth('b1', 0), makeBooth('b2', 1)],
    }
    return this.plan
  }

  async syncFromRoute(_userId: string, _eventId: string): Promise<PlanData | null> {
    return this.plan
  }

  async updateItem(userId: string, planId: string, boothId: string, patch: PlanItemPatch): Promise<boolean> {
    if (userId !== 'owner' || !this.plan || this.plan.id !== planId) return false
    const target = this.plan.items.find(i => i.id === boothId)
    if (!target) return false
    Object.assign(target, patch)
    if ('purchased' in patch) {
      target.purchasedByMe = Boolean(patch.purchased)
      target.purchasedByUsername = patch.purchased ? 'alice' : null
    }
    return true
  }

  async updateSharedItem(
    shareToken: string,
    boothId: string,
    patch: PlanItemPatch,
    viewerUserId?: string,
  ): Promise<boolean> {
    const share = this.shares.find(s => s.token === shareToken && s.active)
    if (!share || !this.plan || this.plan.id !== share.planId) return false
    if (share.permission === 'read') return false
    if (share.permission === 'progress' && Object.keys(patch).some(k => k !== 'enabled' && k !== 'purchased')) {
      return false
    }
    const target = this.plan.items.find(i => i.id === boothId)
    if (!target) return false
    Object.assign(target, patch)
    if ('purchased' in patch) {
      target.purchasedByMe = Boolean(patch.purchased && viewerUserId === 'owner')
      target.purchasedByUsername = patch.purchased ? (viewerUserId ?? null) : null
    }
    return true
  }

  async bulkSetPurchased(userId: string, planId: string, boothIds: string[], purchased: boolean): Promise<boolean> {
    if (userId !== 'owner' || !this.plan || this.plan.id !== planId) return false
    const idSet = new Set(boothIds)
    for (const item of this.plan.items) {
      if (idSet.has(item.id)) {
        item.purchased = purchased
        item.purchasedByMe = purchased
        item.purchasedByUsername = purchased ? 'alice' : null
      }
    }
    return true
  }

  async bulkSetSharedPurchased(
    shareToken: string,
    boothIds: string[],
    purchased: boolean,
    viewerUserId?: string,
  ): Promise<boolean> {
    const share = this.shares.find(s => s.token === shareToken && s.active)
    if (!share || !this.plan || this.plan.id !== share.planId || share.permission === 'read') return false
    const idSet = new Set(boothIds)
    for (const item of this.plan.items) {
      if (idSet.has(item.id)) {
        item.purchased = purchased
        item.purchasedByMe = Boolean(purchased && viewerUserId === 'owner')
        item.purchasedByUsername = purchased ? (viewerUserId ?? null) : null
      }
    }
    return true
  }

  async reorderItems(userId: string, planId: string, boothIds: string[]): Promise<void> {
    if (userId !== 'owner' || !this.plan || this.plan.id !== planId) throw new Error('forbidden')
    this.reordered = boothIds
    this.plan.items = boothIds.map((id, idx) => ({ ...this.plan!.items.find(i => i.id === id)!, sort_order: idx }))
  }

  async createShare(
    userId: string,
    planId: string,
    name: string,
    permission: PlanSharePermission,
  ): Promise<SentShareSummary> {
    if (userId !== 'owner' || !this.plan || this.plan.id !== planId) throw new Error('forbidden')
    const now = new Date().toISOString()
    const share: SentShareSummary = {
      id: `share-${this.shares.length + 1}`,
      planId,
      eventId: this.plan.eventId,
      eventLabel: 'C109',
      token: 'fedcba9876543210fedcba98',
      name,
      permission,
      active: true,
      createdAt: now,
      updatedAt: now,
    }
    this.shares.push(share)
    return share
  }

  async updateShare(
    userId: string,
    shareId: string,
    patch: { name?: string; permission?: PlanSharePermission; active?: boolean },
  ): Promise<SentShareSummary | null> {
    if (userId !== 'owner') return null
    const share = this.shares.find(s => s.id === shareId)
    if (!share) return null
    Object.assign(share, patch, { updatedAt: new Date().toISOString() })
    return share
  }

  async deleteShare(userId: string, shareId: string): Promise<boolean> {
    if (userId !== 'owner') return false
    const idx = this.shares.findIndex(s => s.id === shareId)
    if (idx < 0) return false
    this.shares.splice(idx, 1)
    return true
  }

  async removeReceivedShare(_userId: string, shareToken: string): Promise<boolean> {
    return this.receivedTokens.delete(shareToken)
  }

  async getHub(userId: string): Promise<HubData> {
    return {
      received: [],
      sent: userId === 'owner' ? this.shares : [],
    }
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
  const unauth = await fetch(`${base}/api/plans/current?eventId=109`)
  assert.equal(unauth.status, 401)

  // Generate plan from route (event-level).
  const genRes = await fetch(`${base}/api/plans/generate`, {
    method: 'POST', headers: ownerHeaders, body: JSON.stringify({ eventId: '109' }),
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

  // Create a managed share link and verify Hub lists it.
  const createShareRes = await fetch(`${base}/api/plans/plan-1/shares`, {
    method: 'POST', headers: ownerHeaders, body: JSON.stringify({ name: '好友协作', permission: 'progress' }),
  })
  assert.equal(createShareRes.status, 201)
  const hubRes = await fetch(`${base}/api/plans/hub`, { headers: ownerHeaders })
  assert.equal(hubRes.status, 200)
  const hubBody = await hubRes.json() as HubData
  assert.equal(hubBody.sent.length, 1)
  assert.equal(hubBody.sent[0]?.name, '好友协作')

  // Reserved user-plan interface works by username + eventId.
  const userPlanRes = await fetch(`${base}/api/plans/users/alice?eventId=109`)
  assert.equal(userPlanRes.status, 200)
  const userPlanBody = await userPlanRes.json() as { plan: PlanData }
  assert.equal(userPlanBody.plan.ownerUsername, 'alice')
})
