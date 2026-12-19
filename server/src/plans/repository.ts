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

export interface PlanDayOption {
  weekday: string
  label: string
  order: number
}

export interface PlanData {
  id: string
  eventId: string
  shareToken: string
  ownerUsername: string
  isOwner: boolean
  updatedAt: string
  days: PlanDayOption[]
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
    plan: { id: string; user_id: number; event_id: string; share_token: string; updated_at: Date },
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

    const allWeekdays = dayRows.length ? dayRows.map(r => r.weekday) : rows.map(r => r.weekday)
    const { days } = eventDays(allWeekdays)
    const dayByWeekday = new Map(days.map(d => [d.weekday, d]))

    const items: PlanBoothItem[] = rows.map(row => {
      const images = boothImageNames(row)
      const group = hallGroup(groups, row.hall, row.island_code)
      const dayInfo = dayByWeekday.get(row.weekday) ?? { label: row.weekday, order: 99 }
      return {
        ...row,
        images,
        imageUrls: images.map(name => `/api/booths/images/c${row.comiket}/${name}`),
        dayLabel: dayInfo.label,
        dayOrder: dayInfo.order,
        hallGroup: group,
        stopKey: stopKeyOf(group, row.island_code, row.booth_number, row.booth_suffix),
      }
    }).sort((a, b) => (a.dayOrder - b.dayOrder) || (a.sort_order - b.sort_order))

