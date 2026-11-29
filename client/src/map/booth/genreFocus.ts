import type { GenreBoothLocation, MapRectangle } from '../../booths/api'
import type { Point, Size, Viewport } from '../basemap/viewport'
import { worldToScreen } from '../basemap/viewport'
import { hallMatrix } from '../hall/halls'
import type { HallTransforms, MapHall } from '../hall/halls'
import { locateBooths } from './boothLocations'

export function genreFocusTarget(halls: readonly MapHall[], transforms: HallTransforms,
  locations: readonly GenreBoothLocation[]) {
  const visible = new Set(halls.map(hall => hall.name))
  const seen = new Set<MapRectangle>()
  const projected: Point[][] = []
  let unmatched = 0
  for (const { match } of locateBooths(halls, locations.filter(location => visible.has(location.hallGroup)))) {
    if (!match) { unmatched++; continue }
    if (seen.has(match.bbox)) continue
    seen.add(match.bbox)
    const hall = halls.find(hall => hall.index === match.hallIndex)
    const placement = transforms.placements.find(placement => placement.hallIndex === match.hallIndex)
    if (!hall || !placement) throw new Error('Genre 摊位缺少场馆定位数据')
    const [a, b, c, d, e, f] = hallMatrix(hall, placement)
    const { x, y, width, height } = match.bbox
    projected.push([{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]
      .map(point => ({ x: a * point.x + c * point.y + e, y: b * point.x + d * point.y + f })))
  }
  if (!projected.length) throw new Error('当前显示楼层没有可定位的 Genre 摊位')
  const sum = projected.reduce((total, corners) => ({
    x: total.x + (corners[0].x + corners[2].x) / 2,
    y: total.y + (corners[0].y + corners[2].y) / 2,
  }), { x: 0, y: 0 })
  return { center: { x: sum.x / projected.length, y: sum.y / projected.length },
    first: projected[0], unmatched }
}

export interface GenreMarker { corners: Point[]; color: string; started: number }

export function drawGenreMarker(ctx: CanvasRenderingContext2D, view: Viewport, size: Size,
  marker: GenreMarker, time: number, reducedMotion: boolean) {
  const progress = Math.max(0, (time - marker.started) / 2400)
  if (progress >= 1) return false
  const points = marker.corners.map(point => worldToScreen(point, view, size))
  const center = { x: (points[0].x + points[2].x) / 2, y: (points[0].y + points[2].y) / 2 }
  const radius = Math.max(14, Math.hypot(points[0].x - center.x, points[0].y - center.y)) + 6
    + (reducedMotion ? 0 : 6 * Math.sin(progress * Math.PI * 4) ** 2)
  ctx.save()
  ctx.globalAlpha = 1 - progress
  ctx.lineJoin = 'round'
  ctx.beginPath()
  points.forEach((point, index) => {
    if (index === 0) ctx.moveTo(point.x, point.y)
    else ctx.lineTo(point.x, point.y)
  })
  ctx.closePath()
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 7; ctx.stroke()
  ctx.strokeStyle = marker.color; ctx.lineWidth = 4; ctx.stroke()
  ctx.beginPath()
  ctx.arc(center.x, center.y, radius, 0, 2 * Math.PI)
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.stroke()
  ctx.strokeStyle = marker.color; ctx.lineWidth = 3; ctx.stroke()
  ctx.restore()
  return true
}
