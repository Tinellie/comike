import { and, eq } from 'drizzle-orm'
import { db } from '../db/index.js'
import { userMapRoutes, users } from '../db/schema.js'
import type { SavedRoute } from '../db/schema.js'

type Database = NonNullable<typeof db>
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]

function database() {
  if (!db) throw new Error('DATABASE_URL is not configured')
  return db
}

export class MysqlMapRouteStore {
  private readonly connection: Pick<Database, 'transaction'> | undefined

  constructor(connection?: Pick<Database, 'transaction'>) {
    this.connection = connection
  }

  private async withUser<T>(userId: string, operation: (tx: Transaction, id: number) => Promise<T>): Promise<T> {
    return (this.connection ?? database()).transaction(async tx => {
      const [user] = await tx.select({ id: users.internal_id }).from(users).where(eq(users.id, userId)).for('update')
      if (!user) throw new Error('Map route user no longer exists')
      return operation(tx, user.id)
    })
  }

  async get(userId: string, eventId: string, weekday: string): Promise<SavedRoute | null> {
    return this.withUser(userId, async (tx, id) => {
      const [row] = await tx.select({ route: userMapRoutes.route }).from(userMapRoutes).where(and(
        eq(userMapRoutes.user_id, id), eq(userMapRoutes.event_id, eventId), eq(userMapRoutes.weekday, weekday),
      ))
      return row?.route ?? null
    })
  }

  async save(userId: string, eventId: string, weekday: string, route: SavedRoute): Promise<void> {
    await this.withUser(userId, async (tx, id) => {
      await tx.insert(userMapRoutes).values({ user_id: id, event_id: eventId, weekday, route })
        .onDuplicateKeyUpdate({ set: { route } })
    })
  }
}

export type MapRouteStore = Pick<MysqlMapRouteStore, 'get' | 'save'>
