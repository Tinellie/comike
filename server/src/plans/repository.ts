import { randomBytes, randomUUID } from 'node:crypto'
import { and, asc, desc, eq, inArray, or } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { db } from '../db/index.js'
import {
  booths, circles, events, planShares, userFavorites, userMapRoutes,
  userPlanItems, userPlans, userReceivedPlanShares, users,
} from '../db/schema.js'
import type { PlanSharePermission, SavedRoute } from '../db/schema.js'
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
  purchasedByUsername: string | null
  purchasedByMe: boolean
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
  sharePermission: PlanSharePermission | null
  shareName: string | null
  canEditProgress: boolean
  canEditItems: boolean
  ownerUsername: string
  isOwner: boolean
  updatedAt: string
  defaultWeekday: string
  startDate?: string | null
  days: PlanDayOption[]
  items: PlanBoothItem[]
}

export interface SentShareSummary {
  id: string
  planId: string
  eventId: string
  eventLabel: string
  token: string
  name: string
  permission: PlanSharePermission
  active: boolean
  createdAt: string
  updatedAt: string
}

export interface ReceivedShareSummary {
  shareToken: string
  planId: string
  eventId: string
  eventLabel: string
  dayWeekday: string
  dayLabel: string
  ownerUsername: string
  shareName: string | null
  permission: PlanSharePermission
  active: boolean
  itemCount: number
  purchasedCount: number
  totalBudget: number
  lastOpenedAt: string
}

export interface HubData {
  received: ReceivedShareSummary[]
  sent: SentShareSummary[]
}

export class PlanError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const MS_PER_DAY = 86_400_000

function parseUtcDayNumber(value: string | Date | null | undefined): number | null {
  if (!value) return null
  const text = value instanceof Date
    ? new Date(value.getTime() + 9 * 3_600_000).toISOString().slice(0, 10)
    : String(value).slice(0, 10)
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!match) return null
  return Math.floor(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / MS_PER_DAY)
}

const DAY_END_HOUR_JST = 19

function todayJstDayNumber(): number {
  const jst = new Date(Date.now() + 9 * 3_600_000)
  const day = Math.floor(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate()) / MS_PER_DAY)
  return jst.getUTCHours() >= DAY_END_HOUR_JST ? day + 1 : day
}

