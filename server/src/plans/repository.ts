import { randomBytes, randomUUID } from 'node:crypto'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { db } from '../db/index.js'
import { booths, circles, userFavorites, userMapRoutes, userPlanItems, userPlans, users } from '../db/schema.js'
import type { SavedRoute } from '../db/schema.js'
import { eventDays, hallGroup } from '../booths/catalog.js'
import type { HallGroup } from '../booths/catalog.js'
import { boothImageNames } from '../booths/images.js'

type Database = NonNullable<typeof db>
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]

function database() {
  if (!db) throw new Error('DATABASE_URL is not configured')
  return db
}

export interface PlanItemPatch {
  enabled?: boolean
  purchased?: boolean
  budget?: number | null
  buy_new?: boolean
  buy_old?: boolean
  buy_old_count?: number
  buy_set?: boolean
  buy_other?: boolean
  buy_other_text?: string
}

export interface PlanBoothItem {
  id: string
  event_id: string
  comiket: number
  circle_name: string
  author_name: string | null
  weekday: string
  hall: string
  island_code: string
  booth_number: string
  booth_suffix: string | null
  genre: string | null
  genre_code: string | null
  circle_id: string
  pixiv_id: string | null
  twitter_id: string | null
  tags: string | null
  images: string[]
  imageUrls: string[]
  dayLabel: string
  dayOrder: number
  hallGroup: string
  colour: string | null
  memo: string | null
  sort_order: number
  enabled: boolean
  purchased: boolean
  budget: number | null
  buy_new: boolean
  buy_old: boolean
  buy_old_count: number
  buy_set: boolean
  buy_other: boolean
  buy_other_text: string
  stopKey: string
}

export interface PlanData {
  id: string
  eventId: string
  weekday: string
  shareToken: string
  ownerUsername: string
  isOwner: boolean
  updatedAt: string
  items: PlanBoothItem[]
}

export class PlanError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function stopKeyOf(group: string, island: string, number: string, suffix: string | null | undefined): string {
  const normSuffix = suffix === 'a' || suffix === 'b' ? suffix : 'ab'
  return JSON.stringify([group, island.normalize('NFKC'), number.padStart(2, '0'), normSuffix])
}

export class MysqlPlanRepository {
  private readonly loadGroups: () => Promise<HallGroup[]>
  private readonly connection: Pick<Database, 'select' | 'selectDistinct' | 'transaction'> | undefined

  constructor(loadGroups: () => Promise<HallGroup[]>, connection?: Pick<Database, 'select' | 'selectDistinct' | 'transaction'>) {
    this.loadGroups = loadGroups
    this.connection = connection
  }

  private get database() { return this.connection ?? database() }

