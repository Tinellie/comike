import { createContext, useContext, useEffect } from 'react'

export type Language = 'zh' | 'en' | 'ja'
export interface GenreContextValue {
  enabled: boolean
  language: Language
  setEnabled: (enabled: boolean) => void
  setLanguage: (language: Language) => void
  text: (name: string) => string
  register: () => () => void
  status: string
  error: string | null
  retry: () => void
}
export const GenreContext = createContext<GenreContextValue | null>(null)

export function useGenreSettings() {
  const context = useContext(GenreContext)
  if (!context) throw new Error('GenreProvider is missing')
  return context
}

export function useGenreText(active: boolean, data?: unknown) {
  const { text, register } = useGenreSettings()
  useEffect(() => active ? register() : undefined, [active, data, register])
  return text
}
