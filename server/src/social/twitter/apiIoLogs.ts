import { desc, gte } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { twitterApiIoLogs } from '../../db/schema.js'

export type TwitterApiIoLogStatus = 'succeeded' | 'failed'
export type TwitterApiIoMetricsRange = '1h' | '24h'

export interface TwitterApiIoLogEntry {
  summary: string
  createdAt: Date
  creditsUsed: number
  status: TwitterApiIoLogStatus
  resultCount: number
  errorMessage?: string | null
}

export interface TwitterApiIoLogRecord extends TwitterApiIoLogEntry {
  id: number
  errorMessage: string | null
}

export interface TwitterApiIoMetricBucket {
  label: string
  startAt: string
  calls: number
  credits: number
}

export interface TwitterApiIoMetrics {
  range: TwitterApiIoMetricsRange
  totalCalls: number
  totalCredits: number
  buckets: TwitterApiIoMetricBucket[]
  recent: {
    id: number
    summary: string
    createdAt: string
    creditsUsed: number
    status: TwitterApiIoLogStatus
    resultCount: number
    errorMessage: string | null
  }[]
}

export interface TwitterApiIoLogStore {
  record(entry: TwitterApiIoLogEntry): Promise<void>
  since(cutoff: Date): Promise<TwitterApiIoLogRecord[]>
  recent(limit?: number): Promise<TwitterApiIoLogRecord[]>
}

export class MysqlTwitterApiIoLogStore implements TwitterApiIoLogStore {
  private get database() {
    if (!db) throw new Error('DATABASE_URL is not configured')
    return db
  }

  async record(entry: TwitterApiIoLogEntry): Promise<void> {
    await this.database.insert(twitterApiIoLogs).values({
      summary: entry.summary.slice(0, 255),
      created_at: entry.createdAt,
      credits_used: Math.max(0, Math.floor(entry.creditsUsed)),
      status: entry.status,
      result_count: Math.max(0, Math.floor(entry.resultCount)),
      error_message: entry.errorMessage ? entry.errorMessage.slice(0, 500) : null,
    })
  }

  async since(cutoff: Date): Promise<TwitterApiIoLogRecord[]> {
    const rows = await this.database.select().from(twitterApiIoLogs)
      .where(gte(twitterApiIoLogs.created_at, cutoff))
      .orderBy(desc(twitterApiIoLogs.created_at), desc(twitterApiIoLogs.id))
    return rows.map(row => ({
      id: row.id,
      summary: row.summary,
      createdAt: row.created_at,
      creditsUsed: row.credits_used,
      status: row.status === 'failed' ? 'failed' : 'succeeded',
      resultCount: row.result_count,
      errorMessage: row.error_message ?? null,
    }))
  }

  async recent(limit = 20): Promise<TwitterApiIoLogRecord[]> {
    const rows = await this.database.select().from(twitterApiIoLogs)
      .orderBy(desc(twitterApiIoLogs.created_at), desc(twitterApiIoLogs.id))
      .limit(limit)
    return rows.map(row => ({
      id: row.id,
      summary: row.summary,
      createdAt: row.created_at,
      creditsUsed: row.credits_used,
      status: row.status === 'failed' ? 'failed' : 'succeeded',
      resultCount: row.result_count,
      errorMessage: row.error_message ?? null,
    }))
  }
}

function formatBucketLabel(date: Date, range: TwitterApiIoMetricsRange): string {
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return range === '24h' ? `${hh}:00` : `${hh}:${mm}`
}

export function aggregateTwitterApiIoMetrics(
  records: readonly TwitterApiIoLogRecord[],
  range: TwitterApiIoMetricsRange,
  now = new Date(),
  recentRecords: readonly TwitterApiIoLogRecord[] = records.slice(0, 20),
): TwitterApiIoMetrics {
  const bucketMs = range === '24h' ? 60 * 60_000 : 5 * 60_000
  const bucketCount = range === '24h' ? 24 : 12
  const currentBucketEnd = Math.floor(now.getTime() / bucketMs) * bucketMs + bucketMs
  const windowStart = currentBucketEnd - bucketCount * bucketMs
  const buckets: TwitterApiIoMetricBucket[] = Array.from({ length: bucketCount }, (_, index) => {
    const start = new Date(windowStart + index * bucketMs)
    return { label: formatBucketLabel(start, range), startAt: start.toISOString(), calls: 0, credits: 0 }
  })

  let totalCalls = 0
  let totalCredits = 0
  for (const record of records) {
    const ts = record.createdAt.getTime()
    if (ts < windowStart || ts >= currentBucketEnd) continue
    const index = Math.floor((ts - windowStart) / bucketMs)
    const bucket = buckets[index]
    if (!bucket) continue
    bucket.calls += 1
    bucket.credits += record.creditsUsed
    totalCalls += 1
    totalCredits += record.creditsUsed
  }

  return {
    range,
    totalCalls,
    totalCredits,
    buckets,
    recent: recentRecords.slice(0, 20).map(record => ({
      id: record.id,
      summary: record.summary,
      createdAt: record.createdAt.toISOString(),
      creditsUsed: record.creditsUsed,
      status: record.status,
      resultCount: record.resultCount,
      errorMessage: record.errorMessage,
    })),
  }
}
