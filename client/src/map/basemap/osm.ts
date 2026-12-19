import { projectCoordinate } from './viewport'
import type { Bounds, Point } from './viewport'

export type Tags = Record<string, string | string[]>

export function tagValues(tags: Tags, key: string): string[] {
  const value = tags[key]
  return value === undefined ? [] : Array.isArray(value) ? value : [value]
}

export function onewayDirection(tags: Tags): -1 | 0 | 1 {
  const values = tagValues(tags, 'oneway').map(value => value.trim().toLowerCase())
  return values.some(value => ['-1', 'reverse'].includes(value)) ? -1
    : values.some(value => ['yes', 'true', '1'].includes(value)) ? 1 : 0
}

export function featureLevels(tags: Tags): number[] {
  return [...new Set(tagValues(tags, 'level').flatMap(value => value.split(/[;,]/))
    .map(value => value.trim()).filter(value => value !== '').map(Number).filter(Number.isFinite))]
}

export function hallCodes(tags: Tags): string[] {
  return [...new Set(['e', 'w', 's', 'n'].flatMap(direction =>
    [`hall:${direction}`, `hall-${direction}`].flatMap(key =>
      tagValues(tags, key).flatMap(value => value.normalize('NFKC').split(/[;,]/))
        .map(value => value.trim()).filter(value => /^[1-9][0-9]?$/.test(value))
        .map(value => direction.toUpperCase() + value),
    ),
  ))]
}

export function mergeTags(...sources: Tags[]): Tags {
  const result: Tags = {}
  for (const source of sources) {
    for (const key of Object.keys(source)) {
      const values = [...new Set([...tagValues(result, key), ...tagValues(source, key)])]
      result[key] = values.length === 1 ? values[0] : values
    }
  }
  return result
}

export interface OsmNode {
  id: string
  lat: number
  lon: number
  tags: Tags
}

export interface OsmWay {
  id: string
  refs: string[]
  tags: Tags
}

export interface OsmRelation {
  id: string
  members: { type: string; ref: string; role: string }[]
  tags: Tags
}

export interface OsmFeature {
  id: string
  paths: Point[][]
  area: boolean
  tags: Tags
  bounds: Bounds
  polygonMember?: boolean
}

export interface OsmMapData {
  features: OsmFeature[]
  places: { point: Point; name: string }[]
  bounds: Bounds
  warnings: string[]
  outsideHallRoutes: ReadonlyMap<string, readonly OsmRouteSegment[]>
  navigationRoutes?: readonly OsmRouteSegment[]
  venueRoutes?: readonly OsmRouteSegment[]
  namedRoutes?: readonly OsmNamedRoute[]
  queueRoutes?: ReadonlyMap<string, readonly OsmRouteSegment[]>
}

export interface OsmNamedRoute {
  id: string
  name: string
  hall: string
  wayIds: string[]
}

export interface OsmRouteSegment {
  from: string
  to: string
  start: Point
  end: Point
  direction?: ReturnType<typeof onewayDirection>
  levels?: readonly number[]
  connector?: boolean
  ratioable?: boolean
  venueEntry?: boolean
}

function boundsOf(paths: Point[][]): Bounds {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const path of paths) {
    for (const point of path) {
      bounds.minX = Math.min(bounds.minX, point.x)
      bounds.minY = Math.min(bounds.minY, point.y)
      bounds.maxX = Math.max(bounds.maxX, point.x)
      bounds.maxY = Math.max(bounds.maxY, point.y)
    }
  }
  return bounds
}

function isArea(tags: Tags, closed: boolean): boolean {
  const has = (key: string, value: string) => tagValues(tags, key).includes(value)
  if (!closed || has('area', 'no')) return false
  return has('area', 'yes') || Boolean(
    tags.building && !has('building', 'no') || tags['building:part'] && !has('building:part', 'no')
    || tags.landuse || tags.leisure && !has('leisure', 'track')
    || tagValues(tags, 'natural').some(value => ['water', 'wood', 'grassland', 'heath', 'scrub', 'beach'].includes(value))
    || has('amenity', 'parking') || has('railway', 'platform') || has('railway', 'station')
    || has('highway', 'pedestrian') || tags['tokyo-big-sight'] || hallCodes(tags).length,
  )
}

export function stitchRings(parts: string[][]): string[][] | null {
  const remaining = parts.map(part => [...part])
  const rings: string[][] = []
  while (remaining.length) {
    const ring = remaining.shift()!
    if (ring.length < 2) return null
    while (ring[0] !== ring.at(-1)) {
      const end = ring.at(-1)
      const index = remaining.findIndex(part => part[0] === end || part.at(-1) === end)
      if (index < 0) return null
      const next = remaining.splice(index, 1)[0]
      if (next[0] !== end) next.reverse()
      ring.push(...next.slice(1))
    }
    if (ring.length < 4) return null
    rings.push(ring)
  }
  return rings
}

