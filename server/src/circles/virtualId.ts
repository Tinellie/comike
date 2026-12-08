const DISAMBIGUATORS = '0123456789abcdefghijklmnopqrstuvwxyz'

export function isVirtualCircleId(circleId: string): boolean {
  return /^000\d+[0-9a-z]?$/i.test(circleId)
}

export function buildVirtualCircleId(boothId: string, isTaken?: (candidate: string) => boolean): string {
  const normalized = boothId.trim()
  if (!normalized) throw new Error('boothId 不能为空，无法生成虚拟 circle_id')
  const base = `000${normalized}`
  if (!isTaken || !isTaken(base)) return base
  for (const suffix of DISAMBIGUATORS) {
    const candidate = `${base}${suffix}`
    if (!isTaken(candidate)) return candidate
  }
  throw new Error(`无法为 booth ${boothId} 生成唯一的虚拟 circle_id`)
}
