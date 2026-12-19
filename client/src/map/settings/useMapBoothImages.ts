import { useCallback, useEffect, useState } from 'react'
import { readBoothApi } from '../../booths/api'
import type { MapBoothImage } from '../../booths/api'

const mapImagesCache = new Map<string, MapBoothImage[]>()

export function useMapBoothImages(eventId: string | undefined, weekday: string, enabled: boolean) {
  const [attempt, setAttempt] = useState(0)
  const cacheKey = eventId && weekday ? `${eventId}:${weekday}` : ''
  const scope = JSON.stringify([eventId, weekday, enabled, attempt])
  const [state, setState] = useState<{
    scope: string; rows: MapBoothImage[] | null; error: string | null
  } | null>(null)

  const cachedRows = enabled && cacheKey ? (mapImagesCache.get(cacheKey) ?? null) : null

  useEffect(() => {
    if (!enabled || !eventId || !weekday) return
    if (mapImagesCache.has(cacheKey) && attempt === 0) return
    const controller = new AbortController()
    void (async () => {
      try {
        const query = new URLSearchParams({ eventId, weekday })
        const result = await readBoothApi<{ booths: MapBoothImage[] }>(`/map-images?${query}`, controller.signal)
        if (!controller.signal.aborted) {
          mapImagesCache.set(cacheKey, result.booths)
          setState({ scope, rows: result.booths, error: null })
        }
      } catch (reason) {
        if (controller.signal.aborted) return
        console.error('Map booth image metadata failed:', reason)
        setState({
          scope,
          rows: null,
          error: reason instanceof Error ? reason.message : '摊位图片信息读取失败',
        })
      }
    })()
    return () => controller.abort()
  }, [scope, cacheKey, eventId, weekday, enabled, attempt])

  const current = enabled && state?.scope === scope ? state : null
  const rows = cachedRows ?? current?.rows ?? null
  const reportError = useCallback((error: string) => {
    setState(previous => previous?.scope === scope ? { ...previous, error } : previous)
  }, [scope])

  return {
    rows,
    loading: enabled && Boolean(eventId && weekday) && !rows && !current?.error,
    error: current?.error ?? null,
    reportError,
    retry: () => {
      if (cacheKey) mapImagesCache.delete(cacheKey)
      setAttempt(value => value + 1)
    },
  }
}