export function buildOsmMap(nodes: OsmNode[], ways: OsmWay[], relations: OsmRelation[]): OsmMapData {
  const points = new Map<string, Point>()
  for (const node of nodes) {
    if (points.has(node.id)) throw new Error(`重复的 OSM Node：${node.id}`)
    points.set(node.id, projectCoordinate(node.lat, node.lon))
  }
  const wayById = new Map(ways.map(way => [way.id, way]))
  if (wayById.size !== ways.length) throw new Error('重复的 OSM Way ID')
  if (new Set(relations.map(relation => relation.id)).size !== relations.length) {
    throw new Error('重复的 OSM Relation ID')
  }
  const features: OsmFeature[] = []
  const polygonMembers = new Set<string>()
  const relationTags = new Map<string, Tags>()
  const outsideHallRoutes = new Map<string, OsmRouteSegment[]>()
  const outsideHallWays = new Map<string, Set<string>>()
  const isConnector = (tags: Tags) => tagValues(tags, 'name').some(name => /[連连][絡络]通路/.test(name))
  const isNavigation = (tags: Tags) => Object.keys(tags).some(key =>
    key.startsWith('outside-hall:') || key === 'outside-hall')
    || isConnector(tags)
  const navigationWays = new Set(ways.filter(way => isNavigation(way.tags)).map(way => way.id))
  const connectorWays = new Set(ways.filter(way => isConnector(way.tags)).map(way => way.id))
  const segmentsFor = (members: Iterable<string>, queue = false) => {
    const segments: OsmRouteSegment[] = []
    for (const id of members) {
      const way = wayById.get(id)
      if (!way) continue
      const { refs } = way
      const direction = onewayDirection(way.tags)
      const levels = featureLevels(way.tags)
      for (let i = 1; i < refs.length; i++) {
        const from = refs[i - 1], to = refs[i], start = points.get(from), end = points.get(to)
        if (start && end && (start.x !== end.x || start.y !== end.y)) {
          segments.push({ from, to, start, end, direction, levels,
            ...(connectorWays.has(id) && { connector: true,
              ...(tagValues(way.tags, 'ratioable').includes('yes') && { ratioable: true }),
            }),
            ...(queue && tagValues(way.tags, 'tokyo-big-sight').includes('yes') && { venueEntry: true }),
          })
        }
      }
    }
    return segments
  }
  for (const relation of relations) {
    const keys = tagValues(relation.tags, 'outside-hall').map(value => value.trim().toLowerCase())
    if (!keys.length) {
      for (const name of tagValues(relation.tags, 'name')) {
        const key = /^(?:outside-hall|hall-outside)-([ewsn]\d+)$/i.exec(name.trim())?.[1]
        if (key) keys.push(key.toLowerCase())
      }
    }
    for (const member of relation.members) {
      if (member.type !== 'way') continue
      relationTags.set(member.ref, mergeTags(relationTags.get(member.ref) ?? {}, relation.tags))
      if (isConnector(relation.tags)) connectorWays.add(member.ref)
      if (keys.length || isNavigation(relation.tags)) {
        navigationWays.add(member.ref)
      }
      for (const key of keys) {
        let members = outsideHallWays.get(key)
        if (!members) outsideHallWays.set(key, members = new Set())
        members.add(member.ref)
      }
    }
  }
  for (const [key, members] of outsideHallWays) {
    outsideHallRoutes.set(key, segmentsFor(members))
  }
  let incompleteRelations = 0
  for (const relation of relations) {
    if (!tagValues(relation.tags, 'type').includes('multipolygon')) continue
    const outer: string[][] = []
    const inner: string[][] = []
    let incomplete = false
    for (const member of relation.members) {
      if (member.role && !['outer', 'inner'].includes(member.role)) continue
      const way = member.type === 'way' ? wayById.get(member.ref) : undefined
      if (!way || way.refs.some(ref => !points.has(ref))) {
        incomplete = true
        break
      }
      ;(member.role === 'inner' ? inner : outer).push(way.refs)
    }
    const outerRings = stitchRings(outer)
    const innerRings = stitchRings(inner)
    if (incomplete || !outerRings?.length || innerRings === null) {
      incompleteRelations += 1
      continue
    }
    const paths = [...outerRings, ...innerRings].map(ring => ring.map(ref => points.get(ref)!))
    const outerTags = relation.members
      .filter(member => member.type === 'way' && ['', 'outer'].includes(member.role))
      .map(member => wayById.get(member.ref)!.tags)
    features.push({
      id: `relation/${relation.id}`, paths, area: true,
      tags: mergeTags(relation.tags, ...outerTags), bounds: boundsOf(paths),
    })
    for (const member of relation.members) {
      if (member.type === 'way' && ['', 'outer', 'inner'].includes(member.role)) polygonMembers.add(member.ref)
    }
  }
  let missingReferences = 0
  const venueWays = new Set<string>()
  for (const way of ways) {
    const paths: Point[][] = []
    let segment: Point[] = []
    let missing = false
    for (const ref of way.refs) {
      const point = points.get(ref)
      if (!point) {
        missingReferences += 1
        missing = true
        if (segment.length >= 2) paths.push(segment)
        segment = []
      } else {
        segment.push(point)
      }
    }
    if (segment.length >= 2) paths.push(segment)
    if (!paths.length) continue
    const closed = !missing && way.refs.length >= 4 && way.refs[0] === way.refs.at(-1)
    const tags = mergeTags(relationTags.get(way.id) ?? {}, way.tags)
    const polygonMember = polygonMembers.has(way.id)
    const area = !polygonMember && isArea(tags, closed)
    if (!area && !polygonMember && !navigationWays.has(way.id)
      && tagValues(tags, 'tokyo-big-sight').includes('yes')
      && (tagValues(way.tags, 'highway').some(value => ['footway', 'pedestrian', 'path', 'steps', 'corridor'].includes(value))
        || Object.keys(way.tags).some(key => /^(?:path:.+|pathway)$/.test(key)))) venueWays.add(way.id)
    features.push({
      id: `way/${way.id}`, paths, tags, bounds: boundsOf(paths), area, polygonMember,
    })
  }
  if (!features.length) throw new Error('OSM 文件中没有可绘制的有效地图线段或区域')
  const warnings: string[] = []
  if (missingReferences) warnings.push(`${missingReferences} 处 Way 节点引用缺失，已断开对应线段，未跨越缺口连线。`)
  if (incompleteRelations) warnings.push(`${incompleteRelations} 个多边形关系不完整，未填充区域；保留可用成员线段。`)
  const bounds = boundsOf(features.map(feature => [
    { x: feature.bounds.minX, y: feature.bounds.minY },
    { x: feature.bounds.maxX, y: feature.bounds.maxY },
  ]))
  const places = nodes.filter(node => tagValues(node.tags, 'name').length).map(node => ({
    point: points.get(node.id)!, name: tagValues(node.tags, 'name')[0],
  }))
  const featureIds = new Set(features.map(feature => feature.id))
  const queueRoutes = new Map<string, OsmRouteSegment[]>()
  const namedRoutes = relations.flatMap(({ id, tags, members }): OsmNamedRoute[] => {
    const name = tagValues(tags, 'name')[0]?.trim()
    if (!name) return []
    const normalized = name.normalize('NFKC').replace(/东/g, '東')
    const hall = /^[東西南北]+\s*[-‐‑–—→]\s*([東西南北])\s*[連连][絡络]通路$/.exec(normalized)?.[1]
      ?? /^([東西南北])[東西南北]*\s*待[機机]列$/.exec(normalized)?.[1]
    if (!hall) return []
    const wayIds = [...new Set(members.filter(member => member.type === 'way')
      .map(member => `way/${member.ref}`).filter(ref => featureIds.has(ref)))]
    if (/^[東西南北]+\s*待[機机]列$/.test(normalized)) {
      const lineMembers = new Set(members.filter(member => {
        if (member.type !== 'way') return false
        const way = wayById.get(member.ref)
        return way && !polygonMembers.has(way.id)
          && !isArea(way.tags, way.refs.length >= 4 && way.refs[0] === way.refs.at(-1))
      }).map(member => member.ref))
      queueRoutes.set(normalized.replace(/\s/g, '').replace('待机列', '待機列'), segmentsFor(lineMembers, true))
    }
    return wayIds.length ? [{ id, name, hall, wayIds }] : []
  })
  return { features, places, bounds, warnings, outsideHallRoutes, navigationRoutes: segmentsFor(navigationWays),
    venueRoutes: segmentsFor(venueWays), namedRoutes, queueRoutes }
}

