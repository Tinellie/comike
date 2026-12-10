export interface CrawlerStatus {
  id: string | null
  status: string
  action: string
  total: number
  processed: number
  succeeded: number
  failed: number
  listComplete: boolean
  comiket: number | null
  sample: Record<string, unknown> | null
  errors: { id: string; message: string }[]
  listCache: { total: number; completedAt: string; comiket: number | null } | null
  login: { open: boolean; authenticated: boolean; width: number; height: number; opening?: boolean; error?: string | null }
}

export interface OrganizationStatus {
  event: { eventId: string; comiket: number } | null
  vacancies: number
  vacancyReady: boolean
  genreReady: boolean
  organizing: boolean
}