  private async hydratePlan(
    plan: { id: string; user_id: number; event_id: string; weekday: string; share_token: string; updated_at: Date },
    owner: { id: string; username: string },
    viewerUserId?: string,
    tx?: Transaction,
  ): Promise<PlanData> {
    const conn = tx ?? this.database
    const [groups, dayRows, rows] = await Promise.all([
      this.loadGroups(),
      conn.selectDistinct({ weekday: booths.weekday }).from(booths).where(eq(booths.event_id, plan.event_id)),
      conn.select({
        id: booths.id,
        event_id: booths.event_id,
        comiket: booths.comiket,
        circle_name: circles.circle_name,
        author_name: circles.author_name,
        weekday: booths.weekday,
        hall: booths.hall,
        island_code: booths.island_code,
        booth_number: booths.booth_number,
        booth_suffix: booths.booth_suffix,
        genre: circles.genre,
        genre_code: circles.genre_code,
        circle_id: booths.circle_id,
        pixiv_id: circles.pixiv_id,
        twitter_id: circles.twitter_id,
        tags: circles.tags,
        images: circles.images,
        colour: userFavorites.colour,
        memo: userFavorites.memo,
        sort_order: userPlanItems.sort_order,
        enabled: userPlanItems.enabled,
        purchased: userPlanItems.purchased,
        budget: userPlanItems.budget,
        buy_new: userPlanItems.buy_new,
        buy_old: userPlanItems.buy_old,
        buy_old_count: userPlanItems.buy_old_count,
        buy_set: userPlanItems.buy_set,
        buy_other: userPlanItems.buy_other,
        buy_other_text: userPlanItems.buy_other_text,
      })
        .from(userPlanItems)
        .innerJoin(booths, eq(booths.id, userPlanItems.booth_id))
        .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
        .leftJoin(userFavorites, and(eq(userFavorites.user_id, plan.user_id), eq(userFavorites.circle_id, booths.circle_id)))
        .where(eq(userPlanItems.plan_id, plan.id))
        .orderBy(asc(userPlanItems.sort_order), asc(booths.id)),
    ])

    const { days } = eventDays(dayRows.length ? dayRows.map(r => r.weekday) : [plan.weekday])
    const dayInfo = days.find(d => d.weekday === plan.weekday) ?? { label: plan.weekday, order: 1 }

    const items: PlanBoothItem[] = rows.map(row => {
      const images = boothImageNames(row)
      const group = hallGroup(groups, row.hall, row.island_code)
      return {
        ...row,
        images,
        imageUrls: images.map(name => `/api/booths/images/c${row.comiket}/${name}`),
        dayLabel: dayInfo.label,
        dayOrder: dayInfo.order,
        hallGroup: group,
        stopKey: stopKeyOf(group, row.island_code, row.booth_number, row.booth_suffix),
      }
    })

    return {
      id: plan.id,
      eventId: plan.event_id,
      weekday: plan.weekday,
      shareToken: plan.share_token,
      ownerUsername: owner.username,
      isOwner: viewerUserId === owner.id,
      updatedAt: plan.updated_at.toISOString(),
      items,
    }
  }

  async getByUserAndDay(userId: string, eventId: string, weekday: string, viewerUserId = userId): Promise<PlanData | null> {
    const [owner] = await this.database.select({ id: users.id, internal_id: users.internal_id, username: users.username })
      .from(users).where(eq(users.id, userId))
    if (!owner) return null
    const [plan] = await this.database.select().from(userPlans).where(and(
      eq(userPlans.user_id, owner.internal_id),
      eq(userPlans.event_id, eventId),
      eq(userPlans.weekday, weekday),
    ))
    if (!plan) return null
    return this.hydratePlan(plan, owner, viewerUserId)
  }

  async getByUsernameAndDay(username: string, eventId: string, weekday: string, viewerUserId?: string): Promise<PlanData | null> {
    const [owner] = await this.database.select({ id: users.id, internal_id: users.internal_id, username: users.username })
      .from(users).where(eq(users.username, username))
    if (!owner) return null
    const [plan] = await this.database.select().from(userPlans).where(and(
      eq(userPlans.user_id, owner.internal_id),
      eq(userPlans.event_id, eventId),
      eq(userPlans.weekday, weekday),
    ))
    if (!plan) return null
    return this.hydratePlan(plan, owner, viewerUserId)
  }

  async getByShareToken(shareToken: string, viewerUserId?: string): Promise<PlanData | null> {
    const [row] = await this.database.select({
      plan: userPlans,
      ownerId: users.id,
      ownerUsername: users.username,
    }).from(userPlans)
      .innerJoin(users, eq(users.internal_id, userPlans.user_id))
      .where(eq(userPlans.share_token, shareToken))
    if (!row) return null
    return this.hydratePlan(row.plan, { id: row.ownerId, username: row.ownerUsername }, viewerUserId)
  }

