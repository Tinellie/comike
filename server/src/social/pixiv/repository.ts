import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { booths, circles, imagesPixiv, userFavorites, users } from '../../db/schema.js'

type Database = Pick<NonNullable<typeof db>, 'select' | 'transaction' | 'update'>
export interface PixivBooth { id: string; pixivId: string | null; updatedAt: Date | null }
export interface PixivStore {
  booth(id: string): Promise<PixivBooth | null>
  favorites(userId: string, missingOnly: boolean): Promise<string[]>
  images(pixivId: string): Promise<string[]>
  replace(pixivId: string, imageIds: string[]): Promise<void>
  touch(pixivId: string, date: Date): Promise<void>
  saveImage(pixivId: string, imageId: string): Promise<void>
}

export class MysqlPixivStore implements PixivStore {
  constructor(privateConnection?: Database) { this.connection = privateConnection }
  private readonly connection: Database | undefined
  private get database() {
    const connection = this.connection ?? db
    if (!connection) throw new Error('DATABASE_URL is not configured')
    return connection
  }

  async booth(id: string) {
    const [row] = await this.database.select({
      id: booths.id, pixivId: circles.pixiv_id, updatedAt: circles.pixiv_images_updated_at,
    }).from(booths).innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .where(eq(booths.id, id)).limit(1)
    return row ?? null
  }

  async favorites(userId: string, missingOnly: boolean) {
    const rows = await this.database.select({ id: sql<string>`min(${booths.id})` })
      .from(userFavorites).innerJoin(users, eq(users.internal_id, userFavorites.user_id))
      .innerJoin(booths, eq(booths.circle_id, userFavorites.circle_id))
      .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .where(and(eq(users.id, userId), isNotNull(userFavorites.colour),
        isNotNull(circles.pixiv_id), sql`${circles.pixiv_id} <> ''`,
        missingOnly ? isNull(circles.pixiv_images_updated_at) : undefined))
      .groupBy(circles.pixiv_id).orderBy(circles.pixiv_id)
    return rows.map(row => row.id)
  }

  async images(pixivId: string) {
    const rows = await this.database.select({ id: imagesPixiv.image_id }).from(imagesPixiv)
      .where(eq(imagesPixiv.pixiv_id, pixivId))
    return rows.map(row => row.id)
  }

  async replace(pixivId: string, imageIds: string[]) {
    await this.database.transaction(async tx => {
      await tx.delete(imagesPixiv).where(eq(imagesPixiv.pixiv_id, pixivId))
      if (imageIds.length) await tx.insert(imagesPixiv).values(imageIds.map(image_id => ({ pixiv_id: pixivId, image_id })))
    })
  }

  async touch(pixivId: string, date: Date) {
    await this.database.update(circles).set({ pixiv_images_updated_at: date }).where(eq(circles.pixiv_id, pixivId))
  }

  async saveImage(pixivId: string, imageId: string) {
    await this.database.transaction(async tx => {
      await tx.insert(imagesPixiv).values({ pixiv_id: pixivId, image_id: imageId })
        .onDuplicateKeyUpdate({ set: { image_id: imageId } })
      const [row] = await tx.select({ owner: imagesPixiv.pixiv_id }).from(imagesPixiv)
        .where(eq(imagesPixiv.image_id, imageId))
      if (row?.owner !== pixivId) throw new Error('Pixiv 图片索引作者不匹配')
    })
  }
}
