import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from '../auth/context'
import { requestShinagaki, ShinagakiContext } from './shinagakiContext'
import type { ShinagakiIndicator } from './shinagakiContext'

export default function ShinagakiProvider({ children }: { children: ReactNode }) {
  const userId = useAuth().user?.id
  const [result, setResult] = useState<{ userId: string; indicators: Record<string, ShinagakiIndicator> } | null>(null)
  const [failure, setFailure] = useState<{ userId: string; message: string } | null>(null)
  const pending = useRef<{ userId: string; controller: AbortController; task: Promise<void>; dirty: boolean } | null>(null)
  const refresh = useCallback((): Promise<void> => {
    if (!userId) return Promise.resolve()
    if (pending.current?.userId === userId) {
      pending.current.dirty = true
      return pending.current.task
    }
    const controller = new AbortController()
    const entry = { userId, controller, task: Promise.resolve(), dirty: false }
    pending.current = entry
    entry.task = (async () => {
      do {
        entry.dirty = false
        const indicators = await requestShinagaki<Record<string, ShinagakiIndicator>>('/indicators', controller.signal)
        if (!controller.signal.aborted) { setResult({ userId, indicators }); setFailure(null) }
      } while (entry.dirty && !controller.signal.aborted)
    })()
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        console.error('Shinagaki indicators failed:', error)
        setFailure({ userId, message: error instanceof Error ? error.message : '品书状态读取失败' })
      }).finally(() => { if (pending.current?.controller === controller) pending.current = null })
    return entry.task
  }, [userId])
  useEffect(() => {
    void refresh()
    return () => { pending.current?.controller.abort(); pending.current = null }
  }, [refresh])
  return <ShinagakiContext.Provider value={{
    indicators: result && result.userId === userId ? result.indicators : {},
    error: failure && failure.userId === userId ? failure.message : null, refresh,
  }}>{children}</ShinagakiContext.Provider>
}