  async listHiddenStopKeys(userId: string, eventId: string, weekday: string): Promise<string[]> {
    const [owner] = await this.database.select({ internal_id: users.internal_id }).from(users).where(eq(users.id, userId))
    if (!owner) return []
    const [plan] = await this.database.select({ id: userPlans.id }).from(userPlans).where(and(
      eq(userPlans.user_id, owner.internal_id),
      eq(userPlans.event_id, eventId),
      eq(userPlans.weekday, weekday),
    ))
    if (!plan) return []
    const [groups, rows] = await Promise.all([
      this.loadGroups(),
      this.database.select({
        hall: booths.hall,
        island_code: booths.island_code,
        booth_number: booths.booth_number,
        booth_suffix: booths.booth_suffix,
      }).from(userPlanItems)
        .innerJoin(booths, eq(booths.id, userPlanItems.booth_id))
        .where(and(eq(userPlanItems.plan_id, plan.id), eq(userPlanItems.enabled, false))),
    ])
    return [...new Set(rows.map(row => stopKeyOf(hallGroup(groups, row.hall, row.island_code), row.island_code, row.booth_number, row.booth_suffix)))]
  }

  async getOrGenerateByUserAndDay(userId: string, eventId: string, weekday: string): Promise<PlanData | null> {
    const existing = await this.getByUserAndDay(userId, eventId, weekday, userId)
    if (existing) return existing
    return this.buildFromRoute(userId, eventId, weekday, true)
  }

  async generateFromRoute(userId: string, eventId: string, weekday: string): Promise<PlanData> {
    const plan = await this.buildFromRoute(userId, eventId, weekday, false)
    if (!plan) throw new PlanError(500, '生成 Plan 失败')
    return plan
  }

  private async buildFromRoute(userId: string, eventId: string, weekday: string, onlyIfMissing: boolean): Promise<PlanData | null> {
    const groups = await this.loadGroups()
    return this.database.transaction(async tx => {
      const [owner] = await tx.select({ id: users.id, internal_id: users.internal_id, username: users.username })
        .from(users).where(eq(users.id, userId)).for('update')
      if (!owner) {
        if (onlyIfMissing) return null
        throw new PlanError(404, '用户不存在')
      }

      const [existingPlan] = await tx.select().from(userPlans).where(and(
        eq(userPlans.user_id, owner.internal_id),
        eq(userPlans.event_id, eventId),
        eq(userPlans.weekday, weekday),
      ))
      if (onlyIfMissing && existingPlan) {
        return this.hydratePlan(existingPlan, owner, userId, tx)
      }

      const [routeRow] = await tx.select({ route: userMapRoutes.route }).from(userMapRoutes).where(and(
        eq(userMapRoutes.user_id, owner.internal_id),
        eq(userMapRoutes.event_id, eventId),
        eq(userMapRoutes.weekday, weekday),
      ))
      if (!routeRow?.route?.stops?.length) {
        if (onlyIfMissing) return null
        throw new PlanError(400, '尚未规划该日期的路线，请先在地图中规划路线')
      }

      const dayBooths = await tx.select({
        id: booths.id,
        hall: booths.hall,
        island_code: booths.island_code,
        booth_number: booths.booth_number,
        booth_suffix: booths.booth_suffix,
      }).from(booths).where(and(eq(booths.event_id, eventId), eq(booths.weekday, weekday)))

      const byStopKey = new Map<string, string[]>()
      const byBaseKey = new Map<string, string[]>()
      for (const b of dayBooths) {
        const group = hallGroup(groups, b.hall, b.island_code)
        const key = stopKeyOf(group, b.island_code, b.booth_number, b.booth_suffix)
        const list = byStopKey.get(key) ?? []
        list.push(b.id)
        byStopKey.set(key, list)
        const baseKey = JSON.stringify([group, b.island_code.normalize('NFKC'), b.booth_number.padStart(2, '0')])
        const baseList = byBaseKey.get(baseKey) ?? []
        baseList.push(b.id)
        byBaseKey.set(baseKey, baseList)
      }

      const orderedBoothIds: string[] = []
      const seenBoothIds = new Set<string>()
      for (const stop of routeRow.route.stops) {
        if ('type' in stop) continue
        const key = stopKeyOf(stop.hallGroup, stop.island, stop.number, stop.suffix)
        let matched = byStopKey.get(key)
        if (!matched?.length && stop.suffix === 'ab') {
          const baseKey = JSON.stringify([stop.hallGroup, stop.island.normalize('NFKC'), stop.number.padStart(2, '0')])
          matched = byBaseKey.get(baseKey)
        }
        if (!matched?.length) continue
        for (const boothId of matched) {
          if (!seenBoothIds.has(boothId)) {
            seenBoothIds.add(boothId)
            orderedBoothIds.push(boothId)
          }
        }
      }

      if (!orderedBoothIds.length) {
        if (onlyIfMissing) return null
        throw new PlanError(400, '当前路线中没有可匹配的摊位')
      }

      const now = new Date()
      let plan = existingPlan
      const preserved = new Map<string, typeof userPlanItems.$inferSelect>()
      if (plan) {
        const oldItems = await tx.select().from(userPlanItems).where(eq(userPlanItems.plan_id, plan.id))
        for (const item of oldItems) preserved.set(item.booth_id, item)
        await tx.update(userPlans).set({ updated_at: now }).where(eq(userPlans.id, plan.id))
        await tx.delete(userPlanItems).where(eq(userPlanItems.plan_id, plan.id))
        plan = { ...plan, updated_at: now }
      } else {
        plan = {
          id: randomUUID(),
          user_id: owner.internal_id,
          event_id: eventId,
          weekday,
          share_token: randomBytes(12).toString('hex'),
          created_at: now,
          updated_at: now,
        }
        await tx.insert(userPlans).values(plan)
      }

      await tx.insert(userPlanItems).values(orderedBoothIds.map((boothId, index) => {
        const old = preserved.get(boothId)
        return {
          plan_id: plan.id,
          booth_id: boothId,
          sort_order: index,
          enabled: old ? old.enabled : true,
          purchased: old ? old.purchased : false,
          budget: old ? old.budget : null,
          buy_new: old ? old.buy_new : false,
          buy_old: old ? old.buy_old : false,
          buy_old_count: old ? old.buy_old_count : 1,
          buy_set: old ? old.buy_set : false,
          buy_other: old ? old.buy_other : false,
          buy_other_text: old ? old.buy_other_text : '',
        }
      }))

      return this.hydratePlan(plan, owner, userId, tx)
    })
  }

