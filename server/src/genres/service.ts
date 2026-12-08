import type { Pool, RowDataPacket } from 'mysql2/promise'
import { languages, nameHash, translateGenres } from './translation.js'
import type { Translation } from './translation.js'

export interface GenreStore {
  list(): Promise<Translation[]>
  missing(): Promise<string[]>
  save(translations: Translation[]): Promise<void>
  withLock<T>(task: () => Promise<T>): Promise<T>
}

export class MysqlGenreStore implements GenreStore {
  private readonly pool: Pool | undefined
  constructor(pool: Pool | undefined) { this.pool = pool }
  private get database() {
    if (!this.pool) throw new Error('DATABASE_URL is not configured')
    return this.pool
  }
  async list() {
    const [rows] = await this.database.query<(RowDataPacket & Translation)[]>(
      'SELECT source, language, translation FROM genre_translations')
    return rows
  }
  async missing() {
    const [rows] = await this.database.query<(RowDataPacket & { genre: string })[]>(
      "SELECT DISTINCT genre COLLATE utf8mb4_bin AS genre FROM circles WHERE genre IS NOT NULL AND TRIM(genre) <> ''")
    const existing = await this.list()
    const available = new Set(existing.map(row => `${nameHash(row.source)}:${row.language}`))
    return rows.map(row => row.genre).filter(name =>
      languages.some(language => !available.has(`${nameHash(name)}:${language}`)))
  }
  async save(translations: Translation[]) {
    if (!translations.length) return
    await this.database.query('INSERT IGNORE INTO genre_translations (name_hash, language, source, translation) VALUES ?',
      [translations.map(row => [nameHash(row.source), row.language, row.source, row.translation])])
  }
  async withLock<T>(task: () => Promise<T>) {
    const connection = await this.database.getConnection()
    let locked = false
    try {
      const [rows] = await connection.query<(RowDataPacket & { acquired: number | null })[]>(
        "SELECT GET_LOCK('comike_genre_translations', 180) AS acquired")
      locked = rows[0]?.acquired === 1
      if (!locked) throw new Error('另一个翻译任务正在运行，请稍后重试')
      return await task()
    } finally {
      try { if (locked) await connection.query("SELECT RELEASE_LOCK('comike_genre_translations')") }
      finally { connection.release() }
    }
  }
}

export class GenreService {
  private status: 'idle' | 'running' | 'complete' | 'failed' = 'idle'
  private message: string | undefined
  private lastFinished = 0
  constructor(privateStore: GenreStore, apiKey: string | undefined,
    translate: typeof translateGenres = translateGenres) {
    this.store = privateStore
    this.apiKey = apiKey
    this.translate = translate
  }
  private readonly store: GenreStore
  private readonly apiKey: string | undefined
  private readonly translate: typeof translateGenres
  async list() { return { translations: await this.store.list(), status: this.status, message: this.message } }
  start() {
    if (this.status === 'running') return
    if (this.status === 'failed' && Date.now() - this.lastFinished < 60_000) {
      return Math.ceil((60_000 - (Date.now() - this.lastFinished)) / 1000)
    }
    this.status = 'running'
    this.message = undefined
    void this.store.withLock(async () => {
      const missing = await this.store.missing()
      if (missing.length && !this.apiKey) throw new Error('服务端未配置 DEEPSEEK_API_KEY')
      for (let i = 0; i < missing.length; i += 10) {
        const translated = await this.translate(missing.slice(i, i + 10), this.apiKey!)
        await this.store.save(translated)
      }
    }).then(() => { this.status = 'complete' }).catch((error: unknown) => {
      console.error('Genre translation failed:', error)
      this.status = 'failed'
      this.message = error instanceof Error ? error.message : '类别翻译失败'
    }).finally(() => { this.lastFinished = Date.now() })
    return
  }
}
