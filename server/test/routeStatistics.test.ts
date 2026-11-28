import assert from 'node:assert/strict'
import { test } from 'node:test'
import { routeStatistics } from '../../client/src/map/planner/statistics.ts'
import type { RouteListBooth, RouteListStop } from '../../client/src/map/ComiketMapLayer.ts'
import type { MapFavorite } from '../../client/src/booths/api.ts'

const priorities = [
  { colour: '#FF0000', priority: 0, coefficient: 1 },
  { colour: '#FF00FF', priority: 1, coefficient: 1 },
]
function stop(id: string, hallGroup: string, suffix: 'a' | 'b' | 'ab', colour: string): RouteListBooth {
  return { kind: 'booth', id, hit: { hallGroup, island: 'Ａ', number: '1', suffix: suffix === 'b' ? 'b' : 'a' }, suffix, colour }
}
function favorite(booth: RouteListBooth, genre: string | null, genreCode: string | null): MapFavorite {
  return { boothId: booth.id, hallGroup: booth.hit.hallGroup, island: 'A', number: '01',
    suffix: booth.suffix, colour: booth.colour, genre, genreCode }
}
const a = stop('a', '東123', 'a', '#FF00FF')
const b = stop('b', '東123', 'b', '#FF0000')
const ab = stop('ab', '東7', 'ab', '#FF0000')
const waypoint: RouteListStop = { kind: 'waypoint', id: 'waypoint', point: { x: 0, y: 0 },
  anchor: { x: 0, y: 0 }, level: 1, insideHall: true }
const stops: RouteListStop[] = [a, waypoint, b, ab]
const favorites = [favorite(a, 'A', '1'), favorite(b, 'B', null), favorite(ab, 'A', '1'),
  { ...favorite(a, 'A', '1'), boothId: 'duplicate' }, { ...favorite(a, 'unused', null), number: '99' }]

test('statistics group route booths, not waypoints or other favorites', () => {
  assert.deepEqual(routeStatistics([], favorites, priorities, { halls: false, genres: false, colours: false }).groups, [])
  const all = routeStatistics(stops, favorites, priorities, { halls: false, genres: false, colours: true }).groups
  assert.equal(all[0]?.total, 3)
  assert.deepEqual(all[0]?.colours, [{ colour: '#FF0000', count: 2 }, { colour: '#FF00FF', count: 1 }])
  const halls = routeStatistics(stops, favorites, priorities, { halls: true, genres: false, colours: false }).groups
  assert.deepEqual(halls.map(group => [group.label, group.total]), [['東7', 1], ['東123', 2]])
  const genres = routeStatistics(stops, favorites, priorities, { halls: false, genres: true, colours: false }).groups
  assert.deepEqual(genres.map(group => [group.label, group.total]), [['A', 2], ['B', 1]])
  const nested = routeStatistics(stops, favorites, priorities, { halls: true, genres: true, colours: true }).groups
  assert.deepEqual(nested.map(group => [group.label, group.total, group.children.map(child => [child.label, child.total])]),
    [['東7', 1, [['A', 1]]], ['東123', 2, [['A', 1], ['B', 1]]]])
  assert.deepEqual(nested[1]?.colours.map(item => item.colour), ['#FF0000', '#FF00FF'])
  const recoloured = routeStatistics([{ ...a, colour: '#FF0000' }, b], favorites, priorities,
    { halls: false, genres: true, colours: true }).groups
  assert.deepEqual(recoloured.map(group => group.colours), [[{ colour: '#FF0000', count: 1 }], [{ colour: '#FF0000', count: 1 }]])
})

test('statistics distinguish genre codes and report missing or ambiguous data', () => {
  const distinct = [favorite(a, 'A', null), favorite(b, 'A', '2'), favorite(ab, null, null)]
  const options = { halls: false, genres: true, colours: false }
  const result = routeStatistics([a, b, ab], distinct, priorities, options)
  assert.deepEqual(result.groups.map(group => group.label), ['A', 'A', '未分类'])
  assert.notEqual(result.groups[0]?.key, result.groups[1]?.key)
  assert.match(routeStatistics([a], [], priorities, options).error!, /未匹配/)
  assert.match(routeStatistics([a], [distinct[0]!, { ...distinct[0]!, genre: 'B' }], priorities, options).error!, /多个不同类别/)
  assert.match(routeStatistics([a], favorites, [], { ...options, colours: true }).error!, /颜色顺序/)
})

test('all-favorites statistics include each current-day favorite without requiring a route or map match', () => {
  const allFavorites = [...favorites, { ...favorite(a, 'C', null), boothId: 'unmapped',
    hallGroup: '西12', suffix: null, colour: '#FF0000' }]
  const options = { halls: false, genres: false, colours: true, allFavorites: true }
  const summary = routeStatistics([], allFavorites, priorities, options)
  assert.equal(summary.groups[0]?.total, 6)
  assert.deepEqual(summary.groups[0]?.colours, [{ colour: '#FF0000', count: 3 }, { colour: '#FF00FF', count: 3 }])
  const grouped = routeStatistics([waypoint], allFavorites, priorities, { ...options, halls: true, genres: true })
  assert.deepEqual(Object.fromEntries(grouped.groups.map(group => [group.label,
    [group.total, Object.fromEntries(group.children.map(child => [child.label, child.total]))]])), {
    '東7': [1, { A: 1 }], '東123': [4, { A: 2, B: 1, unused: 1 }], '西12': [1, { C: 1 }],
  })
  assert.equal(routeStatistics(stops, allFavorites, priorities, options).groups[0]?.total, 6)
  assert.deepEqual(routeStatistics(stops, [], priorities, options).groups, [])
  const recoloured = allFavorites.map(item => item.boothId === 'unmapped' ? { ...item, colour: '#FF00FF' } : item)
  assert.deepEqual(routeStatistics([], recoloured, priorities, options).groups[0]?.colours,
    [{ colour: '#FF0000', count: 2 }, { colour: '#FF00FF', count: 4 }])
})

test('all-favorites mode groups overlapping locations by each favorite’s genre', () => {
  const overlaps = [favorite(a, 'A', '1'), { ...favorite(a, 'B', '2'), boothId: 'other' }]
  const result = routeStatistics([], overlaps, priorities, { halls: false, genres: true, colours: false, allFavorites: true })
  assert.deepEqual(result.groups.map(group => [group.label, group.total]), [['A', 1], ['B', 1]])
  assert.match(routeStatistics([], overlaps, [], { halls: false, genres: true, colours: true, allFavorites: true }).error!, /颜色顺序/)
})