  async updateItem(userId: string, planId: string, boothId: string, patch: PlanItemPatch): Promise<boolean> {
    return this.database.transaction(async tx => {
      const [owner] = await tx.select({ internal_id: users.internal_id }).from(users).where(eq(users.id, userId))
      if (!owner) return false
      const [plan] = await tx.select({ id: userPlans.id }).from(userPlans)
        .where(and(eq(userPlans.id, planId), eq(userPlans.user_id, owner.internal_id)))
      if (!plan) return false
      const [item] = await tx.select({ booth_id: userPlanItems.booth_id }).from(userPlanItems)
        .where(and(eq(userPlanItems.plan_id, planId), eq(userPlanItems.booth_id, boothId)))
      if (!item) return false
      await tx.update(userPlanItems).set(patch)
        .where(and(eq(userPlanItems.plan_id, planId), eq(userPlanItems.booth_id, boothId)))
      await tx.update(userPlans).set({ updated_at: new Date() }).where(eq(userPlans.id, planId))
      return true
    })
  }

  async bulkSetPurchased(userId: string, planId: string, boothIds: string[], purchased: boolean): Promise<boolean> {
    if (!boothIds.length) return true
    return this.database.transaction(async tx => {
      const [owner] = await tx.select({ internal_id: users.internal_id }).from(users).where(eq(users.id, userId))
      if (!owner) return false
      const [plan] = await tx.select({ id: userPlans.id }).from(userPlans)
        .where(and(eq(userPlans.id, planId), eq(userPlans.user_id, owner.internal_id)))
      if (!plan) return false
      await tx.update(userPlanItems).set({ purchased })
        .where(and(eq(userPlanItems.plan_id, planId), inArray(userPlanItems.booth_id, boothIds)))
      await tx.update(userPlans).set({ updated_at: new Date() }).where(eq(userPlans.id, planId))
      return true
    })
  }