function attribute(element: Element, name: string): string {
  const value = element.getAttribute(name)
  if (value === null || value.trim() === '') throw new Error(`OSM ${element.tagName} 缺少 ${name}`)
  return value
}

function tagsOf(element: Element): Tags {
  return Object.fromEntries([...element.children]
    .filter(child => child.tagName === 'tag')
    .map(child => [attribute(child, 'k'), attribute(child, 'v')]))
}

function decodeXmlEntity(entity: string): string {
  if (entity === '&amp;') return '&'
  if (entity === '&lt;') return '<'
  if (entity === '&gt;') return '>'
  if (entity === '&quot;') return '"'
  if (entity === '&apos;') return "'"
  if (entity.startsWith('&#x') || entity.startsWith('&#X')) {
    return String.fromCodePoint(parseInt(entity.slice(3, -1), 16))
  }
  if (entity.startsWith('&#')) {
    return String.fromCodePoint(parseInt(entity.slice(2, -1), 10))
  }
  return entity
}

function unescapeXml(value: string): string {
  return value.includes('&') ? value.replace(/&(?:#x[\da-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, decodeXmlEntity) : value
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw)) !== null) {
    attrs[match[1]] = unescapeXml(match[2] ?? match[3] ?? '')
  }
  return attrs
}

function requiredAttr(attrs: Record<string, string>, tag: string, name: string): string {
  const value = attrs[name]
  if (value === undefined || value.trim() === '') throw new Error(`OSM ${tag} 缺少 ${name}`)
  return value
}

