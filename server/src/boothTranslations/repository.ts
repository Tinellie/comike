import type { Pool, RowDataPacket } from 'mysql2/promise'
import type { Field } from './translation.js'
import type { Language } from '../genres/translation.js'

export interface Source { field: Field; source: string }
export interface TextStore {
  sources(userId: string, boothId: string, fields: Field[]): Promise<Source[]>
  get(hash: string, field: Field, language: Language): Promise<string | null>
  save(hash: string, field: Field, language: Language, translation: string): Promise<void>
  withLock<T>(key: string, task: () => Promise<T>): Promise<T>
}

export class MysqlTextStore implements TextStore {
  constructor(connection: Pool | undefined) { this.connection = connection }
  private readonly connection: Pool | undefined
  private get pool() {
    if (!this.connection) throw new Error('DATABASE_URL is not configured')
    return this.connection
  }
  async sources(userId: string, boothId: string, fields: Field[]) {
    const [rows] = await this.pool.query<(RowDataPacket & { tags: string | null; circle_appeal: string | null })[]>(
      `SELECT c.tags, c.circle_appeal FROM booths b
       INNER JOIN circles c ON c.circle_id = b.circle_id
       INNER JOIN user_favorites f ON f.circle_id = b.circle_id
       INNER JOIN users u ON u.internal_id = f.user_id
       WHERE u.id = ? AND b.id = ? AND f.colour IS NOT NULL LIMIT 1`, [userId, boothId])
    const row = rows[0]
    return row ? fields.flatMap(field => row[field]?.trim() ? [{ field, source: row[field]! }] : []) : []
  }
  async get(hash: string, field: Field, language: Language) {
    const [rows] = await this.pool.query<(RowDataPacket & { translation: string })[]>(
      'SELECT translation FROM booth_text_translations WHERE source_hash = ? AND field = ? AND language = ?',
      [hash, field, language])
    return rows[0]?.translation ?? null
  }
  async save(hash: string, field: Field, language: Language, translation: string) {
    await this.pool.execute(
      'INSERT IGNORE INTO booth_text_translations (source_hash, field, language, translation) VALUES (?, ?, ?, ?)',
      [hash, field, language, translation])
  }
  async withLock<T>(key: string, task: () => Promise<T>) {
    const connection = await this.pool.getConnection()
    let locked = false
    try {
      const [rows] = await connection.query<(RowDataPacket & { acquired: number | null })[]>(
        'SELECT GET_LOCK(?, 180) AS acquired', [key])
      locked = rows[0]?.acquired === 1
      if (!locked) throw new Error('文本翻译任务繁忙，请稍后重试')
      return await task()
    } finally {
      try { if (locked) await connection.query('SELECT RELEASE_LOCK(?)', [key]) }
      finally { connection.release() }
    }
  }
}