  async reorderItems(userId: string, planId: string, boothIds: string[]): Promise<void> {
    const groups = await this.loadGroups()
    await this.database.transaction(async tx => {
      const [owner] = await tx.select({ internal_id: users.internal_id }).from(users).where(eq(users.id, userId)).for('update')
      if (!owner) throw new PlanError(404, '用户不存在')
      const [plan] = await tx.select().from(userPlans)
        .where(and(eq(userPlans.id, planId), eq(userPlans.user_id, owner.internal_id)))
      if (!plan) throw new PlanError(404, 'Plan 不存在或无权修改')

      const currentItems = await tx.select({ booth_id: userPlanItems.booth_id }).from(userPlanItems)
        .where(eq(userPlanItems.plan_id, planId))
      const currentSet = new Set(currentItems.map(i => i.booth_id))
      if (boothIds.length !== currentSet.size || new Set(boothIds).size !== currentSet.size
        || boothIds.some(id => !currentSet.has(id))) {
        throw new PlanError(400, '排序列表与当前 Plan 摊位不匹配')
      }

      for (const [index, boothId] of boothIds.entries()) {
        await tx.update(userPlanItems).set({ sort_order: index })
          .where(and(eq(userPlanItems.plan_id, planId), eq(userPlanItems.booth_id, boothId)))
      }
      await tx.update(userPlans).set({ updated_at: new Date() }).where(eq(userPlans.id, planId))

      // Sync new booth order back to user_map_routes if a saved route exists.
      const [routeRow] = await tx.select({ route: userMapRoutes.route }).from(userMapRoutes).where(and(
        eq(userMapRoutes.user_id, owner.internal_id),
        eq(userMapRoutes.event_id, plan.event_id),
        eq(userMapRoutes.weekday, plan.weekday),
      ))
      if (routeRow?.route?.stops?.length && boothIds.length) {
        const boothRows = await tx.select({
          id: booths.id,
          hall: booths.hall,
          island_code: booths.island_code,
          booth_number: booths.booth_number,
          booth_suffix: booths.booth_suffix,
        }).from(booths).where(inArray(booths.id, boothIds))
        const stopKeyByBoothId = new Map<string, string>()
        for (const b of boothRows) {
          stopKeyByBoothId.set(b.id, stopKeyOf(hallGroup(groups, b.hall, b.island_code), b.island_code, b.booth_number, b.booth_suffix))
        }
        const rankByStopKey = new Map<string, number>()
        boothIds.forEach((id, idx) => {
          const key = stopKeyByBoothId.get(id)
          if (key && !rankByStopKey.has(key)) rankByStopKey.set(key, idx)
        })

        const boothStops = routeRow.route.stops.filter((s): s is Exclude<SavedRoute['stops'][number], { type: 'waypoint' }> => !('type' in s))
        const sortedBoothStops = [...boothStops].sort((a, b) => {
          const ra = rankByStopKey.get(stopKeyOf(a.hallGroup, a.island, a.number, a.suffix)) ?? Number.MAX_SAFE_INTEGER
          const rb = rankByStopKey.get(stopKeyOf(b.hallGroup, b.island, b.number, b.suffix)) ?? Number.MAX_SAFE_INTEGER
          return ra - rb
        })
        let cursor = 0
        const nextStops: SavedRoute['stops'] = routeRow.route.stops.map(stop =>
          'type' in stop && stop.type === 'waypoint' ? stop : sortedBoothStops[cursor++]!,
        )
        await tx.update(userMapRoutes).set({ route: { ...routeRow.route, stops: nextStops } }).where(and(
          eq(userMapRoutes.user_id, owner.internal_id),
          eq(userMapRoutes.event_id, plan.event_id),
          eq(userMapRoutes.weekday, plan.weekday),
        ))
      }
    })
  }
}

export type PlanStore = Pick<
  MysqlPlanRepository,
  'getByUserAndDay' | 'getOrGenerateByUserAndDay' | 'getByUsernameAndDay' | 'getByShareToken' | 'listHiddenStopKeys' | 'generateFromRoute' | 'updateItem' | 'bulkSetPurchased' | 'reorderItems'
>
