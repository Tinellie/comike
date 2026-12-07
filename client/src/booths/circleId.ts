export function isVirtualCircleId(circleId: string | null | undefined): boolean {
  return !!circleId && /^000\d+[0-9a-z]?$/i.test(circleId)
}

export function realCircleId(circleId: string | null | undefined): string | null {
  return circleId && !isVirtualCircleId(circleId) ? circleId : null
}
