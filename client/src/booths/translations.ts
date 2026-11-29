export type TextField = 'tags' | 'circle_appeal'
export interface TextTranslation {
  field: TextField
  source: string
  translation?: string
  error?: string
}

export function translatedText(rows: readonly TextTranslation[], field: TextField,
  source: string | null, truncated = false): string | null {
  if (!source) return source
  const row = rows.find(row => row.field === field && (truncated
    ? Array.from(row.source).slice(0, 512).join('') === source : row.source === source))
  return row?.translation ?? source
}
