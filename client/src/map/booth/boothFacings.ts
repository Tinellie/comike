import { inferBoothFacingsFromPaths } from '../../preview/boothFacing'
import type { MapHall } from '../hall/halls'

const facings = new WeakMap<MapHall, ReturnType<typeof inferBoothFacingsFromPaths>>()

export function hallFacings(hall: MapHall) {
  let facing = facings.get(hall)
  if (!facing) {
    const outline = hall.page.hallOutline
    const method = hall.name === '\u897f12' && outline && outline.polygon.length > 4 ? 'layout_notch'
      : hall.name === '\u535712' && outline?.polygon.length === 4 ? 'nonwhite_bbox' : 'closed_frame'
    const graph = hall.pathGraph
    facing = inferBoothFacingsFromPaths({
      ...hall.page,
      hallOutline: outline && { ...outline, method },
      venue: { label: hall.name, rawText: null, recognitionScore: null, status: 'not_run', issues: [] },
    }, graph?.edges.filter(edge => edge.kind === 'indoor').map(edge => [
      graph.nodes[edge.from], graph.nodes[edge.to],
    ]) ?? [])
    facings.set(hall, facing)
  }
  return facing
}
