import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/mysql-core'
import { db } from '../../db/index.js'
import { booths, circles, events, imagesTwitter, shinagakiHistoryChecks, socialImageLists, userFavorites, users } from '../../db/schema.js'
import type { TwitterImage } from './source.js'
import { boothImageNames } from '../../booths/images.js'

export interface TwitterBooth {
  id: string
  username: string | null
  numberId: string | null
  updatedAt: Date | null
  shinagakiUpdatedAt: Date | null
}
export interface ShinagakiBatchBooth {
  id: string
  name: string
  username: string
  imageUrl: string | null
}
export type ShinagakiIndicatorStatus = 'history' | 'latest_release' | 'latest'
export interface ShinagakiIndicator {
  status: ShinagakiIndicatorStatus
  count: number
}
export interface TwitterStore {
  booth(id: string): Promise<TwitterBooth | null>
  isFavorite(userId: string, boothId: string): Promise<boolean>
  favorites(userId: string, missingOnly: boolean): Promise<string[]>
  shinagakiFavorites(userId: string): Promise<ShinagakiBatchBooth[]>
  shinagakiIndicators(userId: string, eventId?: string): Promise<Record<string, ShinagakiIndicator>>
  markShinagakiLatestChecked(numberId: string, date: Date): Promise<void>
  hasShinagakiHistoryCheck(numberId: string, eventKey: string): Promise<boolean>
  markShinagakiHistoryChecked(numberId: string, eventKey: string, date: Date): Promise<void>
  clearShinagakiHistoryChecks(userId: string): Promise<number>
  resolve(username: string, numberId: string): Promise<void>
  images(numberId: string): Promise<string[]>
  replace(numberId: string, images: TwitterImage[]): Promise<void>
  complete(numberId: string, images: TwitterImage[], date: Date): Promise<void>
}
export function uniqueTwitterAccounts(rows: { id: string; username: string; numberId: string | null }[]) {
  const parents = rows.map((_, index) => index)
  const usernames = new Map<string, number>(), numbers = new Map<string, number>()
  const root = (index: number): number => {
    while (parents[index] !== index) index = parents[index]!
    return index
  }
  rows.forEach((row, index) => {
    const username = row.username.toLowerCase()
    const matches = [usernames.get(username), row.numberId ? numbers.get(row.numberId) : undefined]
    for (const match of matches) if (match !== undefined) parents[root(index)] = root(match)
    usernames.set(username, index)
    if (row.numberId) numbers.set(row.numberId, index)
  })
  const selected = new Set<number>()
  return rows.flatMap((row, index) => {
    const group = root(index)
    if (selected.has(group)) return []
    selected.add(group)
    return [row.id]
  })
}
export class MysqlTwitterStore implements TwitterStore {
  private get database() {
    if (!db) throw new Error('DATABASE_URL is not configured')
    return db
  }
  async booth(id: string) {
    const [row] = await this.database.select({
      id: booths.id, username: circles.twitter_id, numberId: circles.twitter_number_id,
      updatedAt: circles.twitter_images_updated_at, shinagakiUpdatedAt: circles.shinagaki_updated_at,
    }).from(booths).innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .where(eq(booths.id, id)).limit(1)
    return row ?? null
  }
  async isFavorite(userId: string, boothId: string) {
    const rows = await this.database.select({ id: booths.id }).from(booths)
      .innerJoin(userFavorites, eq(userFavorites.circle_id, booths.circle_id))
      .innerJoin(users, eq(users.internal_id, userFavorites.user_id))
      .where(and(eq(users.id, userId), eq(booths.id, boothId), isNotNull(userFavorites.colour))).limit(1)
    return rows.length > 0
  }
  async favorites(userId: string, missingOnly: boolean) {
    const rows = await this.database.select({ id: sql<string>`min(${booths.id})` }).from(userFavorites)
      .innerJoin(users, eq(users.internal_id, userFavorites.user_id))
      .innerJoin(booths, eq(booths.circle_id, userFavorites.circle_id))
      .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .where(and(eq(users.id, userId), isNotNull(userFavorites.colour), sql`${circles.twitter_id} is not null and ${circles.twitter_id} <> ''`,
        missingOnly ? isNull(circles.twitter_images_updated_at) : undefined))
      .groupBy(sql`coalesce(${circles.twitter_number_id}, lower(${circles.twitter_id}))`).orderBy(sql`min(${circles.twitter_id})`)
    return rows.map(row => row.id)
  }
  async shinagakiFavorites(userId: string) {
    const rows = await this.database.select({
      id: booths.id, name: circles.circle_name, username: circles.twitter_id, numberId: circles.twitter_number_id,
      images: circles.images, comiket: booths.comiket,
    })
      .from(userFavorites).innerJoin(users, eq(users.internal_id, userFavorites.user_id))
      .innerJoin(booths, eq(booths.circle_id, userFavorites.circle_id))
      .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .where(and(eq(users.id, userId), isNotNull(userFavorites.colour),
        sql`${circles.twitter_id} is not null and ${circles.twitter_id} <> ''`))
      .orderBy(asc(booths.id))
    const accounts = rows.flatMap(row => row.username ? [{ ...row, username: row.username }] : [])
    const selected = new Set(uniqueTwitterAccounts(accounts))
    return accounts.filter(row => selected.has(row.id)).map(row => {
      const image = boothImageNames(row)[0]
      return { id: row.id, name: row.name, username: row.username, imageUrl: image ? `/api/booths/images/c${row.comiket}/${image}` : null }
    })
  }
  async shinagakiIndicators(userId: string, eventId?: string) {
    let resolvedEventCode: string | undefined
    if (eventId) {
      const [matched] = await this.database.select({ id: events.id }).from(events)
        .where(sql`${events.id} = ${eventId} or ${events.catalog_prefix} = ${eventId}`).limit(1)
      resolvedEventCode = matched?.id ?? eventId
    } else {
      const [active] = await this.database.select({ id: events.id }).from(events)
        .where(eq(events.has_data, true)).orderBy(desc(events.start_date), events.id).limit(1)
      resolvedEventCode = active?.id
    }

    const history = alias(socialImageLists, 'shinagaki_history')
    const legacy = alias(socialImageLists, 'shinagaki_legacy')
    const latest = alias(socialImageLists, 'shinagaki_latest')
    const rows = await this.database.select({
      id: booths.id, comiket: booths.comiket,
      username: circles.twitter_id, numberId: circles.twitter_number_id,
      historyImages: history.images, legacyImages: legacy.images, latestImages: latest.images,
    }).from(userFavorites)
      .innerJoin(users, eq(users.internal_id, userFavorites.user_id))
      .innerJoin(booths, eq(booths.circle_id, userFavorites.circle_id))
      .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .leftJoin(history, and(eq(history.artist_id, circles.twitter_number_id), eq(history.provider, 'shinagaki-v2')))
      .leftJoin(legacy, and(eq(legacy.artist_id, circles.twitter_number_id), eq(legacy.provider, 'shinagaki')))
      .leftJoin(latest, and(eq(latest.artist_id, circles.twitter_number_id), eq(latest.provider, 'shinagaki-new')))
      .where(and(eq(users.id, userId), isNotNull(userFavorites.colour)))

    const hasEventMatch = (value: unknown, targetCode: string, kind: 'shinagaki' | 'new_release') =>
      Array.isArray(value) && value.some(item => {
        if (!item || typeof item !== 'object' || !('eventId' in item) || item.eventId !== targetCode) return false
        const itemKind = 'kind' in item && item.kind === 'new_release' ? 'new_release' : 'shinagaki'
        return itemKind === kind
      })
    const collectEventKeys = (value: unknown, fallbackPrefix: string, keys: Set<string>): number => {
      if (!Array.isArray(value)) return 0
      let count = 0
      for (const item of value) {
        if (!item || typeof item !== 'object') continue
        count++
        const eventId = 'eventId' in item && typeof item.eventId === 'string' && item.eventId.trim()
          ? item.eventId.trim()
          : fallbackPrefix
        keys.add(eventId)
      }
      return count
    }
    const indicatorRank = (value: ShinagakiIndicatorStatus | undefined) =>
      value === 'latest' ? 3 : value === 'latest_release' ? 2 : value === 'history' ? 1 : 0
    const evaluateRow = (latestImages: unknown, effectiveHistory: unknown, targetCode: string): ShinagakiIndicator | undefined => {
      const eventKeys = new Set<string>()
      const totalImages = collectEventKeys(latestImages, '__legacy_latest__', eventKeys)
        + collectEventKeys(effectiveHistory, '__legacy_c108__', eventKeys)
      if (!totalImages) return undefined
      const count = eventKeys.size || 1
      if (hasEventMatch(latestImages, targetCode, 'shinagaki') || hasEventMatch(effectiveHistory, targetCode, 'shinagaki')) {
        return { status: 'latest', count }
      }
      if (hasEventMatch(latestImages, targetCode, 'new_release') || hasEventMatch(effectiveHistory, targetCode, 'new_release')) {
        return { status: 'latest_release', count }
      }
      return { status: 'history', count }
    }

    const byUsername = new Map<string, ShinagakiIndicator>()
    for (const row of rows) {
      if (!row.username) continue
      const targetCode = resolvedEventCode ?? `c${row.comiket}`
      const effectiveHistory = row.historyImages !== null ? row.historyImages : row.legacyImages
      const indicator = evaluateRow(row.latestImages, effectiveHistory, targetCode)
      const username = row.username.toLowerCase()
      const existing = byUsername.get(username)
      if (indicator && (indicatorRank(indicator.status) > indicatorRank(existing?.status)
        || (indicator.status === existing?.status && indicator.count > (existing?.count ?? 0)))) {
        byUsername.set(username, indicator)
      }
    }
    const result: Record<string, ShinagakiIndicator> = {}
    for (const row of rows) {
      const targetCode = resolvedEventCode ?? `c${row.comiket}`
      const effectiveHistory = row.historyImages !== null ? row.historyImages : row.legacyImages
      const indicator = evaluateRow(row.latestImages, effectiveHistory, targetCode)
        ?? (!row.numberId && row.username ? byUsername.get(row.username.toLowerCase()) : undefined)
      if (indicator) result[row.id] = indicator
    }
    return result
  }
  async markShinagakiLatestChecked(numberId: string, date: Date) {
    await this.database.update(circles).set({ shinagaki_updated_at: date })
      .where(eq(circles.twitter_number_id, numberId))
  }
  async hasShinagakiHistoryCheck(numberId: string, eventKey: string) {
    const rows = await this.database.select({ eventKey: shinagakiHistoryChecks.event_key })
      .from(shinagakiHistoryChecks)
      .where(and(eq(shinagakiHistoryChecks.twitter_number_id, numberId), eq(shinagakiHistoryChecks.event_key, eventKey)))
      .limit(1)
    return rows.length > 0
  }
  async markShinagakiHistoryChecked(numberId: string, eventKey: string, date: Date) {
    await this.database.insert(shinagakiHistoryChecks)
      .values({ twitter_number_id: numberId, event_key: eventKey, checked_at: date })
      .onDuplicateKeyUpdate({ set: { checked_at: date } })
  }
  async clearShinagakiHistoryChecks(userId: string) {
    const rows = await this.database.selectDistinct({ numberId: circles.twitter_number_id })
      .from(userFavorites)
      .innerJoin(users, eq(users.internal_id, userFavorites.user_id))
      .innerJoin(circles, eq(circles.circle_id, userFavorites.circle_id))
      .where(and(eq(users.id, userId), isNotNull(userFavorites.colour), isNotNull(circles.twitter_number_id)))
    const ids = rows.flatMap(row => row.numberId ? [row.numberId] : [])
    if (!ids.length) return 0
    const [result] = await this.database.delete(shinagakiHistoryChecks)
      .where(inArray(shinagakiHistoryChecks.twitter_number_id, ids))
    return result.affectedRows
  }
  async resolve(username: string, numberId: string) {
    await this.database.update(circles).set({ twitter_number_id: numberId })
      .where(sql`lower(${circles.twitter_id}) = lower(${username})`)
  }
  async images(numberId: string) {
    return (await this.database.select({ id: imagesTwitter.image_id }).from(imagesTwitter)
      .where(eq(imagesTwitter.twitter_number_id, numberId))
      .orderBy(desc(imagesTwitter.tweet_created_at), desc(sql`cast(${imagesTwitter.tweet_id} as decimal(32, 0))`),
        asc(imagesTwitter.media_index), desc(sql`cast(${imagesTwitter.image_id} as decimal(32, 0))`))).map(row => row.id)
  }
  private async replaceIndex(connection: Pick<NonNullable<typeof db>, 'delete' | 'insert'>, numberId: string, images: TwitterImage[]) {
    await connection.delete(imagesTwitter).where(eq(imagesTwitter.twitter_number_id, numberId))
    if (images.length) await connection.insert(imagesTwitter).values(images.map(image => ({
      image_id: image.id, twitter_number_id: numberId, tweet_id: image.tweetId,
      tweet_created_at: image.publishedAt, media_index: image.mediaIndex,
    })))
  }
  async replace(numberId: string, images: TwitterImage[]) {
    await this.database.transaction(tx => this.replaceIndex(tx, numberId, images))
  }
  async complete(numberId: string, images: TwitterImage[], date: Date) {
    await this.database.transaction(async tx => {
      await this.replaceIndex(tx, numberId, images)
      await tx.update(circles).set({ twitter_images_updated_at: date }).where(eq(circles.twitter_number_id, numberId))
    })
  }
}
