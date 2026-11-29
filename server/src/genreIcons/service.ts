import { randomUUID } from 'node:crypto'
import type { Stats } from 'node:fs'
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { boothImageNames } from '../booths/images.js'
import { genreKey } from '../booths/genres.js'
import type { GenreIconEvent, IconBooth } from './selection.js'

export interface GenreIconStore {
  genreIconEvents(): Promise<GenreIconEvent[]>
  genreIconCandidates(events: GenreIconEvent[]): Promise<Map<string, IconBooth[]>>
  genreIconBooth(id: string): Promise<IconBooth | null>
}
interface CachedIcon extends GenreIconEvent {
  boothId: string | null; image: string | null; mtime: number | null; manual?: boolean
}

export class GenreIconSelectionError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

function missingFile(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

function validIcon(value: unknown): value is CachedIcon {
  if (!value || typeof value !== 'object' || !('key' in value) || typeof value.key !== 'string' || !value.key
    || Array.from(value.key).length > 300
    || !('eventId' in value) || typeof value.eventId !== 'string' || !/^\d{1,32}$/.test(value.eventId)
    || !('comiket' in value) || typeof value.comiket !== 'number' || !Number.isInteger(value.comiket) || value.comiket < 1
    || !('boothId' in value) || !('image' in value) || !('mtime' in value)
    || ('manual' in value && typeof value.manual !== 'boolean')) return false
  if (value.boothId === null && value.image === null && value.mtime === null) return true
  return typeof value.boothId === 'string' && /^\d{1,32}$/.test(value.boothId)
    && typeof value.image === 'string' && /^\d+_[1-9]\d*\.(png|jpe?g|gif|webp)$/i.test(value.image)
    && value.image.startsWith(`${value.boothId}_`) && typeof value.mtime === 'number' && Number.isFinite(value.mtime)
}

export class GenreIconService {
  private task: Promise<Map<string, CachedIcon>> | null = null
  private writes: Promise<void> = Promise.resolve()
  private readonly store: GenreIconStore
  private readonly mediaRoot: string
  constructor(store: GenreIconStore, mediaRoot: string) { this.store = store; this.mediaRoot = mediaRoot }
  private get directory() { return join(this.mediaRoot, 'genre-icons') }
  private imagePath(icon: { comiket: number; image: string }) {
    return join(this.mediaRoot, 'booths', `c${icon.comiket}`, icon.image)
  }

  private async cached() {
    let contents: string
    try { contents = await readFile(join(this.directory, 'index.json'), 'utf8') }
    catch (error) {
      if (!missingFile(error)) throw error
      console.info('Genre icon cache has not been generated yet')
      return new Map<string, CachedIcon>()
    }
    const value: unknown = JSON.parse(contents)
    if (!Array.isArray(value) || !value.every(validIcon)
      || new Set(value.map(icon => icon.key)).size !== value.length) throw new Error('Genre 头图缓存格式无效')
    return new Map(value.map(icon => [icon.key, icon]))
  }

  private write<T>(action: () => Promise<T>): Promise<T> {
    const pending = this.writes.then(action)
    // Keep later writes running; callers still receive pending's rejection.
    this.writes = pending.then(() => {}, () => {})
    return pending
  }

  private async generate(events: GenreIconEvent[], previous: Map<string, CachedIcon>) {
    const candidates = await this.store.genreIconCandidates(events)
    const icons = new Map<string, CachedIcon>()
    for (const event of events) {
      const manual = previous.get(event.key)
      if (manual?.manual && manual.image) {
        try {
          const source = await stat(this.imagePath({ comiket: manual.comiket, image: manual.image }))
          if (!source.isFile()) throw new Error('手动 Genre 头图路径不是文件')
          icons.set(event.key, { ...manual, mtime: source.mtimeMs })
          continue
        } catch (error) {
          if (!missingFile(error)) throw error
          console.warn('Manual genre icon image missing; reverting to automatic selection:', event.key, manual.image)
        }
      }
      let icon: CachedIcon = { ...event, boothId: null, image: null, mtime: null }
      for (const booth of candidates.get(event.key) ?? []) {
        const image = boothImageNames(booth)[0]
        if (!image) continue
        try {
          const source = await stat(this.imagePath({ comiket: booth.comiket, image }))
          if (!source.isFile()) throw new Error(`Booth ${booth.id} 的图片路径不是文件`)
          icon = { ...event, boothId: booth.id, image, mtime: source.mtimeMs }
          break
        } catch (error) {
          if (!missingFile(error)) throw error
          console.warn('Genre icon source image missing:', booth.id, image)
        }
      }
      if (icon.image === null) console.warn('Genre has no available icon image:', event.key)
      icons.set(event.key, icon)
    }
    await this.persist(icons)
    console.info('Genre icon cache generated:', icons.size)
    return icons
  }

  private async persist(icons: Map<string, CachedIcon>) {
    await mkdir(this.directory, { recursive: true })
    const temporary = join(this.directory, `${randomUUID()}.tmp`)
    try {
      await writeFile(temporary, JSON.stringify([...icons.values()]), 'utf8')
      await rename(temporary, join(this.directory, 'index.json'))
    } catch (error) {
      try { await unlink(temporary) } catch (cleanupError) {
        if (!missingFile(cleanupError)) console.error('Genre icon temporary cache cleanup failed:', cleanupError)
      }
      throw error
    }
  }

  async selectBooth(id: string, imageIndex: 1 | 2 = 1) {
    return this.write(async () => {
      const booth = await this.store.genreIconBooth(id)
      if (!booth) throw new GenreIconSelectionError(404, '该 booth 不存在')
      const label = imageIndex === 1 ? '第一张' : '第二张'
      const image = boothImageNames(booth)[imageIndex - 1]
      if (!image) throw new GenreIconSelectionError(409, `该 booth 没有${label}头图`)
      let source: Stats
      try { source = await stat(this.imagePath({ comiket: booth.comiket, image })) }
      catch (error) {
        if (!missingFile(error)) throw error
        throw new GenreIconSelectionError(409, `该 booth 的${label}头图文件不存在`)
      }
      if (!source.isFile()) throw new GenreIconSelectionError(409, `该 booth 的${label}头图不是有效图片文件`)
      const key = genreKey(booth.genre, booth.genre_code)
      const icons = await this.cached()
      icons.set(key, { key, eventId: booth.event_id, comiket: booth.comiket,
        boothId: booth.id, image, mtime: source.mtimeMs, manual: true })
      await this.persist(icons)
      console.info('Manual genre icon selected:', key, booth.id, image)
      return { icons: [{ key, url: `/api/booths/images/c${booth.comiket}/${image}?v=${source.mtimeMs}` }] }
    })
  }

  async load(keys: string[], refresh = false) {
    const events = await this.store.genreIconEvents()
    const latest = new Map(events.map(event => [event.key, event]))
    let icons = await this.cached()
    let regenerate = refresh
    for (const key of keys) {
      const icon = icons.get(key), event = latest.get(key)
      if (!icon || icon.image === null || !event
        || (!icon.manual && (icon.eventId !== event.eventId || icon.comiket !== event.comiket))) {
        regenerate = true
        continue
      }
      try {
        const source = await stat(this.imagePath({ comiket: icon.comiket, image: icon.image }))
        if (!source.isFile() || source.mtimeMs !== icon.mtime) regenerate = true
      } catch (error) {
        if (!missingFile(error)) throw error
        regenerate = true
      }
    }
    if (regenerate) {
      if (!this.task) this.task = this.write(async () => this.generate(events, await this.cached()))
        .finally(() => { this.task = null })
      icons = await this.task
    }
    return { icons: keys.map(key => {
      const icon = icons.get(key)
      return { key, url: icon?.image ? `/api/booths/images/c${icon.comiket}/${icon.image}?v=${icon.mtime}` : null }
    }) }
  }
}
