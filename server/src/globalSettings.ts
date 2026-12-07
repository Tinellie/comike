import { eq } from 'drizzle-orm'
import { db } from './db/index.js'
import { globalSettings } from './db/schema.js'

export interface GlobalSettings {
  activityLogEnabled: boolean
  twitterApiIoCredits: number | null
  twitterApiIoMaxCredits: number | null
  twitterApiIoCreditsUpdatedAt: Date | null
}

export interface GlobalSettingsStore {
  read(): Promise<GlobalSettings>
  setActivityLogEnabled(enabled: boolean): Promise<void>
  updateTwitterApiIoCredits(credits: number, maxCredits?: number, updatedAt?: Date): Promise<GlobalSettings>
}

export function roundUpCreditsToThousand(credits: number): number {
  const safe = Math.max(0, Math.floor(credits))
  return safe === 0 ? 0 : Math.ceil(safe / 1000) * 1000
}

export class MysqlGlobalSettingsStore implements GlobalSettingsStore {
  private get database() {
    if (!db) throw new Error('DATABASE_URL is not configured')
    return db
  }

  private async ensureRow() {
    await this.database.insert(globalSettings)
      .values({ id: 1, activity_log_enabled: false })
      .onDuplicateKeyUpdate({ set: { id: 1 } })
  }

  async read(): Promise<GlobalSettings> {
    await this.ensureRow()
    const [row] = await this.database.select().from(globalSettings).where(eq(globalSettings.id, 1)).limit(1)
    return {
      activityLogEnabled: Boolean(row?.activity_log_enabled),
      twitterApiIoCredits: row?.twitterapi_io_credits ?? null,
      twitterApiIoMaxCredits: row?.twitterapi_io_max_credits ?? null,
      twitterApiIoCreditsUpdatedAt: row?.twitterapi_io_credits_updated_at ?? null,
    }
  }

  async setActivityLogEnabled(enabled: boolean): Promise<void> {
    await this.ensureRow()
    await this.database.update(globalSettings)
      .set({ activity_log_enabled: enabled })
      .where(eq(globalSettings.id, 1))
  }

  async updateTwitterApiIoCredits(credits: number, maxCredits?: number, updatedAt = new Date()): Promise<GlobalSettings> {
    await this.ensureRow()
    const current = await this.read()
    const baseMax = maxCredits ?? current.twitterApiIoMaxCredits
    const resolvedMax = baseMax === null || credits > baseMax ? roundUpCreditsToThousand(credits) : baseMax
    await this.database.update(globalSettings).set({
      twitterapi_io_credits: credits,
      twitterapi_io_max_credits: resolvedMax,
      twitterapi_io_credits_updated_at: updatedAt,
    }).where(eq(globalSettings.id, 1))
    return {
      ...current,
      twitterApiIoCredits: credits,
      twitterApiIoMaxCredits: resolvedMax,
      twitterApiIoCreditsUpdatedAt: updatedAt,
    }
  }
}
