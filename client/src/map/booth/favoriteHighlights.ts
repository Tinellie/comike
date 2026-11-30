import type { BoothDetail, MapFavorite, MapRectangle } from '../../booths/api'
import type { PreviewBooth } from '../../preview/data'
import type { MapHall } from '../hall/halls'
import { locateBooths } from './boothLocations'

export interface FavoriteHighlight {
  colour: string
  rectangles: MapRectangle[]
}

export interface FavoriteHighlights {
  byHall: ReadonlyMap<number, readonly FavoriteHighlight[]>
  stops: readonly { hallIndex: number; booth: PreviewBooth; bbox: MapRectangle; colours: string[] }[]
  unmatched: number
  unmatchedByColour: ReadonlyMap<string, number>
}

export function updateMapFavorite(
  favorites: MapFavorite[], booth: Pick<BoothDetail, 'id' | 'hallGroup' | 'island_code' | 'booth_number' | 'booth_suffix' | 'genre' | 'genre_code'>,
  colour: string | null,
): MapFavorite[] {
  if (colour === null) return favorites.filter(item => item.boothId !== booth.id)
  const item: MapFavorite = {
    boothId: booth.id, hallGroup: booth.hallGroup, island: booth.island_code, number: booth.booth_number,
    suffix: booth.booth_suffix, colour, genre: booth.genre, genreCode: booth.genre_code,
  }
  return favorites.some(entry => entry.boothId === booth.id)
    ? favorites.map(entry => entry.boothId === booth.id ? item : entry) : [...favorites, item]
}

export function favoriteHighlights(halls: readonly MapHall[], favorites: readonly MapFavorite[]): FavoriteHighlights {
  const byHall = new Map<number, FavoriteHighlight[]>()
  const stops: FavoriteHighlights['stops'][number][] = []
  const unmatchedByColour = new Map<string, number>()
  if (!favorites.length || !halls.length) return { byHall, stops, unmatched: 0, unmatchedByColour }
  let unmatched = 0
  const seen = new Map<MapRectangle, string[]>()
  for (const { location: favorite, match: cell } of locateBooths(halls, favorites)) {
    const bbox = cell?.bbox
    if (!cell || !bbox) {
      unmatched++
      unmatchedByColour.set(favorite.colour, (unmatchedByColour.get(favorite.colour) ?? 0) + 1)
      continue
    }
    let colours = seen.get(bbox)
    if (!colours) {
      colours = []
      stops.push({ hallIndex: cell.hallIndex, booth: cell.booth, bbox, colours })
      seen.set(bbox, colours)
    }
    if (!colours.includes(favorite.colour)) colours.push(favorite.colour)
    const groups = byHall.get(cell.hallIndex) ?? []
    let group = groups.find(entry => entry.colour === favorite.colour)
    if (!group) {
      group = { colour: favorite.colour, rectangles: [] }
      groups.push(group)
    }
    group.rectangles.push(bbox)
    byHall.set(cell.hallIndex, groups)
  }
  return { byHall, stops, unmatched, unmatchedByColour }
}
