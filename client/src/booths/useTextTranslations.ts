import { useEffect, useState } from 'react'
import { useAuth } from '../auth/context'
import { useGenreSettings } from '../genres/context'
import { translatedText } from './translations'
import type { TextField, TextTranslation } from './translations'

export function useTextTranslations(id: string | undefined, colour: string | null | undefined,
  sources: Partial<Record<TextField, string | null>>, visible: boolean) {
  const { user } = useAuth()
  const { enabled, language } = useGenreSettings()
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ key: string; rows: TextTranslation[]; error: string | null } | null>(null)
  const fields = (Object.keys(sources) as TextField[]).filter(field => sources[field]?.trim())
  const key = JSON.stringify([user?.id, enabled, language, id, colour, sources])
  const fieldsKey = JSON.stringify(fields)
  const displayActive = !!user && enabled && !!id && !!colour && fields.length > 0
  const fetchActive = displayActive && visible
  useEffect(() => {
    if (!fetchActive) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let first = true
    async function poll() {
      const response = await fetch(`/api/booth-translations/${id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: JSON.parse(fieldsKey), language, retry: first && revision > 0 }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
      })
      first = false
      const body: { fields?: TextTranslation[]; pending?: boolean; message?: string } = await response.json()
      if (!response.ok) throw new Error(body.message ?? `文本翻译读取失败（HTTP ${response.status}）`)
      if (controller.signal.aborted) return
      if (!Array.isArray(body.fields) || typeof body.pending !== 'boolean') throw new Error('文本翻译响应无效')
      setResult({ key, rows: body.fields, error: body.fields.find(row => row.error)?.error ?? null })
      if (body.pending) timer = setTimeout(() => { void poll().catch(fail) }, 3000)
    }
    function fail(reason: unknown) {
      if (controller.signal.aborted) return
      console.error('Booth text translations failed:', reason)
      setResult(previous => ({ key, rows: previous?.key === key ? previous.rows : [],
        error: reason instanceof Error ? reason.message : '文本翻译失败' }))
    }
    void poll().catch(fail)
    return () => { controller.abort(); if (timer) clearTimeout(timer) }
  }, [fetchActive, key, id, fieldsKey, language, revision])
  const current = displayActive && result?.key === key ? result : null
  return {
    text: (field: TextField, source: string | null, truncated = false) =>
      translatedText(current?.rows ?? [], field, source, truncated),
    error: current?.error ?? null,
    retry: () => setRevision(value => value + 1),
  }
}
