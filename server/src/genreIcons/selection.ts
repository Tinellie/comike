import { genreKey } from '../booths/genres.js'
import type { booths, circles } from '../db/schema.js'

export interface GenreIconEvent { key: string; eventId: string; comiket: number }
export type IconBooth = Pick<typeof booths.$inferSelect,
  'id' | 'event_id' | 'comiket' | 'weekday' | 'hall' | 'island_code' | 'booth_number' | 'booth_suffix'>
  & Pick<typeof circles.$inferSelect, 'genre' | 'genre_code' | 'images'>

export function genreTableCandidates(ordered: IconBooth[]) {
  const tables = new Map<string, IconBooth[]>()
  for (const booth of ordered) {
    const table = JSON.stringify([booth.event_id, booth.weekday, booth.hall,
      booth.island_code.normalize('NFKC'), Number(booth.booth_number)])
    const entries = tables.get(table) ?? []
    entries.push(booth)
    tables.set(table, entries)
  }
  const candidates = new Map<string, IconBooth[]>()
  for (const entries of tables.values()) {
    const keys = new Set(entries.map(booth => genreKey(booth.genre, booth.genre_code)))
    for (const key of keys) {
      const matching = entries.filter(booth => genreKey(booth.genre, booth.genre_code) === key)
      const booth = matching.find(booth => booth.booth_suffix === 'b')
        ?? matching.find(booth => booth.booth_suffix === 'ab')
        ?? matching.find(booth => booth.booth_suffix === 'a')
      if (!booth) continue
      const items = candidates.get(key) ?? []
      items.push(booth)
      candidates.set(key, items)
    }
  }
  return candidates
}
