import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { GenreContext } from './context'
import type { Language } from './context'

const storageKey = 'comike.genreLanguage'
interface Settings { enabled: boolean; language: Language }
interface Translation { source: string; language: Language; translation: string }
interface Result { translations: Translation[]; status: 'idle' | 'running' | 'complete' | 'failed'; message?: string }

function isLanguage(value: unknown): value is Language {
  return value === 'zh' || value === 'en' || value === 'ja'
}

function readSettings(): Settings {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved) {
      const value: unknown = JSON.parse(saved)
      if (value && typeof value === 'object' && 'enabled' in value && typeof value.enabled === 'boolean'
        && 'language' in value && isLanguage(value.language)) return { enabled: value.enabled, language: value.language }
      throw new Error('Invalid genre language settings')
    }
  } catch (error) { console.error('Genre settings could not be read:', error) }
  return { enabled: false, language: 'ja' }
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
    if (!settings.enabled || !active) return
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
  }, [settings.enabled, settings.language, active, revision])

  const translated = useMemo(() => new Map(translations.filter(row => row.language === settings.language)
    .map(row => [row.source, row.translation])), [translations, settings.language])
  const text = useCallback((name: string) => settings.enabled ? translated.get(name) ?? name : name,
    [settings.enabled, translated])
  const value = useMemo(() => ({
    ...settings, setEnabled: (enabled: boolean) => update({ ...settings, enabled }),
    setLanguage: (language: Language) => update({ ...settings, language }),
    text, register, status, error, retry,
  }), [settings, update, text, register, status, error, retry])
  return <GenreContext.Provider value={value}>{children}</GenreContext.Provider>
}
