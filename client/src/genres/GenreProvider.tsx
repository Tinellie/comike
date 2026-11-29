import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { GenreContext } from './context'
import type { Language } from './context'
import { storedLanguage, translationLanguage } from './language'
import type { TranslationLanguage } from './language'

const storageKey = 'comike.genreLanguage'
interface Settings { language: Language }
interface Translation { source: string; language: TranslationLanguage; translation: string }
interface Result { translations: Translation[]; status: 'idle' | 'running' | 'complete' | 'failed'; message?: string }

function readSettings(): Settings {
  try {
    const saved = localStorage.getItem(storageKey)
    return { language: storedLanguage(saved ? JSON.parse(saved) : null) }
  } catch (error) { console.error('Genre settings could not be read:', error) }
  return { language: 'ja' }
}

async function request(path: string, signal: AbortSignal, method = 'GET'): Promise<Result> {
  const response = await fetch(`/api/genres${path}`, { method, cache: 'no-store', signal })
  if (!response.ok) {
    const body: unknown = await response.json()
    throw new Error(body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
      ? body.message : `类别译名请求失败（HTTP ${response.status}）`)
  }
  return response.json()
}

export default function GenreProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState(readSettings)
  const [translations, setTranslations] = useState<Translation[]>([])
  const [count, setCount] = useState(0)
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const active = count > 0
  const register = useCallback(() => {
    setCount(value => value + 1)
    setRevision(value => value + 1)
    return () => setCount(value => value - 1)
  }, [])
  const update = useCallback((next: Settings) => {
    setSettings(next)
    try { localStorage.setItem(storageKey, JSON.stringify(next)) }
    catch (reason) { console.error('Genre settings could not be saved:', reason); setError('语言设置无法保存到浏览器') }
  }, [])
  const retry = useCallback(() => { setError(null); setRevision(value => value + 1) }, [])

  useEffect(() => {
    if (settings.language === 'ja' || !active) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function poll() {
      const result = await request('', controller.signal)
      if (controller.signal.aborted) return
      setTranslations(result.translations)
      setStatus(result.status)
      if (result.status === 'failed') setError(result.message ?? '类别翻译失败')
      else setError(null)
      if (result.status === 'running') timer = setTimeout(() => { void poll().catch(fail) }, 3000)
    }
    function fail(reason: unknown) {
      if (controller.signal.aborted) return
      console.error('Genre translations failed:', reason)
      setError(reason instanceof Error ? reason.message : '类别翻译失败')
    }
    void request('/translate', controller.signal, 'POST').then(poll).catch(fail)
    return () => { controller.abort(); if (timer) clearTimeout(timer) }
  }, [settings.language, active, revision])

  const translated = useMemo(() => new Map(translations.filter(row =>
    row.language === translationLanguage(row.source, settings.language))
    .map(row => [row.source, row.translation])), [translations, settings.language])
  const text = useCallback((name: string) => settings.language === 'ja' ? name : translated.get(name) ?? name,
    [settings.language, translated])
  const value = useMemo(() => ({
    ...settings, enabled: settings.language !== 'ja',
    setLanguage: (language: Language) => update({ language }),
    text, register, status, error, retry,
  }), [settings, update, text, register, status, error, retry])
  return <GenreContext.Provider value={value}>{children}</GenreContext.Provider>
}
