import { useCallback, useEffect, useState } from 'react'
import { readBoothApi } from '../../booths/api'
import type { MapBoothImage } from '../../booths/api'

export function useMapBoothImages(eventId: string | undefined, weekday: string, enabled: boolean) {
  const [attempt, setAttempt] = useState(0)
  const scope = JSON.stringify([eventId, weekday, enabled, attempt])
  const [state, setState] = useState<{
    scope: string; rows: MapBoothImage[] | null; error: string | null
  } | null>(null)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    void (async () => {
      try {
        if (!eventId || !weekday) throw new Error('地图活动或日目尚未就绪')
        const query = new URLSearchParams({ eventId, weekday })
        const result = await readBoothApi<{ booths: MapBoothImage[] }>(`/map-images?${query}`, controller.signal)
        if (!controller.signal.aborted) setState({ scope, rows: result.booths, error: null })
      } catch (reason) {
        if (controller.signal.aborted) return
        console.error('Map booth image metadata failed:', reason)
        setState({ scope, rows: null,
          error: reason instanceof Error ? reason.message : '摊位图片信息读取失败' })
      }
    })()
    return () => controller.abort()
  }, [scope, eventId, weekday, enabled, attempt])
  const current = enabled && state?.scope === scope ? state : null
  const reportError = useCallback((error: string) => {
    setState(previous => previous?.scope === scope ? { ...previous, error } : previous)
  }, [scope])
  return { rows: current?.rows ?? null, loading: enabled && !current, error: current?.error ?? null,
    reportError, retry: () => setAttempt(value => value + 1) }
}
