export interface CorporateBoothSummary {
  id: string
  event_id: string
  booth_name: string
  booth_number: string
  description: string | null
  official_url: string | null
  image: string | null
  source_url: string
  last_crawled_at: string
}

const cachedCorporateBooths = new Map<string, CorporateBoothSummary[]>()

export async function fetchCorporateBooths(signal?: AbortSignal, eventId?: string): Promise<CorporateBoothSummary[]> {
  const cacheKey = eventId ?? ''
  const cached = cachedCorporateBooths.get(cacheKey)
  if (cached) return cached
  const query = eventId ? `?${new URLSearchParams({ eventId })}` : ''
  const response = await fetch(`/api/corporate-booths${query}`, {
    cache: 'no-store',
    ...(signal ? { signal } : {}),
  })
  const payload = (await response.json()) as { booths?: CorporateBoothSummary[]; message?: string }
  if (!response.ok) throw new Error(payload.message ?? `企业摊位列表加载失败（HTTP ${response.status}）`)
  const rows = payload.booths ?? []
  cachedCorporateBooths.set(cacheKey, rows)
  return rows
}

export interface CorporateBoothFavorite {
  boothId: string
  boothNumber: string | null
  colour: string | null
  memo: string
}

export async function fetchCorporateFavorites(signal?: AbortSignal): Promise<CorporateBoothFavorite[]> {
  const response = await fetch('/api/corporate-booths/favorites', {
    cache: 'no-store',
    ...(signal ? { signal } : {}),
  })
  const payload = (await response.json()) as { favorites?: CorporateBoothFavorite[]; message?: string }
  if (!response.ok) throw new Error(payload.message ?? `企业收藏加载失败（HTTP ${response.status}）`)
  return payload.favorites ?? []
}

export async function saveCorporateBoothFavorite(
  id: string,
  patch: { colour?: string | null; memo?: string },
): Promise<{ boothId: string; colour: string | null; memo: string }> {
  const response = await fetch(`/api/corporate-booths/${encodeURIComponent(id)}/favorite`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
    signal: AbortSignal.timeout(20_000),
  })
  const payload = (await response.json()) as {
    boothId?: string
    colour?: string | null
    memo?: string
    message?: string
  }
  if (!response.ok) throw new Error(payload.message ?? `保存失败（HTTP ${response.status}）`)
  return {
    boothId: payload.boothId ?? id,
    colour: payload.colour ?? null,
    memo: payload.memo ?? '',
  }
}
