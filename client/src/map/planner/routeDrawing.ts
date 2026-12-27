import { worldToScreen } from '../basemap/viewport'
import type { Point, Size, Viewport } from '../basemap/viewport'

const plannerHueBase = 220
const plannerHueRange = 360

function plannerHue(progress: number) {
  return plannerHueBase + plannerHueRange * (1 - progress)
}

export function plannerProgressColor(progress: number) {
  return `hsl(${plannerHue(progress)}, 85%, 42%)`
}

export function plannerGradient(ctx: CanvasRenderingContext2D, a: Point, b: Point, from: number, to: number,
  color: (progress: number, offset: number) => string = plannerProgressColor) {
  const gradient = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
  gradient.addColorStop(0, color(from, 0))
  // Canvas interpolates RGB; stop at each hue-sector boundary to preserve the color sweep.
  for (let hue = Math.ceil(plannerHue(from) / 60) * 60 - 60; hue > plannerHueBase; hue -= 60) {
    const progress = 1 - (hue - plannerHueBase) / plannerHueRange
    if (progress >= to) break
    if (progress > from) {
      const offset = (progress - from) / (to - from)
      gradient.addColorStop(offset, color(progress, offset))
    }
  }
  gradient.addColorStop(1, color(to, 1))
  return gradient
}

export function drawRoutePulses(ctx: CanvasRenderingContext2D, view: Viewport, size: Size,
  pixelRatio: number, metersPerUnit: number, time: number,
  segments: readonly { start: Point; end: Point; from: number; to: number; filtered?: boolean }[],
  flashes: readonly { corners: Point[]; distance: number; colour: string; filtered?: boolean }[]) {
  const pulseLength = 128 * metersPerUnit / view.scale, radius = 3.5
  const speed = 0.18 // Ground meters per millisecond.
  const spacing = 10240 / 12 // Ground meters between pulse heads.
  const phase = time * speed % spacing
  let offset = phase
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
  ctx.clearRect(0, 0, size.width, size.height)
  ctx.lineWidth = radius * 2
  ctx.lineCap = 'round'
  for (const { start, end, from, to, filtered } of segments) {
    const a = worldToScreen(start, view, size)
    const b = worldToScreen(end, view, size)
    const length = Math.hypot(end.x - start.x, end.y - start.y) * metersPerUnit
    if (!length) continue
    let first = 0, last = 1
    for (const axis of ['x', 'y'] as const) {
      const limit = axis === 'x' ? size.width : size.height
      const delta = b[axis] - a[axis]
      if (delta === 0) {
        if (a[axis] < -radius || a[axis] > limit + radius) last = -1
        continue
      }
      const low = (-radius - a[axis]) / delta
      const high = (limit + radius - a[axis]) / delta
      first = Math.max(first, Math.min(low, high))
      last = Math.min(last, Math.max(low, high))
    }
    if (first <= last) {
      const visibleStart = first * length, visibleEnd = last * length
      const advance = Math.ceil((visibleStart - offset) / spacing)
      const pointAt = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
      for (let head = offset + advance * spacing; head - pulseLength < visibleEnd; head += spacing) {
        const tail = head - pulseLength
        const begin = Math.max(tail, visibleStart), finish = Math.min(head, visibleEnd)
        if (begin >= finish) continue
        const p = pointAt(begin / length), q = pointAt(finish / length)
        ctx.strokeStyle = plannerGradient(ctx, p, q,
          from + (to - from) * begin / length, from + (to - from) * finish / length,
          (progress, t) => {
            const opacity = (begin - tail + (finish - begin) * t) / pulseLength
            return filtered
              ? `rgba(148, 163, 184, ${opacity * 0.5})`
              : `hsl(${plannerHue(progress)}, 85%, 65%, ${opacity})`
          })
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(q.x, q.y)
        ctx.stroke()
      }
    }
    offset = ((offset - length) % spacing + spacing) % spacing
  }
  const flashDuration = 1200
  ctx.save()
  ctx.lineJoin = 'round'
  for (const { corners, distance, colour, filtered } of flashes) {
    const sinceArrival = ((phase - distance * metersPerUnit) % spacing + spacing) % spacing / speed
    if (sinceArrival >= flashDuration) continue
    const progress = sinceArrival / flashDuration
    const strength = 1 - progress ** 2
    const alphaScale = filtered ? 0.45 : 1
    const tint = filtered ? '#94a3b8' : colour
    const points = corners.map(corner => worldToScreen(corner, view, size))
    ctx.beginPath()
    points.forEach(({ x, y }, index) => {
      if (index === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.closePath()
    ctx.globalAlpha = 0.9 * strength * alphaScale
    ctx.fillStyle = tint
    ctx.fill()
    ctx.globalAlpha = strength * alphaScale
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 8
    ctx.stroke()
    ctx.strokeStyle = tint
    ctx.lineWidth = 5
    ctx.stroke()
    const [a, , b] = points
    const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    const radius = Math.hypot(a.x - center.x, a.y - center.y)
    if (radius > 0) {
      const expansion = 1 + 12 * (1 - (1 - progress) ** 2) / radius
      ctx.beginPath()
      points.forEach((point, index) => {
        const x = center.x + (point.x - center.x) * expansion
        const y = center.y + (point.y - center.y) * expansion
        if (index === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      })
      ctx.closePath()
      ctx.globalAlpha = 0.85 * strength * alphaScale
      ctx.lineWidth = 4
      ctx.stroke()
    }
  }
  ctx.restore()
}
