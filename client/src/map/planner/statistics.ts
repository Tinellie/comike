import type { MapFavorite } from '../../booths/api'
import type { ColourPriority } from '../../booths/colourApi'
import type { RouteListStop } from '../ComiketMapLayer'
import { savedStopKey } from './savedRoute'
import { compareHallNames } from '../../locations/hallColors'

export interface StatisticsGroup {
  key: string
  label: string
  genreName?: string
  total: number
  colours: { colour: string; count: number }[]
  children: StatisticsGroup[]
}

interface Options {
  halls: boolean
  genres: boolean
  colours: boolean
  allFavorites?: boolean
}

export function routeStatistics(stops: readonly RouteListStop[], favorites: readonly MapFavorite[],
  priorities: readonly ColourPriority[], options: Options): { groups: StatisticsGroup[]; error?: string } {
  const favoriteGroups = new Map<string, MapFavorite[]>()
  if (options.genres && !options.allFavorites) {
    for (const favorite of favorites) {
      if (favorite.suffix !== 'a' && favorite.suffix !== 'b' && favorite.suffix !== 'ab') continue
      const key = savedStopKey({ ...favorite, suffix: favorite.suffix })
      const entries = favoriteGroups.get(key) ?? []
      entries.push(favorite)
      favoriteGroups.set(key, entries)
    }
  }
  const entries = options.allFavorites
    ? favorites.map(favorite => ({ hallGroup: favorite.hallGroup, colour: favorite.colour,
      matches: [favorite], location: '' }))
    : stops.flatMap(stop => stop.kind === 'booth' ? [{
      hallGroup: stop.hit.hallGroup, colour: stop.colour,
      matches: options.genres ? favoriteGroups.get(savedStopKey({ ...stop.hit, suffix: stop.suffix })) : undefined,
      location: `${stop.hit.hallGroup} ${stop.hit.island}${stop.hit.number}${stop.suffix}`,
    }] : [])
  const groups = new Map<string, StatisticsGroup>()
  const order = new Map(priorities.map(({ colour }, index) => [colour.toUpperCase(), index]))
  function add(group: StatisticsGroup, colour: string) {
    group.total++
    if (!options.colours) return
    const normalized = colour.toUpperCase()
    const item = group.colours.find(entry => entry.colour.toUpperCase() === normalized)
    if (item) item.count++
    else group.colours.push({ colour, count: 1 })
  }
  function getGroup(map: Map<string, StatisticsGroup>, key: string, label: string, genreName?: string) {
    let group = map.get(key)
    if (!group) {
      group = { key, label, ...(genreName ? { genreName } : {}), total: 0, colours: [], children: [] }
      map.set(key, group)
    }
    return group
  }
  const children = new Map<string, Map<string, StatisticsGroup>>()
  for (const entry of entries) {
    if (options.colours && !order.has(entry.colour.toUpperCase())) {
      return { groups: [], error: `颜色顺序中没有 ${entry.colour}` }
    }
    let genreKey = '', genreLabel = '', genreName: string | undefined
    if (options.genres) {
      const { matches } = entry
      if (!matches?.length) return { groups: [], error: '路线中的摊位未匹配到收藏数据' }
      const first = matches[0]
      if (first.genre === undefined || first.genreCode === undefined) return { groups: [], error: '收藏类别数据不完整' }
      if (matches.some(match => match.genre !== first.genre || match.genreCode !== first.genreCode)) {
        return { groups: [], error: `路线摊位 ${entry.location} 有多个不同类别` }
      }
      genreKey = JSON.stringify([first.genreCode, first.genre])
      genreLabel = first.genre === null ? '未分类' : first.genre || '未分类（空文本）'
      genreName = first.genre || undefined
    }
    const key = options.halls ? entry.hallGroup : options.genres ? genreKey : ''
    const label = options.halls ? entry.hallGroup : options.genres ? genreLabel : '合计'
    const group = getGroup(groups, key, label, !options.halls && options.genres ? genreName : undefined)
    add(group, entry.colour)
    if (options.halls && options.genres) {
      let nested = children.get(key)
      if (!nested) { nested = new Map(); children.set(key, nested) }
      add(getGroup(nested, genreKey, genreLabel, genreName), entry.colour)
    }
  }
  function sortColours(items: StatisticsGroup[]) {
    for (const item of items) {
      item.colours.sort((a, b) => order.get(a.colour.toUpperCase())! - order.get(b.colour.toUpperCase())!)
      sortColours(item.children)
    }
    return items
  }
  for (const [key, nested] of children) groups.get(key)!.children = [...nested.values()]
  const result = sortColours([...groups.values()])
  if (options.halls) {
    result.sort((a, b) => compareHallNames(a.label, b.label) || a.key.localeCompare(b.key))
  }
  return { groups: result }
}
