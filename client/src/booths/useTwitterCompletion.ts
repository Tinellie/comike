import { useCallback, useEffect, useRef, useState } from 'react'
import { readBoothApi } from './api'
import type { BoothListItem, TwitterCompletionStatus } from './api'

function wait(signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, 1500)
    signal.addEventListener('abort', abort, { once: true })
  })
}

export function useTwitterCompletion(
  scope: string, enabled: boolean,
  onChanges: (changes: TwitterCompletionStatus['changes']) => void,
) {
  const [failure, setFailure] = useState<{ scope: string; message: string } | null>(null)
  const requests = useRef(new Set<AbortController>())
  const activeIds = useRef(new Set<string>())
  const onChangesRef = useRef(onChanges)
  useEffect(() => { onChangesRef.current = onChanges }, [onChanges])
  useEffect(() => () => {
    for (const controller of requests.current) controller.abort()
    requests.current.clear()
    activeIds.current = new Set()
  }, [scope, enabled])

  const complete = useCallback((rows: readonly BoothListItem[]) => {
    if (!enabled) return
    const active = activeIds.current
    const ids = [...new Set(rows.filter(row => row.pixiv_id?.trim() && !row.twitter_id?.trim())
      .map(row => row.id))].filter(id => !active.has(id))
    if (!ids.length) return
    for (const id of ids) active.add(id)
    const controller = new AbortController()
    requests.current.add(controller)
    const signal = controller.signal
    async function run() {
      try {
        for (let offset = 0; offset < ids.length; offset += 40) {
          signal.throwIfAborted()
          const response = await fetch('/api/booths/twitter-completion/start', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ boothIds: ids.slice(offset, offset + 40) }),
            signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
          })
          let result: TwitterCompletionStatus = await response.json()
          if (!response.ok) throw new Error(result.message ?? 'Twitter 自动补全启动失败')
          const seen = new Set<string>()
          while (true) {
            signal.throwIfAborted()
            const changes = result.changes.filter(change => !seen.has(change.id))
            for (const change of changes) seen.add(change.id)
            if (changes.length) onChangesRef.current(changes)
            if (result.status === 'succeeded' || result.status === 'failed') {
              if (result.status === 'failed') throw new Error(result.message ?? 'Twitter 自动补全失败')
              break
            }
            await wait(signal)
            result = await readBoothApi<TwitterCompletionStatus>(`/twitter-completion/status/${result.jobId}`, signal)
          }
        }
      } catch (reason) {
        if (signal.aborted) return
        console.error('Automatic Twitter completion failed:', reason)
        setFailure({ scope, message: reason instanceof Error ? reason.message : 'Twitter 自动补全失败' })
      } finally {
        for (const id of ids) active.delete(id)
        requests.current.delete(controller)
      }
    }
    void run()
  }, [scope, enabled])

  return {
    complete,
    error: failure?.scope === scope ? failure.message : null,
    retry: (rows: readonly BoothListItem[]) => { setFailure(null); complete(rows) },
  }
}