// Pure-JS OSM XML parser safe to run inside a Web Worker (no DOMParser dependency).
export function parseOsmXml(xml: string): OsmMapData {
  if (/<!DOCTYPE/i.test(xml)) throw new Error('OSM 文件不支持 DOCTYPE')
  if (!/<osm[\s>]/.test(xml)) throw new Error('OSM XML 格式无效')

  const nodes: OsmNode[] = []
  const ways: OsmWay[] = []
  const relations: OsmRelation[] = []
  const elementRe = /<(node|way|relation)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g
  const childRe = /<(tag|nd|member)\b([^>]*?)(?:\/>|>\s*<\/\1>)/g

  let match: RegExpExecArray | null
  while ((match = elementRe.exec(xml)) !== null) {
    const tag = match[1]
    const attrs = parseAttributes(match[2])
    if (attrs.action === 'delete' || attrs.visible === 'false') continue
    const id = requiredAttr(attrs, tag, 'id')
    const body = match[3] ?? ''
    const tags: Tags = {}
    const refs: string[] = []
    const members: { type: string; ref: string; role: string }[] = []

    if (body) {
      childRe.lastIndex = 0
      let child: RegExpExecArray | null
      while ((child = childRe.exec(body)) !== null) {
        const childTag = child[1]
        const childAttrs = parseAttributes(child[2])
        if (childTag === 'tag') {
          tags[requiredAttr(childAttrs, 'tag', 'k')] = requiredAttr(childAttrs, 'tag', 'v')
        } else if (childTag === 'nd' && tag === 'way') {
          refs.push(requiredAttr(childAttrs, 'nd', 'ref'))
        } else if (childTag === 'member' && tag === 'relation') {
          members.push({
            type: requiredAttr(childAttrs, 'member', 'type'),
            ref: requiredAttr(childAttrs, 'member', 'ref'),
            role: childAttrs.role ?? '',
          })
        }
      }
    }

    if (tag === 'node') {
      nodes.push({ id, lat: Number(requiredAttr(attrs, 'node', 'lat')), lon: Number(requiredAttr(attrs, 'node', 'lon')), tags })
    } else if (tag === 'way') {
      ways.push({ id, tags, refs })
    } else {
      relations.push({ id, tags, members })
    }
  }
  return buildOsmMap(nodes, ways, relations)
}

export function parseOsm(xml: string): OsmMapData {
  if (/<!DOCTYPE/i.test(xml)) throw new Error('OSM 文件不支持 DOCTYPE')
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  if (document.getElementsByTagName('parsererror').length || document.documentElement.tagName !== 'osm') {
    throw new Error('OSM XML 格式无效')
  }
  const nodes: OsmNode[] = []
  const ways: OsmWay[] = []
  const relations: OsmRelation[] = []
  for (const element of document.documentElement.children) {
    if (element.getAttribute('action') === 'delete' || element.getAttribute('visible') === 'false') continue
    if (!['node', 'way', 'relation'].includes(element.tagName)) continue
    const id = attribute(element, 'id')
    const tags = tagsOf(element)
    if (element.tagName === 'node') {
      nodes.push({ id, lat: Number(attribute(element, 'lat')), lon: Number(attribute(element, 'lon')), tags })
    } else if (element.tagName === 'way') {
      ways.push({
        id, tags, refs: [...element.children].filter(child => child.tagName === 'nd')
          .map(child => attribute(child, 'ref')),
      })
    } else {
      relations.push({
        id, tags, members: [...element.children].filter(child => child.tagName === 'member')
          .map(child => ({
            type: attribute(child, 'type'), ref: attribute(child, 'ref'), role: child.getAttribute('role') ?? '',
          })),
      })
    }
  }
  return buildOsmMap(nodes, ways, relations)
}
