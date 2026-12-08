import { sql } from 'drizzle-orm'
import { db, pool } from '../db/index.js'
import { events } from '../db/schema.js'
import { RECENT_EVENTS } from './seedData.js'

export async function seedEvents(connection = db) {
  if (!connection) throw new Error('DATABASE_URL is not configured')
  for (const record of RECENT_EVENTS) {
    await connection.insert(events).values(record).onDuplicateKeyUpdate({
      set: {
        series_code: record.series_code,
        branch_code: record.branch_code,
        edition_code: record.edition_code,
        name: record.name,
        short_name: record.short_name,
        start_date: record.start_date,
        end_date: record.end_date,
        venue_id: record.venue_id,
        catalog_prefix: sql`coalesce(${record.catalog_prefix}, ${events.catalog_prefix})`,
        has_data: sql`(${events.has_data} or ${record.has_data})`,
      },
    })
  }
  return RECENT_EVENTS.length
}

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('/events/seed.ts')
  || process.argv[1]?.replace(/\\/g, '/').endsWith('/events/seed.js')

if (isMain) {
  try {
    const count = await seedEvents()
    console.info(`Seeded ${count} events into database.`)
  } finally {
    await pool?.end()
  }
}
