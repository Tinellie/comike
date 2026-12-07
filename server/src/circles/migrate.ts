import mysql from 'mysql2/promise'
import { initializeDatabase } from '../db/initialize.js'

interface PreAudit {
  booths: number
  hasCircleId: number
  missingCircleId: number
  distinctCircleIds: number
  favorites: number
}

interface PostAudit {
  booths: number
  circles: number
  virtualCircles: number
  danglingBooths: number
  favorites: number
  boothColumns: string[]
}

async function main() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not configured')

  const conn = await mysql.createConnection(url)
  let pre: PreAudit | null = null
  try {
    const [cols] = await conn.query<mysql.RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'booths'`,
    )
    const colNames = new Set(cols.map(row => String(row.COLUMN_NAME)))
    if (colNames.has('circle_name')) {
      const [[b]] = await conn.query<mysql.RowDataPacket[]>(`
        SELECT
          COUNT(*) AS booths,
          COUNT(NULLIF(TRIM(circle_id), '')) AS hasCircleId,
          COUNT(*) - COUNT(NULLIF(TRIM(circle_id), '')) AS missingCircleId,
          COUNT(DISTINCT NULLIF(TRIM(circle_id), '')) AS distinctCircleIds
        FROM booths
      `)
      const [[f]] = await conn.query<mysql.RowDataPacket[]>('SELECT COUNT(*) AS favorites FROM user_favorites')
      pre = {
        booths: Number(b!.booths),
        hasCircleId: Number(b!.hasCircleId),
        missingCircleId: Number(b!.missingCircleId),
        distinctCircleIds: Number(b!.distinctCircleIds),
        favorites: Number(f!.favorites),
      }
      console.info('Pre-migration audit:', pre)
    } else {
      console.info('booths table is already on the split schema; verifying migrations and integrity...')
    }
  } finally {
    await conn.end()
  }

  await initializeDatabase(url)

  const verify = await mysql.createConnection(url)
  try {
    const [[b]] = await verify.query<mysql.RowDataPacket[]>('SELECT COUNT(*) AS booths FROM booths')
    const [[c]] = await verify.query<mysql.RowDataPacket[]>(`
      SELECT
        COUNT(*) AS circles,
        SUM(CASE WHEN circle_id REGEXP '^000[0-9]+[0-9a-z]?$' THEN 1 ELSE 0 END) AS virtualCircles
      FROM circles
    `)
    const [[dangling]] = await verify.query<mysql.RowDataPacket[]>(`
      SELECT COUNT(*) AS danglingBooths
      FROM booths b
      LEFT JOIN circles c ON c.circle_id = b.circle_id
      WHERE c.circle_id IS NULL
    `)
    const [[f]] = await verify.query<mysql.RowDataPacket[]>('SELECT COUNT(*) AS favorites FROM user_favorites')
    const [boothCols] = await verify.query<mysql.RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'booths'
       ORDER BY ORDINAL_POSITION`,
    )
    const post: PostAudit = {
      booths: Number(b!.booths),
      circles: Number(c!.circles),
      virtualCircles: Number(c!.virtualCircles ?? 0),
      danglingBooths: Number(dangling!.danglingBooths),
      favorites: Number(f!.favorites),
      boothColumns: boothCols.map(row => String(row.COLUMN_NAME)),
    }
    console.info('Post-migration audit:', post)
    if (post.danglingBooths !== 0) throw new Error(`Found ${post.danglingBooths} booths pointing to missing circles!`)
    if (pre && post.booths !== pre.booths) throw new Error(`Booth count mismatch: before=${pre.booths}, after=${post.booths}`)
    if (pre && post.circles < pre.distinctCircleIds + pre.missingCircleId) {
      throw new Error(`Circle count smaller than expected: after=${post.circles}`)
    }
  } finally {
    await verify.end()
  }
}

await main()