    return {
      id: plan.id,
      eventId: plan.event_id,
      shareToken: plan.share_token,
      ownerUsername: owner.username,
      isOwner: viewerUserId === owner.id,
      updatedAt: plan.updated_at.toISOString(),
      days: days.map(d => ({ weekday: d.weekday, label: d.label, order: d.order })),
      items,
    }
  }

  async getByUserAndEvent(userId: string, eventId: string, viewerUserId = userId): Promise<PlanData | null> {
    const [owner] = await this.database.select({ id: users.id, internal_id: users.internal_id, username: users.username })
      .from(users).where(eq(users.id, userId))
    if (!owner) return null
    const [plan] = await this.database.select().from(userPlans).where(and(
      eq(userPlans.user_id, owner.internal_id),
      eq(userPlans.event_id, eventId),
    ))
    if (!plan) return null
    return this.hydratePlan(plan, owner, viewerUserId)
  }

  async getByUsernameAndEvent(username: string, eventId: string, viewerUserId?: string): Promise<PlanData | null> {
    const [owner] = await this.database.select({ id: users.id, internal_id: users.internal_id, username: users.username })
      .from(users).where(eq(users.username, username))
    if (!owner) return null
    const [plan] = await this.database.select().from(userPlans).where(and(
      eq(userPlans.user_id, owner.internal_id),
      eq(userPlans.event_id, eventId),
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
        .where(and(
          eq(userPlanItems.plan_id, plan.id),
          eq(userPlanItems.enabled, false),
          eq(booths.weekday, weekday),
        )),
    ])
    return [...new Set(rows.map(row => stopKeyOf(hallGroup(groups, row.hall, row.island_code), row.island_code, row.booth_number, row.booth_suffix)))]
  }

  async getOrGenerateByUserAndEvent(userId: string, eventId: string): Promise<PlanData | null> {
    const [owner] = await this.database.select({ id: users.id, internal_id: users.internal_id, username: users.username })
      .from(users).where(eq(users.id, userId))
    if (!owner) return null
    const [existingPlan] = await this.database.select().from(userPlans).where(and(
      eq(userPlans.user_id, owner.internal_id),
      eq(userPlans.event_id, eventId),
    ))
    if (!existingPlan) {
      return this.buildFromRoute(userId, eventId, true)
    }

    const [routeRows, itemDays] = await Promise.all([
      this.database.select({ weekday: userMapRoutes.weekday, route: userMapRoutes.route })
        .from(userMapRoutes)
        .where(and(eq(userMapRoutes.user_id, owner.internal_id), eq(userMapRoutes.event_id, eventId))),
      this.database.selectDistinct({ weekday: booths.weekday })
        .from(userPlanItems)
        .innerJoin(booths, eq(booths.id, userPlanItems.booth_id))
        .where(eq(userPlanItems.plan_id, existingPlan.id)),
    ])

    const existingWeekdays = new Set(itemDays.map(d => d.weekday))
    const hasMissingRouteDay = routeRows.some(r => r.route?.stops?.length && !existingWeekdays.has(r.weekday))
    if (!hasMissingRouteDay) {
      return this.hydratePlan(existingPlan, owner, userId)
    }
    return this.buildFromRoute(userId, eventId, true)
  }

  async generateFromRoute(userId: string, eventId: string): Promise<PlanData> {
    const plan = await this.buildFromRoute(userId, eventId, false)
    if (!plan) throw new PlanError(500, '生成 Plan 失败')
    return plan
  }

  private async buildFromRoute(userId: string, eventId: string, onlyIfMissing: boolean): Promise<PlanData | null> {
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
      ))

      const routeRows = await tx.select({
        weekday: userMapRoutes.weekday,
        route: userMapRoutes.route,
      }).from(userMapRoutes).where(and(
        eq(userMapRoutes.user_id, owner.internal_id),
        eq(userMapRoutes.event_id, eventId),
      ))
      const validRoutes = routeRows.filter(r => r.route?.stops?.length)

      if (!validRoutes.length) {
        if (onlyIfMissing) {
          return existingPlan ? this.hydratePlan(existingPlan, owner, userId, tx) : null
        }
        throw new PlanError(400, '尚未规划该活动的路线，请先在地图中规划路线')
      }

      const eventBooths = await tx.select({
        id: booths.id,
        weekday: booths.weekday,
        hall: booths.hall,
        island_code: booths.island_code,
        booth_number: booths.booth_number,
        booth_suffix: booths.booth_suffix,
      }).from(booths).where(eq(booths.event_id, eventId))

      const { days } = eventDays(eventBooths.map(b => b.weekday))
      const dayOrderMap = new Map(days.map(d => [d.weekday, d.order]))
      validRoutes.sort((a, b) => (dayOrderMap.get(a.weekday) ?? 99) - (dayOrderMap.get(b.weekday) ?? 99))

      const byDayStopKey = new Map<string, Map<string, string[]>>()
      const byDayBaseKey = new Map<string, Map<string, string[]>>()
      for (const b of eventBooths) {
        let byStopKey = byDayStopKey.get(b.weekday)
        if (!byStopKey) { byStopKey = new Map(); byDayStopKey.set(b.weekday, byStopKey) }
        let byBaseKey = byDayBaseKey.get(b.weekday)
        if (!byBaseKey) { byBaseKey = new Map(); byDayBaseKey.set(b.weekday, byBaseKey) }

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

      const orderedBooths: { boothId: string; weekday: string }[] = []
      const seenBoothIds = new Set<string>()
      for (const routeRow of validRoutes) {
        const byStopKey = byDayStopKey.get(routeRow.weekday)
        const byBaseKey = byDayBaseKey.get(routeRow.weekday)
        if (!byStopKey || !byBaseKey) continue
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
              orderedBooths.push({ boothId, weekday: routeRow.weekday })
            }
          }
        }
      }

      if (onlyIfMissing && existingPlan) {
        const existingItems = await tx.select({
          sort_order: userPlanItems.sort_order,
          weekday: booths.weekday,
        }).from(userPlanItems)
          .innerJoin(booths, eq(booths.id, userPlanItems.booth_id))
          .where(eq(userPlanItems.plan_id, existingPlan.id))
        const existingWeekdays = new Set(existingItems.map(i => i.weekday))
        const newDayBooths = orderedBooths.filter(b => !existingWeekdays.has(b.weekday))
        if (!newDayBooths.length) {
          return this.hydratePlan(existingPlan, owner, userId, tx)
        }
        const maxSortOrder = existingItems.reduce((max, i) => Math.max(max, i.sort_order), -1)
        const now = new Date()
        await tx.update(userPlans).set({ updated_at: now }).where(eq(userPlans.id, existingPlan.id))
        await tx.insert(userPlanItems).values(newDayBooths.map((entry, idx) => ({
          plan_id: existingPlan.id,
          booth_id: entry.boothId,
          sort_order: maxSortOrder + 1 + idx,
          enabled: true,
          purchased: false,
          budget: null,
          buy_new: false,
          buy_old: false,
          buy_old_count: 1,
          buy_set: false,
          buy_other: false,
          buy_other_text: '',
        })))
        return this.hydratePlan({ ...existingPlan, updated_at: now }, owner, userId, tx)
      }

      if (!orderedBooths.length) {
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
          share_token: randomBytes(12).toString('hex'),
          created_at: now,
          updated_at: now,
        }
        await tx.insert(userPlans).values(plan)
      }

      await tx.insert(userPlanItems).values(orderedBooths.map((entry, index) => {
        const old = preserved.get(entry.boothId)
        return {
          plan_id: plan.id,
          booth_id: entry.boothId,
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

      // Sync new booth order back to each weekday's saved route in user_map_routes.
      const routeRows = await tx.select({ weekday: userMapRoutes.weekday, route: userMapRoutes.route })
        .from(userMapRoutes)
        .where(and(
          eq(userMapRoutes.user_id, owner.internal_id),
          eq(userMapRoutes.event_id, plan.event_id),
        ))
      if (routeRows.length && boothIds.length) {
        const boothRows = await tx.select({
          id: booths.id,
          weekday: booths.weekday,
          hall: booths.hall,
          island_code: booths.island_code,
          booth_number: booths.booth_number,
          booth_suffix: booths.booth_suffix,
        }).from(booths).where(inArray(booths.id, boothIds))
        const boothMap = new Map(boothRows.map(b => [b.id, b]))
        const idsByWeekday = new Map<string, string[]>()
        for (const id of boothIds) {
          const b = boothMap.get(id)
          if (!b) continue
          const list = idsByWeekday.get(b.weekday) ?? []
          list.push(id)
          idsByWeekday.set(b.weekday, list)
        }

        for (const routeRow of routeRows) {
          if (!routeRow.route?.stops?.length) continue
          const dayIds = idsByWeekday.get(routeRow.weekday)
          if (!dayIds?.length) continue
          const rankByStopKey = new Map<string, number>()
          dayIds.forEach((id, idx) => {
            const b = boothMap.get(id)
            if (!b) return
            const key = stopKeyOf(hallGroup(groups, b.hall, b.island_code), b.island_code, b.booth_number, b.booth_suffix)
            if (!rankByStopKey.has(key)) rankByStopKey.set(key, idx)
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
            eq(userMapRoutes.weekday, routeRow.weekday),
          ))
        }
      }
    })
  }
}

export type PlanStore = Pick<
  MysqlPlanRepository,
  'getByUserAndEvent' | 'getOrGenerateByUserAndEvent' | 'getByUsernameAndEvent' | 'getByShareToken' | 'listHiddenStopKeys' | 'generateFromRoute' | 'updateItem' | 'bulkSetPurchased' | 'reorderItems'
>
