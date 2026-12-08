import { desc, eq, inArray, sql } from 'drizzle-orm'
import { db, checkDatabase } from '../db/index.js'
import { booths, circles, circleListCache, crawlJobs, mapVacancies, mapVacancyRegions, mapGenres, mapGenreRegions } from '../db/schema.js'
import type { Booth, BoothRow, Circle } from '../db/schema.js'
import type { CircleListCache, CrawlJob, JobRepository } from './types.js'
import { nameReading } from '../booths/reading.js'
import { buildVirtualCircleId } from '../circles/virtualId.js'

function database() {
  if (!db) throw new Error('DATABASE_URL is not configured; run db:init before crawling')
  return db
}

export class MysqlJobRepository implements JobRepository {
  async check() {
    await checkDatabase()
    await database().select({ id: booths.id }).from(booths).limit(1)
    await database().select({ id: crawlJobs.id }).from(crawlJobs).limit(1)
    await database().select({ id: circleListCache.id }).from(circleListCache).limit(1)
  }

  async load(): Promise<CrawlJob | null> {
    const [row] = await database().select().from(crawlJobs).orderBy(desc(crawlJobs.updated_at)).limit(1)
    if (!row) return null
    const job: CrawlJob = JSON.parse(row.state)
    if (!job.id || !Array.isArray(job.ids) || !Array.isArray(job.completedIds) || !job.failures) {
      throw new Error('Invalid persisted crawler job')
    }
    return job
  }

  async save(job: CrawlJob) {
    const value = { id: job.id, state: JSON.stringify(job), updated_at: new Date(job.updatedAt) }
    await database().insert(crawlJobs).values(value).onDuplicateKeyUpdate({ set: value })
  }

  async saveBooth(booth: Booth) {
    booth.circle_name_reading = await nameReading(booth.circle_name)
    await database().transaction(async tx => {
      let circleId = booth.circle_id?.trim() || ''
      if (!circleId) {
        const base = buildVirtualCircleId(booth.id)
        const existing = await tx.select({ circle_id: circles.circle_id }).from(circles)
          .where(sql`${circles.circle_id} like ${`${base}%`}`)
        const taken = new Set(existing.map(row => row.circle_id))
        circleId = buildVirtualCircleId(booth.id, candidate => taken.has(candidate))
      }
      booth.circle_id = circleId
      const circleRecord: Circle = {
        circle_id: circleId,
        circle_name: booth.circle_name,
        circle_name_reading: booth.circle_name_reading ?? null,
        author_name: booth.author_name ?? null,
        genre: booth.genre ?? null,
        genre_code: booth.genre_code ?? null,
        pixiv_id: booth.pixiv_id ?? null,
        twitter_id: booth.twitter_id ?? null,
        circle_appeal: booth.circle_appeal ?? null,
        tags: booth.tags ?? null,
        images: booth.images,
      }
      await tx.insert(circles).values(circleRecord).onDuplicateKeyUpdate({ set: {
        pixiv_images_updated_at: sql`if(${circles.pixiv_id} <=> ${circleRecord.pixiv_id ?? null}, ${circles.pixiv_images_updated_at}, null)`,
        twitter_images_updated_at: sql`if(lower(${circles.twitter_id}) <=> lower(${circleRecord.twitter_id ?? null}), ${circles.twitter_images_updated_at}, null)`,
        shinagaki_updated_at: sql`if(lower(${circles.twitter_id}) <=> lower(${circleRecord.twitter_id ?? null}), ${circles.shinagaki_updated_at}, null)`,
        twitter_number_id: sql`if(lower(${circles.twitter_id}) <=> lower(${circleRecord.twitter_id ?? null}), ${circles.twitter_number_id}, null)`,
        ...circleRecord,
      } })
      const boothRecord: BoothRow = {
        id: booth.id,
        event_id: booth.event_id,
        comiket: booth.comiket,
        weekday: booth.weekday,
        hall: booth.hall,
        island_code: booth.island_code,
        booth_number: booth.booth_number,
        booth_suffix: booth.booth_suffix ?? null,
        circle_id: circleId,
        source_url: booth.source_url,
        last_crawled_at: booth.last_crawled_at,
      }
      await tx.insert(booths).values(boothRecord).onDuplicateKeyUpdate({ set: boothRecord })
    })
  }

  async resetRecords() {
    return database().transaction(async transaction => {
      const [deleted] = await transaction.delete(booths)
      await transaction.delete(mapVacancies)
      await transaction.delete(mapVacancyRegions)
      await transaction.delete(mapGenreRegions)
      await transaction.delete(mapGenres)
      await transaction.delete(crawlJobs)
      return deleted.affectedRows
    })
  }

  async loadList(): Promise<CircleListCache | null> {
    const [row] = await database().select().from(circleListCache).where(eq(circleListCache.id, 'syllabary')).limit(1)
    if (row) {
      const cache: CircleListCache = JSON.parse(row.state)
      this.validateList(cache)
      return cache
    }
    const [previous] = await database().select().from(crawlJobs)
      .where(sql`JSON_EXTRACT(${crawlJobs.state}, '$.listComplete') = true`)
      .orderBy(desc(crawlJobs.updated_at)).limit(1)
    if (!previous) return null
    const job: CrawlJob = JSON.parse(previous.state)
    const cache = { ids: job.ids, eventId: job.eventId, comiket: job.comiket, completedAt: job.updatedAt }
    await this.saveList(cache)
    return cache
  }

  private validateList(cache: CircleListCache) {
    if (!cache || !Array.isArray(cache.ids) || !cache.ids.length
      || !cache.ids.every(id => typeof id === 'string' && /^\d+$/.test(id))
      || new Set(cache.ids).size !== cache.ids.length
      || (cache.eventId !== null && (typeof cache.eventId !== 'string' || !/^\d+$/.test(cache.eventId)))
      || (cache.comiket !== null && (!Number.isSafeInteger(cache.comiket) || cache.comiket < 1))
      || typeof cache.completedAt !== 'string' || !Number.isFinite(Date.parse(cache.completedAt))) {
      throw new Error('完整社团列表缓存损坏，请检查数据库中的 circle_list_cache')
    }
  }

  async saveList(cache: CircleListCache) {
    this.validateList(cache)
    const value = { id: 'syllabary', state: JSON.stringify(cache) }
    await database().insert(circleListCache).values(value).onDuplicateKeyUpdate({ set: value })
  }

  async savedBooths(ids: string[]) {
    const records: { id: string; event_id: string; comiket: number }[] = []
    for (let offset = 0; offset < ids.length; offset += 1000) {
      records.push(...await database().select({
        id: booths.id, event_id: booths.event_id, comiket: booths.comiket,
      }).from(booths).where(inArray(booths.id, ids.slice(offset, offset + 1000))))
    }
    const [sampleRow] = records.length
      ? await database().select({ booth: booths, circle: circles })
        .from(booths).innerJoin(circles, eq(circles.circle_id, booths.circle_id))
        .where(eq(booths.id, records[0]!.id)).limit(1)
      : []
    const sample: Booth | null = sampleRow ? { ...sampleRow.circle, ...sampleRow.booth } : null
    return { records, sample }
  }
}
