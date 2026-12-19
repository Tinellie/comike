export interface HallDirectionColor {
  code: 'E' | 'W' | 'S' | 'N'
  prefix: '東' | '西' | '南' | '北'
  color: string
}

export const HALL_DIRECTION_COLORS: readonly HallDirectionColor[] = [
  { code: 'E', prefix: '東', color: '#b43a3a' },
  { code: 'W', prefix: '西', color: '#2a57ad' },
  { code: 'S', prefix: '南', color: '#2f8a4d' },
  { code: 'N', prefix: '北', color: '#ad7132' },
]

export function hallColor(hallName: string): string | null {
  const trimmed = hallName.trim()
  for (const entry of HALL_DIRECTION_COLORS) {
    if (trimmed.startsWith(entry.prefix) || trimmed.startsWith(entry.code)) {
      return entry.color
    }
  }
  return null
}

function hallDirectionRank(hallName: string): number {
  const trimmed = hallName.trim()
  const index = HALL_DIRECTION_COLORS.findIndex(
    entry => trimmed.startsWith(entry.prefix) || trimmed.startsWith(entry.code),
  )
  return index === -1 ? HALL_DIRECTION_COLORS.length : index
}

export function compareHallNames(a: string, b: string): number {
  const rankDiff = hallDirectionRank(a) - hallDirectionRank(b)
  if (rankDiff !== 0) return rankDiff
  return a.localeCompare(b, 'ja', { numeric: true })
}
