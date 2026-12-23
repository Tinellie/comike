import { asc, eq, notInArray, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import { corporateBooths } from '../db/schema.js'
import type { CorporateBoothRecord, CorporateBoothRepository } from './types.js'

export class MysqlCorporateBoothRepository implements CorporateBoothRepository {
  async list(): Promise<CorporateBoothRecord[]> {
    if (!db) throw new Error('Database unavailable')
    const rows = await db
      .select()
      .from(corporateBooths)
      .orderBy(asc(corporateBooths.booth_number), asc(corporateBooths.id))
    return rows.map(row => ({
      id: row.id,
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
      await tx.delete(corporateBooths).where(notInArray(corporateBooths.id, ids))
    })
    return rows.length
  }
}
