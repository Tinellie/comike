import type { GenreBoothLocation, MapRectangle } from '../../booths/api'
import type { PreviewBooth } from '../../preview/data'
import type { MapHall } from '../hall/halls'

export function locateBooths<T extends GenreBoothLocation>(halls: readonly MapHall[], locations: readonly T[]) {
  type Cell = { hallIndex: number; booth: PreviewBooth; halves: ReadonlyMap<string, MapRectangle> }
  const cells = new Map<string, Cell[]>()
  const key = (hall: string, island: string, number: string) =>
    JSON.stringify([hall, island.normalize('NFKC'), number.padStart(2, '0')])
  for (const hall of halls) {
    if (!hall.name) continue
    const halves = new Map<string, Map<string, MapRectangle>>()
    for (const half of hall.page.halfBooths ?? []) {
      if (!half.suffix) continue
      const entries = halves.get(half.boothId) ?? new Map<string, MapRectangle>()
      entries.set(half.suffix, half.bbox)
      halves.set(half.boothId, entries)
    }
    for (const booth of hall.page.booths) {
      const island = booth.islandId ? hall.islandCodes.get(booth.islandId) : null
      if (!island || !booth.number) continue
      const location = key(hall.name, island, booth.number)
      const entries = cells.get(location) ?? []
      entries.push({ hallIndex: hall.index, booth, halves: halves.get(booth.id) ?? new Map() })
      cells.set(location, entries)
    }
  }
  return locations.map(location => {
    const matches = cells.get(key(location.hallGroup, location.island, location.number))
    const cell = matches?.length === 1 ? matches[0] : undefined
    const bbox = location.suffix === 'ab' ? cell?.booth.bbox : cell?.halves.get(location.suffix ?? '')
    return { location, match: cell && bbox ? { hallIndex: cell.hallIndex, booth: cell.booth, bbox } : null }
  })
}
