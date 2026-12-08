import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from '../auth/context'
import { requestShinagaki, ShinagakiContext } from './shinagakiContext'
import type { ShinagakiIndicator } from './shinagakiContext'

export default function ShinagakiProvider({ children }: { children: ReactNode }) {
  const userId = useAuth().user?.id
  const [eventId, setEventId] = useState<string | undefined>(undefined)
  const [result, setResult] = useState<{ scope: string; indicators: Record<string, ShinagakiIndicator> } | null>(null)
  const [failure, setFailure] = useState<{ scope: string; message: string } | null>(null)
  const scope = JSON.stringify([userId, eventId])
  const pending = useRef<{ scope: string; controller: AbortController; task: Promise<void>; dirty: boolean } | null>(null)
  const refresh = useCallback((): Promise<void> => {
    if (!userId) return Promise.resolve()
    if (pending.current?.scope === scope) {
      pending.current.dirty = true
      return pending.current.task
    }
    const controller = new AbortController()
    const entry = { scope, controller, task: Promise.resolve(), dirty: false }
    pending.current = entry
    const query = eventId ? `?eventId=${encodeURIComponent(eventId)}` : ''
    entry.task = (async () => {
      do {
        entry.dirty = false
        const indicators = await requestShinagaki<Record<string, ShinagakiIndicator>>(`/indicators${query}`, controller.signal)
        if (!controller.signal.aborted) { setResult({ scope, indicators }); setFailure(null) }
      } while (entry.dirty && !controller.signal.aborted)
    })()
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        console.error('Shinagaki indicators failed:', error)
        setFailure({ scope, message: error instanceof Error ? error.message : '品书状态读取失败' })
      }).finally(() => { if (pending.current?.controller === controller) pending.current = null })
    return entry.task
  }, [userId, eventId, scope])
  useEffect(() => {
    void refresh()
    return () => { pending.current?.controller.abort(); pending.current = null }
  }, [refresh])
  return <ShinagakiContext.Provider value={{
    indicators: result && result.scope === scope ? result.indicators : {},
    error: failure && failure.scope === scope ? failure.message : null,
    eventId,
    setEventId,
    refresh,
  }}>{children}</ShinagakiContext.Provider>
}
