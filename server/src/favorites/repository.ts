import { and, count, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import { booths, userFavorites, users } from '../db/schema.js'
import type { Favorite } from './parser.js'
import { syncColourPriorities } from '../colours/repository.js'

export interface FavoritesStore {
  count(userId: string): Promise<number>
  replace(userId: string, entries: Favorite[]): Promise<void>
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

  async count(userId: string): Promise<number> {
    const [result] = await this.database.select({ count: count() }).from(userFavorites)
      .innerJoin(users, eq(users.internal_id, userFavorites.user_id)).where(and(eq(users.id, userId), isNotNull(userFavorites.colour)))
    return result?.count ?? 0
  }

  async replace(userId: string, entries: Favorite[]): Promise<void> {
    await this.database.transaction(async tx => {
      const [user] = await tx.select({ id: users.internal_id }).from(users).where(eq(users.id, userId)).for('update')
      if (!user) throw new Error('Import user no longer exists')
      await tx.delete(userFavorites).where(eq(userFavorites.user_id, user.id))
      for (let offset = 0; offset < entries.length; offset += 500) {
        await tx.insert(userFavorites).values(entries.slice(offset, offset + 500).map(entry => ({
          user_id: user.id, booth_id: entry.boothId, colour: entry.colour, memo: entry.memo,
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
        const rows = await tx.select({ id: booths.id }).from(booths).leftJoin(userFavorites, and(
          eq(userFavorites.booth_id, booths.id), eq(userFavorites.user_id, user.id),
        )).where(and(inArray(sql`lower(trim(${booths.twitter_id}))`, names.slice(offset, offset + 500)),
          isNull(userFavorites.colour)))
        ids.push(...rows.map(row => row.id))
      }
      if (!ids.length) return 0
      await syncColourPriorities(tx, user.id)
      for (let offset = 0; offset < ids.length; offset += 500) {
        await tx.insert(userFavorites).values(ids.slice(offset, offset + 500).map(id => ({
          user_id: user.id, booth_id: id, colour: '#808080', memo: '',
        }))).onDuplicateKeyUpdate({ set: { colour: '#808080' } })
      }
      await syncColourPriorities(tx, user.id)
      return ids.length
    })
  }
}
