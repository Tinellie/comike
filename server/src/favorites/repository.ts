import { and, count, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import { booths, circles, userFavorites, users } from '../db/schema.js'
import type { Favorite } from './parser.js'
import { syncColourPriorities } from '../colours/repository.js'
import { buildVirtualCircleId } from '../circles/virtualId.js'

export interface FavoritesStore {
  count(userId: string): Promise<number>
  replace(userId: string, entries: Favorite[]): Promise<void>
  resolveCircleIds?(boothIds: string[]): Promise<Map<string, string>>
}
export interface TwitterFavoritesStore {
  addTwitterFollowing(userId: string, usernames: string[]): Promise<number>
}

function database() {
  if (!db) throw new Error('DATABASE_URL is not configured')
  return db
}

export class MysqlFavoritesStore implements FavoritesStore, TwitterFavoritesStore {
  private readonly connection: Pick<NonNullable<typeof db>, 'select' | 'transaction'> | undefined

  constructor(connection?: Pick<NonNullable<typeof db>, 'select' | 'transaction'>) {
    this.connection = connection
  }

  private get database() { return this.connection ?? database() }

  async resolveCircleIds(boothIds: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>()
    const unique = [...new Set(boothIds)]
    for (let offset = 0; offset < unique.length; offset += 500) {
      const rows = await this.database.select({ id: booths.id, circleId: booths.circle_id }).from(booths)
        .where(inArray(booths.id, unique.slice(offset, offset + 500)))
      for (const row of rows) {
        if (row.circleId) map.set(row.id, row.circleId)
      }
    }
    return map
  }

  async count(userId: string): Promise<number> {
    const [result] = await this.database.select({ count: count() }).from(userFavorites)
      .innerJoin(users, eq(users.internal_id, userFavorites.user_id)).where(and(eq(users.id, userId), isNotNull(userFavorites.colour)))
    return result?.count ?? 0
  }

  async replace(userId: string, entries: Favorite[]): Promise<void> {
    await this.database.transaction(async tx => {
      const [user] = await tx.select({ id: users.internal_id }).from(users).where(eq(users.id, userId)).for('update')
      if (!user) throw new Error('Import user no longer exists')
      const unresolvedBoothIds = entries.filter(entry => !entry.circleId).map(entry => entry.boothId)
      const boothCircleMap = new Map<string, string>()
      for (let offset = 0; offset < unresolvedBoothIds.length; offset += 500) {
        const rows = await tx.select({ id: booths.id, circleId: booths.circle_id }).from(booths)
          .where(inArray(booths.id, unresolvedBoothIds.slice(offset, offset + 500)))
        for (const row of rows) boothCircleMap.set(row.id, row.circleId)
      }
      const deduped = new Map<string, { circleId: string; colour: string; memo: string }>()
      for (const entry of entries) {
        const circleId = entry.circleId?.trim() || boothCircleMap.get(entry.boothId) || buildVirtualCircleId(entry.boothId)
        const existing = deduped.get(circleId)
        if (!existing) {
          deduped.set(circleId, { circleId, colour: entry.colour, memo: entry.memo })
        } else if (!existing.memo && entry.memo) {
          existing.memo = entry.memo
        }
      }
      const resolved = [...deduped.values()]
      await tx.delete(userFavorites).where(eq(userFavorites.user_id, user.id))
      for (let offset = 0; offset < resolved.length; offset += 500) {
        await tx.insert(userFavorites).values(resolved.slice(offset, offset + 500).map(entry => ({
          user_id: user.id, circle_id: entry.circleId, colour: entry.colour, memo: entry.memo,
        })))
      }
      await syncColourPriorities(tx, user.id)
    })
  }

  async addTwitterFollowing(userId: string, usernames: string[]): Promise<number> {
    if (usernames.some(username => !/^[a-zA-Z0-9_]{1,15}$/.test(username))) throw new Error('Twitter 关注用户名无效')
    const names = [...new Set(usernames.map(username => username.toLowerCase()))]
    return this.database.transaction(async tx => {
      const [user] = await tx.select({ id: users.internal_id }).from(users).where(eq(users.id, userId)).for('update')
      if (!user) throw new Error('Import user no longer exists')
      const ids: string[] = []
      for (let offset = 0; offset < names.length; offset += 500) {
        const rows = await tx.select({ id: circles.circle_id }).from(circles).leftJoin(userFavorites, and(
          eq(userFavorites.circle_id, circles.circle_id), eq(userFavorites.user_id, user.id),
        )).where(and(inArray(sql`lower(trim(${circles.twitter_id}))`, names.slice(offset, offset + 500)),
          isNull(userFavorites.colour)))
        ids.push(...rows.map(row => row.id))
      }
      const uniqueIds = [...new Set(ids)]
      if (!uniqueIds.length) return 0
      await syncColourPriorities(tx, user.id)
      for (let offset = 0; offset < uniqueIds.length; offset += 500) {
        await tx.insert(userFavorites).values(uniqueIds.slice(offset, offset + 500).map(id => ({
          user_id: user.id, circle_id: id, colour: '#808080', memo: '',
        }))).onDuplicateKeyUpdate({ set: { colour: '#808080' } })
      }
      await syncColourPriorities(tx, user.id)
      return uniqueIds.length
    })
  }
}
