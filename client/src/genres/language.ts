export type TranslationLanguage = 'zh' | 'en' | 'ja'
export type Language = TranslationLanguage | 'mixed'

export function isLanguage(value: unknown): value is Language {
  return value === 'zh' || value === 'en' || value === 'ja' || value === 'mixed'
}

export function storedLanguage(value: unknown): Language {
  if (value === null) return 'ja'
  if (value && typeof value === 'object' && 'language' in value && isLanguage(value.language)
    && (!('enabled' in value) || typeof value.enabled === 'boolean')) {
    return 'enabled' in value && !value.enabled ? 'ja' : value.language
  }
  throw new Error('Invalid genre language settings')
}

export function translationLanguage(source: string, language: Language): TranslationLanguage {
  if (language !== 'mixed') return language
  return /[\p{Script=Hiragana}\p{Script=Han}]/u.test(source) ? 'zh' : 'en'
}