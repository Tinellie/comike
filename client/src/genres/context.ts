import { createContext, useContext, useEffect } from 'react'
import type { Language } from './language'

export type { Language } from './language'
export interface GenreContextValue {
  enabled: boolean
  language: Language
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
