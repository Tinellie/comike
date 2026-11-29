import { useCallback, useEffect, useRef, useState } from 'react'

interface Icon { key: string; url: string | null }
interface Result { key: string; keys: string; icons: Icon[]; error: string | null }

export function useGenreIcons(keys: string[], active: boolean) {
  const keysKey = JSON.stringify(keys)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  const force = useRef(false)
  const [failedUrls, setFailedUrls] = useState<ReadonlySet<string>>(() => new Set())
  const key = JSON.stringify([keysKey, revision])
  const retry = useCallback(() => { force.current = true; setRevision(value => value + 1) }, [setRevision])
  const onMissing = useCallback((url: string) => {
    if (failedUrls.has(url)) return
    setFailedUrls(previous => new Set(previous).add(url))
    retry()
  }, [failedUrls, retry, setFailedUrls])
  const onLoaded = useCallback((url: string) => setFailedUrls(previous => {
    if (!previous.has(url)) return previous
    const next = new Set(previous)
    next.delete(url)
    return next
  }), [setFailedUrls])
  useEffect(() => {
    if (!active || JSON.parse(keysKey).length === 0) return
    const controller = new AbortController()
    const refresh = force.current
    force.current = false
    void fetch('/api/genre-icons', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keys: JSON.parse(keysKey), refresh }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]),
    }).then(async response => {
      const body: unknown = await response.json()
      if (!response.ok) throw new Error(body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
        ? body.message : `Genre 头图读取失败（HTTP ${response.status}）`)
      if (!body || typeof body !== 'object' || !('icons' in body) || !Array.isArray(body.icons)
        || !body.icons.every((icon: unknown): icon is Icon => !!icon && typeof icon === 'object'
          && 'key' in icon && typeof icon.key === 'string' && 'url' in icon
          && (icon.url === null || typeof icon.url === 'string'))
        || JSON.stringify(body.icons.map(icon => icon.key)) !== keysKey) throw new Error('Genre 头图响应无效')
      if (controller.signal.aborted) return
      setResult({ key, keys: keysKey, icons: body.icons,
        error: body.icons.some(icon => icon.url === null) ? '部分 Genre 暂无可用图片' : null })
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      console.error('Genre icons failed:', reason)
      setResult(previous => ({ key, keys: keysKey, icons: previous?.keys === keysKey ? previous.icons : [],
        error: reason instanceof Error ? reason.message : 'Genre 头图读取失败' }))
    })
    return () => controller.abort()
  }, [active, key, keysKey])
  const current = result?.keys === keysKey ? result : null
  return {
    urls: new Map(current?.icons.map(icon => [icon.key, icon.url]) ?? []),
    loading: active && keys.length > 0 && result?.key !== key,
    error: current?.error ?? (current?.icons.some(icon => icon.url && failedUrls.has(icon.url))
      ? '部分 Genre 头图加载失败' : null),
    retry, onMissing, onLoaded, attempt: revision,
  }
}
