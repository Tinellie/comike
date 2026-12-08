import { desc, eq, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import { events } from '../db/schema.js'
import type { EventRecord, NewEventRecord } from '../db/schema.js'

export interface EventStore {
  list(): Promise<EventRecord[]>
  getById(id: string): Promise<EventRecord | null>
  upsert(record: NewEventRecord): Promise<EventRecord>
}

export function eventEndCutoffJstMs(endDate: string): number {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/.test(endDate)) {
    throw new Error(`无效的活动结束日期：${endDate}`)
  }
  return Date.parse(`${endDate}T23:59:59.999+09:00`)
}

export function isPublishedBeforeEventEnd(publishedAt: Date | string, endDate: string): boolean {
  const publishedMs = publishedAt instanceof Date ? publishedAt.getTime() : Date.parse(publishedAt)
  if (!Number.isFinite(publishedMs)) return false
  return publishedMs <= eventEndCutoffJstMs(endDate)
}

export function formatJstTimestamp(date: Date): string {
  const jst = new Date(date.getTime() + 9 * 60 * 60_000)
  return `${jst.toISOString().slice(0, 19).replace('T', ' ')}+09:00`
}

export class MysqlEventStore implements EventStore {
  private readonly connection: Pick<NonNullable<typeof db>, 'select' | 'insert'> | undefined

  constructor(connection?: Pick<NonNullable<typeof db>, 'select' | 'insert'>) {
    this.connection = connection
  }

  private get database() {
    const connection = this.connection ?? db
    if (!connection) throw new Error('DATABASE_URL is not configured')
    return connection
  }

  async list(): Promise<EventRecord[]> {
    return this.database.select().from(events).orderBy(desc(events.start_date), events.id)
  }

  async getById(id: string): Promise<EventRecord | null> {
    const [row] = await this.database.select().from(events).where(eq(events.id, id)).limit(1)
    return row ?? null
  }

  async upsert(record: NewEventRecord): Promise<EventRecord> {
    await this.database.insert(events).values(record).onDuplicateKeyUpdate({
      set: {
        series_code: record.series_code,
        branch_code: record.branch_code ?? null,
        edition_code: record.edition_code,
        name: record.name,
        short_name: record.short_name,
        start_date: record.start_date,
        end_date: record.end_date,
        venue_id: record.venue_id ?? null,
        catalog_prefix: sql`coalesce(${record.catalog_prefix ?? null}, ${events.catalog_prefix})`,
        has_data: sql`(${events.has_data} or ${Boolean(record.has_data)})`,
      },
    })
    const saved = await this.getById(record.id)
    if (!saved) throw new Error(`保存活动 ${record.id} 失败`)
    return saved
  }
}
