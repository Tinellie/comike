import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm'
import { syncColourPriorities } from '../colours/repository.js'
import { db } from '../db/index.js'
import { corporateBooths, userCorporateFavorites, users } from '../db/schema.js'
import { CorporateBoothValidationError } from './service.js'
import type {
  CorporateBoothFavorite,
  CorporateBoothFavoritePatch,
  CorporateBoothRecord,
  CorporateBoothRepository,
} from './types.js'

export class MysqlCorporateBoothRepository implements CorporateBoothRepository {
  async list(eventId?: string): Promise<CorporateBoothRecord[]> {
    if (!db) throw new Error('Database unavailable')
    const base = db.select().from(corporateBooths)
    const rows = eventId
      ? await base.where(eq(corporateBooths.event_id, eventId)).orderBy(asc(corporateBooths.booth_number), asc(corporateBooths.id))
      : await base.orderBy(asc(corporateBooths.booth_number), asc(corporateBooths.id))
    return rows.map(row => ({
      id: row.id,
      event_id: row.event_id,
      booth_name: row.booth_name,
      booth_number: row.booth_number,
      description: row.description ?? null,
      official_url: row.official_url ?? null,
      image: row.image ?? null,
      source_url: row.source_url,
      last_crawled_at: row.last_crawled_at,
    }))
  }

  async findById(id: string): Promise<CorporateBoothRecord | null> {
    if (!db) throw new Error('Database unavailable')
    let rows = await db.select().from(corporateBooths).where(eq(corporateBooths.id, id)).limit(1)
    if (!rows.length) {
      rows = await db.select().from(corporateBooths).where(eq(corporateBooths.booth_number, id)).limit(1)
    }
    const row = rows[0]
    if (!row) return null
    return {
      id: row.id,
      event_id: row.event_id,
      booth_name: row.booth_name,
      booth_number: row.booth_number,
      description: row.description ?? null,
      official_url: row.official_url ?? null,
      image: row.image ?? null,
      source_url: row.source_url,
      last_crawled_at: row.last_crawled_at,
    }
  }

  async syncAll(rows: CorporateBoothRecord[]): Promise<number> {
    if (!db) throw new Error('Database unavailable')
    if (rows.length === 0) return 0
    await db.transaction(async tx => {
      for (const row of rows) {
        await tx
          .insert(corporateBooths)
          .values(row)
          .onDuplicateKeyUpdate({
            set: {
              event_id: sql`VALUES(${corporateBooths.event_id})`,
              booth_name: sql`VALUES(${corporateBooths.booth_name})`,
              booth_number: sql`VALUES(${corporateBooths.booth_number})`,
              description: sql`VALUES(${corporateBooths.description})`,
              official_url: sql`VALUES(${corporateBooths.official_url})`,
              image: sql`VALUES(${corporateBooths.image})`,
              source_url: sql`VALUES(${corporateBooths.source_url})`,
              last_crawled_at: sql`VALUES(${corporateBooths.last_crawled_at})`,
            },
          })
      }
      const ids = rows.map(row => row.id)
      const eventIds = [...new Set(rows.map(row => row.event_id))]
      await tx.delete(corporateBooths).where(
        and(inArray(corporateBooths.event_id, eventIds), notInArray(corporateBooths.id, ids)),
      )
    })
    return rows.length
  }

  async listFavorites(userId: string): Promise<CorporateBoothFavorite[]> {
    if (!db) throw new Error('Database unavailable')
    const [user] = await db.select({ id: users.internal_id }).from(users).where(eq(users.id, userId)).limit(1)
    if (!user) return []
    const rows = await db
      .select({
        boothId: userCorporateFavorites.booth_id,
        boothNumber: corporateBooths.booth_number,
        colour: userCorporateFavorites.colour,
        memo: userCorporateFavorites.memo,
      })
      .from(userCorporateFavorites)
      .leftJoin(corporateBooths, eq(corporateBooths.id, userCorporateFavorites.booth_id))
      .where(eq(userCorporateFavorites.user_id, user.id))
    return rows.map(row => ({
      boothId: row.boothId,
      boothNumber: row.boothNumber ?? null,
      colour: row.colour ?? null,
      memo: row.memo,
    }))
  }

  async getFavorite(id: string, userId: string): Promise<{ colour: string | null; memo: string } | null> {
    if (!db) throw new Error('Database unavailable')
    const [user] = await db.select({ id: users.internal_id }).from(users).where(eq(users.id, userId)).limit(1)
    if (!user) return null
    let [booth] = await db.select({ id: corporateBooths.id }).from(corporateBooths).where(eq(corporateBooths.id, id)).limit(1)
    if (!booth) {
      ;[booth] = await db.select({ id: corporateBooths.id }).from(corporateBooths).where(eq(corporateBooths.booth_number, id)).limit(1)
    }
    const resolvedId = booth?.id ?? id
    const [saved] = await db
      .select({ colour: userCorporateFavorites.colour, memo: userCorporateFavorites.memo })
      .from(userCorporateFavorites)
      .where(and(eq(userCorporateFavorites.user_id, user.id), eq(userCorporateFavorites.booth_id, resolvedId)))
      .limit(1)
    return saved ? { colour: saved.colour ?? null, memo: saved.memo } : null
  }

  async editFavorite(
    id: string,
    userId: string,
    patch: CorporateBoothFavoritePatch,
  ): Promise<{ boothId: string; colour: string | null; memo: string }> {
    if (!db) throw new Error('Database unavailable')
    return db.transaction(async tx => {
      const [user] = await tx.select({ id: users.internal_id }).from(users).where(eq(users.id, userId)).for('update')
      if (!user) throw new Error('收藏用户不存在')
      let [booth] = await tx.select({ id: corporateBooths.id }).from(corporateBooths).where(eq(corporateBooths.id, id)).limit(1)
      if (!booth) {
        ;[booth] = await tx.select({ id: corporateBooths.id }).from(corporateBooths).where(eq(corporateBooths.booth_number, id)).limit(1)
      }
      const resolvedId = booth?.id ?? id
      if (patch.colour) {
        const known = await syncColourPriorities(tx, user.id)
        if (!known.some(entry => entry.colour === patch.colour)) {
          throw new CorporateBoothValidationError('请选择已有收藏颜色')
        }
      }
      await tx
        .insert(userCorporateFavorites)
        .values({
          user_id: user.id,
          booth_id: resolvedId,
          colour: patch.colour ?? null,
          memo: patch.memo ?? '',
        })
        .onDuplicateKeyUpdate({ set: patch })
      const [saved] = await tx
        .select({ colour: userCorporateFavorites.colour, memo: userCorporateFavorites.memo })
        .from(userCorporateFavorites)
        .where(and(eq(userCorporateFavorites.user_id, user.id), eq(userCorporateFavorites.booth_id, resolvedId)))
        .limit(1)
      return {
        boothId: resolvedId,
        colour: saved?.colour ?? null,
        memo: saved?.memo ?? '',
      }
    })
  }
}
