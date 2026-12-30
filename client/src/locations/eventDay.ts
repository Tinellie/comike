const MS_PER_DAY = 86_400_000
const JST_OFFSET_MS = 9 * 3_600_000
const DAY_END_HOUR_JST = 19

function parseStartDayNumber(value: string | null | undefined): number | null {
  if (!value) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim())
  if (!match) return null
  return Math.floor(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / MS_PER_DAY)
}

function jstDayNumber(now: Date): number {
  const jst = new Date(now.getTime() + JST_OFFSET_MS)
  const day = Math.floor(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate()) / MS_PER_DAY)
  return jst.getUTCHours() >= DAY_END_HOUR_JST ? day + 1 : day
}

export function pickDayByDate<T extends { weekday: string; order: number }>(
  days: readonly T[],
  startDate: string | null | undefined,
  now: Date = new Date(),
): T | null {
  if (!days.length) return null
  const startDay = parseStartDayNumber(startDate)
  if (startDay === null) return days[0]!
  const today = jstDayNumber(now)
  let best = days[0]!
  let bestDiff = Math.abs(startDay + (best.order - 1) - today)
  for (let i = 1; i < days.length; i += 1) {
    const candidate = days[i]!
    const diff = Math.abs(startDay + (candidate.order - 1) - today)
    if (diff < bestDiff) {
      best = candidate
      bestDiff = diff
    }
  }
  return best
}
