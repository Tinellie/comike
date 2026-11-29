export interface GenreIconSource { key: string; url: string | null }

export const genreIconsChanged = 'comike:genre-icons-changed'

export async function readGenreIconResponse(response: Response): Promise<GenreIconSource[]> {
  const body: unknown = await response.json()
  if (!response.ok) throw new Error(body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
    ? body.message : `Genre 头图请求失败（HTTP ${response.status}）`)
  if (!body || typeof body !== 'object' || !('icons' in body) || !Array.isArray(body.icons)
    || !body.icons.every((icon: unknown): icon is GenreIconSource => !!icon && typeof icon === 'object'
      && 'key' in icon && typeof icon.key === 'string' && 'url' in icon
      && (icon.url === null || typeof icon.url === 'string'))) throw new Error('Genre 头图响应无效')
  return body.icons
}

export async function setBoothGenreIcon(boothId: string, imageIndex: 1 | 2 = 1) {
  const response = await fetch(`/api/genre-icons/${encodeURIComponent(boothId)}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageIndex }), signal: AbortSignal.timeout(30_000),
  })
  const icons = await readGenreIconResponse(response)
  if (icons.length !== 1 || !icons[0]?.url) throw new Error('Genre 头图保存响应无效')
  window.dispatchEvent(new Event(genreIconsChanged))
}