function pickNearestDay(days: PlanDayOption[], startDate: string | Date | null | undefined): PlanDayOption | null {
  if (!days.length) return null
  const startDay = parseUtcDayNumber(startDate)
  if (startDay === null) return days[0]!
  const today = todayJstDayNumber()
  let best = days[0]!
  let bestDiff = Math.abs(startDay + (best.order - 1) - today)
  for (let i = 1; i < days.length; i += 1) {
    const candidate = days[i]!
    const diff = Math.abs(startDay + (candidate.order - 1) - today)
    if (diff < bestDiff) {
      best = candidate
      bestDiff = diff
    }
  }
  return best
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
    shareMeta?: { token: string; permission: PlanSharePermission; name: string | null },
  ): Promise<PlanData> {
    const conn = tx ?? this.database
    const purchaser = alias(users, 'purchaser')
    const [groups, dayRows, metaMap, rows] = await Promise.all([
      this.loadGroups(),
      conn.selectDistinct({ weekday: booths.weekday }).from(booths).where(eq(booths.event_id, plan.event_id)),
      this.loadEventMeta([plan.event_id], conn),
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
        purchased_by_id: purchaser.id,
        purchased_by_username: purchaser.username,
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
        .leftJoin(purchaser, eq(purchaser.internal_id, userPlanItems.purchased_by))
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
        purchasedByUsername: row.purchased ? (row.purchased_by_username ?? null) : null,
        purchasedByMe: Boolean(row.purchased && viewerUserId && row.purchased_by_id === viewerUserId),
        images,
        imageUrls: images.map(name => `/api/booths/images/c${row.comiket}/${name}`),
        dayLabel: dayInfo.label,
        dayOrder: dayInfo.order,
        hallGroup: group,
        stopKey: stopKeyOf(group, row.island_code, row.booth_number, row.booth_suffix),
      }
    }).sort((a, b) => (a.dayOrder - b.dayOrder) || (a.sort_order - b.sort_order))

    const isOwner = viewerUserId === owner.id
    const sharePermission = shareMeta?.permission ?? null
    const dayOptions: PlanDayOption[] = days.map(d => ({ weekday: d.weekday, label: d.label, order: d.order }))
    const rawStart = metaMap.get(plan.event_id)?.startDate
    const startDate = rawStart instanceof Date
      ? new Date(rawStart.getTime() + 9 * 3_600_000).toISOString().slice(0, 10)
      : (rawStart ? String(rawStart).slice(0, 10) : null)
    const defaultWeekday = pickNearestDay(dayOptions, rawStart)?.weekday ?? dayOptions[0]?.weekday ?? ''

    return {
      id: plan.id,
      eventId: plan.event_id,
      shareToken: shareMeta?.token ?? plan.share_token,
      sharePermission,
      shareName: shareMeta?.name ?? null,
      canEditProgress: isOwner || sharePermission === 'progress' || sharePermission === 'edit',
      canEditItems: isOwner || sharePermission === 'edit',
      ownerUsername: owner.username,
      isOwner,
      updatedAt: plan.updated_at.toISOString(),
      defaultWeekday,
      startDate,
      days: dayOptions,
      items,
    }
  }

  private async resolveDefaultEventId(): Promise<string | null> {
    const [latest] = await this.database.select({ event_id: booths.event_id })
      .from(booths)
      .orderBy(desc(booths.comiket), desc(booths.event_id))
      .limit(1)
    return latest?.event_id ?? null
  }

  async getByUserAndEvent(userId: string, eventId: string, viewerUserId = userId): Promise<PlanData | null> {
    const targetEventId = eventId || await this.resolveDefaultEventId()
    if (!targetEventId) return null
    const [owner] = await this.database.select({ id: users.id, internal_id: users.internal_id, username: users.username })
      .from(users).where(eq(users.id, userId))
    if (!owner) return null
    const [plan] = await this.database.select().from(userPlans).where(and(
      eq(userPlans.user_id, owner.internal_id),
      eq(userPlans.event_id, targetEventId),
    ))
    if (!plan) return null
    return this.hydratePlan(plan, owner, viewerUserId)
  }

  async getByUsernameAndEvent(username: string, eventId: string, viewerUserId?: string): Promise<PlanData | null> {
    const targetEventId = eventId || await this.resolveDefaultEventId()
    if (!targetEventId) return null
    const [owner] = await this.database.select({ id: users.id, internal_id: users.internal_id, username: users.username })
      .from(users).where(eq(users.username, username))
    if (!owner) return null
    const [plan] = await this.database.select().from(userPlans).where(and(
      eq(userPlans.user_id, owner.internal_id),
      eq(userPlans.event_id, targetEventId),
    ))
    if (!plan) return null
    return this.hydratePlan(plan, owner, viewerUserId)
  }

  private async recordReceivedShare(viewerUserId: string, shareToken: string, planId: string): Promise<void> {
    const [viewer] = await this.database.select({ internal_id: users.internal_id })
      .from(users).where(eq(users.id, viewerUserId))
    if (!viewer) return
    const now = new Date()
    await database().insert(userReceivedPlanShares).values({
      user_id: viewer.internal_id,
      share_token: shareToken,
      plan_id: planId,
      first_opened_at: now,
      last_opened_at: now,
    }).onDuplicateKeyUpdate({
      set: {
        plan_id: planId,
        last_opened_at: now,
      },
    })
  }

  async getByShareToken(shareToken: string, viewerUserId?: string): Promise<PlanData | null> {
    const [shareRow] = await this.database.select({
      share: planShares,
      plan: userPlans,
      ownerId: users.id,
      ownerUsername: users.username,
    }).from(planShares)
      .innerJoin(userPlans, eq(userPlans.id, planShares.plan_id))
      .innerJoin(users, eq(users.internal_id, userPlans.user_id))
      .where(eq(planShares.token, shareToken))

    if (shareRow) {
      if (!shareRow.share.active) return null
      if (viewerUserId && viewerUserId !== shareRow.ownerId) {
        await this.recordReceivedShare(viewerUserId, shareToken, shareRow.plan.id)
      }
      return this.hydratePlan(
        shareRow.plan,
        { id: shareRow.ownerId, username: shareRow.ownerUsername },
        viewerUserId,
        undefined,
        { token: shareRow.share.token, permission: shareRow.share.permission, name: shareRow.share.name },
      )
    }

    const [row] = await this.database.select({
      plan: userPlans,
      ownerId: users.id,
      ownerUsername: users.username,
    }).from(userPlans)
      .innerJoin(users, eq(users.internal_id, userPlans.user_id))
      .where(eq(userPlans.share_token, shareToken))
    if (!row) return null
    if (viewerUserId && viewerUserId !== row.ownerId) {
      await this.recordReceivedShare(viewerUserId, shareToken, row.plan.id)
    }
    return this.hydratePlan(
      row.plan,
      { id: row.ownerId, username: row.ownerUsername },
      viewerUserId,
      undefined,
      { token: row.plan.share_token, permission: 'read', name: null },
    )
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
    const targetEventId = eventId || await this.resolveDefaultEventId()
    if (!targetEventId) return null
    const [owner] = await this.database.select({ id: users.id, internal_id: users.internal_id, username: users.username })
      .from(users).where(eq(users.id, userId))
    if (!owner) return null
    const [existingPlan] = await this.database.select().from(userPlans).where(and(
      eq(userPlans.user_id, owner.internal_id),
      eq(userPlans.event_id, targetEventId),
    ))
    if (!existingPlan) {
      return this.buildFromRoute(userId, targetEventId, true)
    }

    const [routeRows, itemDays] = await Promise.all([
      this.database.select({ weekday: userMapRoutes.weekday, route: userMapRoutes.route })
        .from(userMapRoutes)
        .where(and(eq(userMapRoutes.user_id, owner.internal_id), eq(userMapRoutes.event_id, targetEventId))),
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
    return this.buildFromRoute(userId, targetEventId, true)
  }

  async generateFromRoute(userId: string, eventId: string): Promise<PlanData> {
    const plan = await this.buildFromRoute(userId, eventId, false, false)
    if (!plan) throw new PlanError(500, '生成 Plan 失败')
    return plan
  }

  async syncFromRoute(userId: string, eventId: string): Promise<PlanData | null> {
    return this.buildFromRoute(userId, eventId, false, true)
  }

  private async buildFromRoute(
    userId: string,
    eventId: string,
    onlyIfMissing: boolean,
    silentEmpty = false,
  ): Promise<PlanData | null> {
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
        if (onlyIfMissing || silentEmpty) {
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
      const routeBoothsByWeekday = new Map<string, string[]>()
      for (const routeRow of validRoutes) {
        const byStopKey = byDayStopKey.get(routeRow.weekday)
        const byBaseKey = byDayBaseKey.get(routeRow.weekday)
        if (!byStopKey || !byBaseKey) continue
        const dayBoothIds: string[] = []
        const seenDayBoothIds = new Set<string>()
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
            if (!seenDayBoothIds.has(boothId)) {
              seenDayBoothIds.add(boothId)
              dayBoothIds.push(boothId)
            }
            if (!seenBoothIds.has(boothId)) {
              seenBoothIds.add(boothId)
              orderedBooths.push({ boothId, weekday: routeRow.weekday })
            }
          }
        }
        if (dayBoothIds.length) {
          routeBoothsByWeekday.set(routeRow.weekday, dayBoothIds)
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

      const now = new Date()
      let plan = existingPlan
      const preserved = new Map<string, typeof userPlanItems.$inferSelect>()
      const oldItemsByWeekday = new Map<string, (typeof userPlanItems.$inferSelect)[]>()
      if (plan) {
        const oldRows = await tx.select({
          item: userPlanItems,
          weekday: booths.weekday,
        }).from(userPlanItems)
          .innerJoin(booths, eq(booths.id, userPlanItems.booth_id))
          .where(eq(userPlanItems.plan_id, plan.id))
          .orderBy(asc(userPlanItems.sort_order), asc(userPlanItems.booth_id))
        for (const row of oldRows) {
          preserved.set(row.item.booth_id, row.item)
          const list = oldItemsByWeekday.get(row.weekday) ?? []
          list.push(row.item)
          oldItemsByWeekday.set(row.weekday, list)
        }
      }

      const allMergedDays = [...new Set([...routeBoothsByWeekday.keys(), ...oldItemsByWeekday.keys()])]
        .sort((a, b) => (dayOrderMap.get(a) ?? 99) - (dayOrderMap.get(b) ?? 99))
      const mergedBoothIds: string[] = []
      const seenMergedBoothIds = new Set<string>()
      for (const day of allMergedDays) {
        const dayIds = routeBoothsByWeekday.has(day)
          ? routeBoothsByWeekday.get(day)!
          : (oldItemsByWeekday.get(day) ?? []).map(item => item.booth_id)
        for (const boothId of dayIds) {
          if (!seenMergedBoothIds.has(boothId)) {
            seenMergedBoothIds.add(boothId)
            mergedBoothIds.push(boothId)
          }
        }
      }

      if (!mergedBoothIds.length) {
        if (onlyIfMissing || silentEmpty) {
          return existingPlan ? this.hydratePlan(existingPlan, owner, userId, tx) : null
        }
        throw new PlanError(400, '当前路线中没有可匹配的摊位')
      }

      if (plan) {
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

      await tx.insert(userPlanItems).values(mergedBoothIds.map((boothId, index) => {
        const old = preserved.get(boothId)
        return {
          plan_id: plan.id,
          booth_id: boothId,
          sort_order: index,
          enabled: old ? old.enabled : true,
          purchased: old ? old.purchased : false,
          purchased_by: old ? old.purchased_by : null,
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
      const values = 'purchased' in patch
        ? { ...patch, purchased_by: patch.purchased ? owner.internal_id : null }
        : patch
      await tx.update(userPlanItems).set(values)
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
      await tx.update(userPlanItems).set({ purchased, purchased_by: purchased ? owner.internal_id : null })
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
          const rankByBaseKey = new Map<string, number>()
          dayIds.forEach((id, idx) => {
            const b = boothMap.get(id)
            if (!b) return
            const group = hallGroup(groups, b.hall, b.island_code)
            const key = stopKeyOf(group, b.island_code, b.booth_number, b.booth_suffix)
            if (!rankByStopKey.has(key)) rankByStopKey.set(key, idx)
            const baseKey = JSON.stringify([group, b.island_code.normalize('NFKC'), b.booth_number.padStart(2, '0')])
            if (!rankByBaseKey.has(baseKey)) rankByBaseKey.set(baseKey, idx)
          })

          const boothStops = routeRow.route.stops.filter((s): s is Exclude<SavedRoute['stops'][number], { type: 'waypoint' }> => !('type' in s))
          const rankOf = (stop: Exclude<SavedRoute['stops'][number], { type: 'waypoint' }>) => {
            const exact = rankByStopKey.get(stopKeyOf(stop.hallGroup, stop.island, stop.number, stop.suffix))
            if (exact !== undefined) return exact
            if (stop.suffix === 'ab') {
              const base = rankByBaseKey.get(JSON.stringify([stop.hallGroup, stop.island.normalize('NFKC'), stop.number.padStart(2, '0')]))
              if (base !== undefined) return base
            }
            return Number.MAX_SAFE_INTEGER
          }
          const sortedBoothStops = [...boothStops].sort((a, b) => rankOf(a) - rankOf(b))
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
  async updateSharedItem(
    shareToken: string,
    boothId: string,
    patch: PlanItemPatch,
    viewerUserId?: string,
  ): Promise<boolean> {
    return this.database.transaction(async tx => {
      const [share] = await tx.select().from(planShares).where(eq(planShares.token, shareToken))
      if (!share || !share.active) throw new PlanError(404, '分享链接不存在或已停用')
      if (share.permission === 'read') throw new PlanError(403, '该分享链接仅支持查看')
      if (share.permission === 'progress') {
        const keys = Object.keys(patch)
        if (keys.some(k => k !== 'enabled' && k !== 'purchased')) {
          throw new PlanError(403, '该分享链接仅允许调整状态')
        }
      }
      const [item] = await tx.select({ booth_id: userPlanItems.booth_id }).from(userPlanItems)
        .where(and(eq(userPlanItems.plan_id, share.plan_id), eq(userPlanItems.booth_id, boothId)))
      if (!item) return false
      let values: Partial<typeof userPlanItems.$inferInsert> = patch
      if ('purchased' in patch) {
        let viewerInternalId: number | null = null
        if (patch.purchased && viewerUserId) {
          const [viewer] = await tx.select({ internal_id: users.internal_id }).from(users).where(eq(users.id, viewerUserId))
          viewerInternalId = viewer?.internal_id ?? null
        }
        values = { ...patch, purchased_by: patch.purchased ? viewerInternalId : null }
      }
      await tx.update(userPlanItems).set(values)
        .where(and(eq(userPlanItems.plan_id, share.plan_id), eq(userPlanItems.booth_id, boothId)))
      await tx.update(userPlans).set({ updated_at: new Date() }).where(eq(userPlans.id, share.plan_id))
      return true
    })
  }

  async bulkSetSharedPurchased(
    shareToken: string,
    boothIds: string[],
    purchased: boolean,
    viewerUserId?: string,
  ): Promise<boolean> {
    if (!boothIds.length) return true
    return this.database.transaction(async tx => {
      const [share] = await tx.select().from(planShares).where(eq(planShares.token, shareToken))
      if (!share || !share.active) throw new PlanError(404, '分享链接不存在或已停用')
      if (share.permission === 'read') throw new PlanError(403, '该分享链接仅支持查看')
      let viewerInternalId: number | null = null
      if (purchased && viewerUserId) {
        const [viewer] = await tx.select({ internal_id: users.internal_id }).from(users).where(eq(users.id, viewerUserId))
        viewerInternalId = viewer?.internal_id ?? null
      }
      await tx.update(userPlanItems).set({ purchased, purchased_by: purchased ? viewerInternalId : null })
        .where(and(eq(userPlanItems.plan_id, share.plan_id), inArray(userPlanItems.booth_id, boothIds)))
      await tx.update(userPlans).set({ updated_at: new Date() }).where(eq(userPlans.id, share.plan_id))
      return true
    })
  }

  private async loadEventMeta(
    eventIds: string[],
    conn: Pick<Database, 'select' | 'selectDistinct'> = this.database,
  ): Promise<Map<string, { label: string; startDate: string | Date | null }>> {
    const unique = [...new Set(eventIds.filter(Boolean))]
    const meta = new Map<string, { label: string; startDate: string | Date | null }>()
    if (!unique.length) return meta

    const eventRows = await conn.select({
      id: events.id,
      catalog_prefix: events.catalog_prefix,
      short_name: events.short_name,
      name: events.name,
      start_date: events.start_date,
    }).from(events).where(or(inArray(events.catalog_prefix, unique), inArray(events.id, unique)))
    for (const row of eventRows) {
      const entry = {
        label: row.short_name || row.name,
        startDate: row.start_date ?? null,
      }
      if (row.catalog_prefix && !meta.has(row.catalog_prefix)) {
        meta.set(row.catalog_prefix, entry)
      }
      if (!meta.has(row.id)) {
        meta.set(row.id, entry)
      }
    }

    const remaining = unique.filter(id => !meta.has(id))
    if (remaining.length) {
      const boothRows = await conn.selectDistinct({
        event_id: booths.event_id,
        comiket: booths.comiket,
      }).from(booths).where(inArray(booths.event_id, remaining))
      for (const row of boothRows) {
        if (!meta.has(row.event_id)) {
          meta.set(row.event_id, { label: `C${row.comiket}`, startDate: null })
        }
      }
    }
    return meta
  }

  async createShare(
    userId: string,
    planId: string,
    name: string,
    permission: PlanSharePermission,
  ): Promise<SentShareSummary> {
    const [owner] = await this.database.select({ internal_id: users.internal_id })
      .from(users).where(eq(users.id, userId))
    if (!owner) throw new PlanError(404, '用户不存在')

    const [plan] = await this.database.select().from(userPlans)
      .where(and(eq(userPlans.id, planId), eq(userPlans.user_id, owner.internal_id)))
    if (!plan) throw new PlanError(404, 'Plan 不存在或无权分享')

    const now = new Date()
    const share = {
      id: randomUUID(),
      plan_id: plan.id,
      owner_user_id: owner.internal_id,
      token: randomBytes(12).toString('hex'),
      name,
      permission,
      active: true,
      created_at: now,
      updated_at: now,
    }
    await database().insert(planShares).values(share)
    const meta = await this.loadEventMeta([plan.event_id])

    return {
      id: share.id,
      planId: share.plan_id,
      eventId: plan.event_id,
      eventLabel: meta.get(plan.event_id)?.label ?? plan.event_id,
      token: share.token,
      name: share.name,
      permission: share.permission,
      active: share.active,
      createdAt: share.created_at.toISOString(),
      updatedAt: share.updated_at.toISOString(),
    }
  }

  async updateShare(
    userId: string,
    shareId: string,
    patch: { name?: string; permission?: PlanSharePermission; active?: boolean },
  ): Promise<SentShareSummary | null> {
    const [owner] = await this.database.select({ internal_id: users.internal_id })
      .from(users).where(eq(users.id, userId))
    if (!owner) return null

    const [existing] = await this.database.select({
      share: planShares,
      eventId: userPlans.event_id,
    }).from(planShares)
      .innerJoin(userPlans, eq(userPlans.id, planShares.plan_id))
      .where(and(eq(planShares.id, shareId), eq(planShares.owner_user_id, owner.internal_id)))
    if (!existing) return null

    const now = new Date()
    const nextName = patch.name ?? existing.share.name
    const nextPermission = patch.permission ?? existing.share.permission
    const nextActive = patch.active ?? existing.share.active

    await database().update(planShares).set({
      name: nextName,
      permission: nextPermission,
      active: nextActive,
      updated_at: now,
    }).where(and(eq(planShares.id, shareId), eq(planShares.owner_user_id, owner.internal_id)))
    const meta = await this.loadEventMeta([existing.eventId])

    return {
      id: existing.share.id,
      planId: existing.share.plan_id,
      eventId: existing.eventId,
      eventLabel: meta.get(existing.eventId)?.label ?? existing.eventId,
      token: existing.share.token,
      name: nextName,
      permission: nextPermission,
      active: nextActive,
      createdAt: existing.share.created_at.toISOString(),
      updatedAt: now.toISOString(),
    }
  }

  async deleteShare(userId: string, shareId: string): Promise<boolean> {
    const [owner] = await this.database.select({ internal_id: users.internal_id })
      .from(users).where(eq(users.id, userId))
    if (!owner) return false
    const [result] = await database().delete(planShares)
      .where(and(eq(planShares.id, shareId), eq(planShares.owner_user_id, owner.internal_id)))
    return (result?.affectedRows ?? 0) > 0
  }

  async removeReceivedShare(userId: string, shareToken: string): Promise<boolean> {
    const [owner] = await this.database.select({ internal_id: users.internal_id })
      .from(users).where(eq(users.id, userId))
    if (!owner) return false
    const [result] = await database().delete(userReceivedPlanShares)
      .where(and(
        eq(userReceivedPlanShares.user_id, owner.internal_id),
        eq(userReceivedPlanShares.share_token, shareToken),
      ))
    return (result?.affectedRows ?? 0) > 0
  }

  async getHub(userId: string): Promise<HubData> {
    const [owner] = await this.database.select({ internal_id: users.internal_id })
      .from(users).where(eq(users.id, userId))
    if (!owner) return { received: [], sent: [] }

    const [sentRows, receivedRows] = await Promise.all([
      this.database.select({
        share: planShares,
        eventId: userPlans.event_id,
      }).from(planShares)
        .innerJoin(userPlans, eq(userPlans.id, planShares.plan_id))
        .where(eq(planShares.owner_user_id, owner.internal_id))
        .orderBy(desc(planShares.created_at)),
      this.database.select({
        received: userReceivedPlanShares,
        eventId: userPlans.event_id,
        legacyShareToken: userPlans.share_token,
        ownerUsername: users.username,
        shareName: planShares.name,
        sharePermission: planShares.permission,
        shareActive: planShares.active,
      }).from(userReceivedPlanShares)
        .innerJoin(userPlans, eq(userPlans.id, userReceivedPlanShares.plan_id))
        .innerJoin(users, eq(users.internal_id, userPlans.user_id))
        .leftJoin(planShares, eq(planShares.token, userReceivedPlanShares.share_token))
        .where(eq(userReceivedPlanShares.user_id, owner.internal_id))
        .orderBy(desc(userReceivedPlanShares.last_opened_at)),
    ])

    const eventMeta = await this.loadEventMeta([
      ...sentRows.map(r => r.eventId),
      ...receivedRows.map(r => r.eventId),
    ])

    const receivedEventIds = [...new Set(receivedRows.map(r => r.eventId))]
    const nearestDayByEvent = new Map<string, PlanDayOption | null>()
    if (receivedEventIds.length) {
      const dayRows = await this.database.selectDistinct({
        event_id: booths.event_id,
        weekday: booths.weekday,
      }).from(booths).where(inArray(booths.event_id, receivedEventIds))
      const weekdaysByEvent = new Map<string, string[]>()
      for (const row of dayRows) {
        const list = weekdaysByEvent.get(row.event_id) ?? []
        list.push(row.weekday)
        weekdaysByEvent.set(row.event_id, list)
      }
      for (const eventId of receivedEventIds) {
        const list = weekdaysByEvent.get(eventId) ?? []
        const { days } = eventDays(list)
        nearestDayByEvent.set(eventId, pickNearestDay(days, eventMeta.get(eventId)?.startDate))
      }
    }

    const receivedPlanIds = [...new Set(receivedRows.map(r => r.received.plan_id))]
    const statsByPlanDay = new Map<string, { itemCount: number; purchasedCount: number; totalBudget: number }>()
    if (receivedPlanIds.length) {
      const itemRows = await this.database.select({
        plan_id: userPlanItems.plan_id,
        weekday: booths.weekday,
        enabled: userPlanItems.enabled,
        purchased: userPlanItems.purchased,
        budget: userPlanItems.budget,
      }).from(userPlanItems)
        .innerJoin(booths, eq(booths.id, userPlanItems.booth_id))
        .where(inArray(userPlanItems.plan_id, receivedPlanIds))
      for (const item of itemRows) {
        if (!item.enabled) continue
        const key = `${item.plan_id}:${item.weekday}`
        const stat = statsByPlanDay.get(key) ?? { itemCount: 0, purchasedCount: 0, totalBudget: 0 }
        stat.itemCount += 1
        if (item.purchased) stat.purchasedCount += 1
        stat.totalBudget += item.budget ?? 0
        statsByPlanDay.set(key, stat)
      }
    }

    const sent: SentShareSummary[] = sentRows.map(row => ({
      id: row.share.id,
      planId: row.share.plan_id,
      eventId: row.eventId,
      eventLabel: eventMeta.get(row.eventId)?.label ?? row.eventId,
      token: row.share.token,
      name: row.share.name,
      permission: row.share.permission,
      active: row.share.active,
      createdAt: row.share.created_at.toISOString(),
      updatedAt: row.share.updated_at.toISOString(),
    }))

    const received: ReceivedShareSummary[] = receivedRows.map(row => {
      const nearestDay = nearestDayByEvent.get(row.eventId) ?? null
      const dayWeekday = nearestDay?.weekday ?? ''
      const dayLabel = nearestDay?.label ?? ''
      const stat = statsByPlanDay.get(`${row.received.plan_id}:${dayWeekday}`) ?? { itemCount: 0, purchasedCount: 0, totalBudget: 0 }
      const isLegacy = row.received.share_token === row.legacyShareToken
      const active = row.shareActive === null ? isLegacy : Boolean(row.shareActive)
      return {
        shareToken: row.received.share_token,
        planId: row.received.plan_id,
        eventId: row.eventId,
        eventLabel: eventMeta.get(row.eventId)?.label ?? row.eventId,
        dayWeekday,
        dayLabel,
        ownerUsername: row.ownerUsername,
        shareName: row.shareName ?? null,
        permission: row.sharePermission ?? 'read',
        active,
        itemCount: stat.itemCount,
        purchasedCount: stat.purchasedCount,
        totalBudget: stat.totalBudget,
        lastOpenedAt: row.received.last_opened_at.toISOString(),
      }
    })

    return { received, sent }
  }
}

export type PlanStore = Pick<
  MysqlPlanRepository,
  | 'getByUserAndEvent'
  | 'getOrGenerateByUserAndEvent'
  | 'getByUsernameAndEvent'
  | 'getByShareToken'
  | 'listHiddenStopKeys'
  | 'generateFromRoute'
  | 'syncFromRoute'
  | 'updateItem'
  | 'updateSharedItem'
  | 'bulkSetPurchased'
  | 'bulkSetSharedPurchased'
  | 'reorderItems'
  | 'createShare'
  | 'updateShare'
  | 'deleteShare'
  | 'removeReceivedShare'
  | 'getHub'
>
