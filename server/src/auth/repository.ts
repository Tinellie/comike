import { and, count, eq, gt, gte, lt, lte } from 'drizzle-orm'
import { db } from '../db/index.js'
import { registrationEvents, registrationGate, sessions, userColourPriorities, users } from '../db/schema.js'
import { DEFAULT_USER_COLOURS } from '../colours/defaults.js'

export interface AuthUser {
  id: string
  username: string
  isAdmin: boolean
  permissionLevel?: 0 | 1 | 2
}

export interface StoredUser extends AuthUser { passwordHash: string }

export interface AuthStore {
  findUser(username: string): Promise<StoredUser | null>
  createUser(user: StoredUser, ipHash: string): Promise<'created' | 'duplicate' | 'limited'>
  createSession(tokenHash: string, userId: string, expiresAt: Date): Promise<void>
  sessionUser(tokenHash: string): Promise<AuthUser | null>
  deleteSession(tokenHash: string): Promise<void>
}

function database() {
  if (!db) throw new Error('DATABASE_URL is not configured')
  return db
}

function identity(user: { id: string; username: string; permission_level: number }): AuthUser {
  const level = user.permission_level
  if (level !== 0 && level !== 1 && level !== 2) throw new Error('Invalid user permission level')
  return { id: user.id, username: user.username, permissionLevel: level, isAdmin: level === 2 }
}

export class MysqlAuthStore implements AuthStore {
  async findUser(username: string): Promise<StoredUser | null> {
    const [user] = await database().select().from(users).where(eq(users.username, username)).limit(1)
    return user ? { ...identity(user), passwordHash: user.password_hash } : null
  }

  async createUser(user: StoredUser, ipHash: string): Promise<'created' | 'duplicate' | 'limited'> {
    return database().transaction(async tx => {
      const gate = await tx.select().from(registrationGate).where(eq(registrationGate.id, 1)).for('update')
      if (!gate.length) throw new Error('Registration gate is missing')
      const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.username, user.username)).limit(1)
      if (existing) return 'duplicate'
      const now = new Date()
      const dayAgo = new Date(now.getTime() - 24 * 60 * 60_000)
      const halfHourAgo = new Date(now.getTime() - 30 * 60_000)
      await tx.delete(registrationEvents).where(lt(registrationEvents.created_at, dayAgo))
      const [ip] = await tx.select({ count: count() }).from(registrationEvents)
        .where(and(eq(registrationEvents.ip_hash, ipHash), gte(registrationEvents.created_at, dayAgo)))
      const [recent] = await tx.select({ count: count() }).from(registrationEvents)
        .where(gte(registrationEvents.created_at, halfHourAgo))
      if ((ip?.count ?? 0) > 0 || (recent?.count ?? 0) >= 5) return 'limited'
      await tx.insert(users).values({
        id: user.id, username: user.username, password_hash: user.passwordHash,
        permission_level: 0, created_at: now,
      })
      const [created] = await tx.select({ internal_id: users.internal_id }).from(users).where(eq(users.id, user.id)).limit(1)
      if (created) {
        await tx.insert(userColourPriorities).values(DEFAULT_USER_COLOURS.map((entry, priority) => ({
          user_id: created.internal_id,
          colour: entry.colour,
          priority,
          coefficient: entry.coefficient,
        })))
      }
      await tx.insert(registrationEvents).values({ ip_hash: ipHash, created_at: now })
      return 'created'
    })
  }

  async createSession(tokenHash: string, userId: string, expiresAt: Date): Promise<void> {
    await database().delete(sessions).where(lte(sessions.expires_at, new Date()))
    await database().insert(sessions).values({ token_hash: tokenHash, user_id: userId, expires_at: expiresAt })
  }

  async sessionUser(tokenHash: string): Promise<AuthUser | null> {
    const [user] = await database().select({
      id: users.id, username: users.username, permission_level: users.permission_level,
    }).from(sessions).innerJoin(users, eq(sessions.user_id, users.id))
      .where(and(eq(sessions.token_hash, tokenHash), gt(sessions.expires_at, new Date()))).limit(1)
    return user ? identity(user) : null
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await database().delete(sessions).where(eq(sessions.token_hash, tokenHash))
  }

}
