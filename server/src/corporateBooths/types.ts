export interface CorporateBoothRecord {
  id: string
  event_id: string
  booth_name: string
  booth_number: string
  description: string | null
  official_url: string | null
  image: string | null
  source_url: string
  last_crawled_at: string
}

export type CorporateBoothJobStatus =
  | 'idle'
  | 'logging_in'
  | 'listing'
  | 'details'
  | 'saving'
  | 'completed'
  | 'failed'

export interface CorporateBoothCrawlStatus {
  status: CorporateBoothJobStatus
  action: string
  total: number
  processed: number
  succeeded: number
  failed: number
  error: string | null
  errors: Array<{ id: string; message: string }>
  hasSavedSession: boolean
  storedCount: number
}

export interface CrawlCorporateBoothsRequest {
  username?: string
  password?: string
  useSavedSession?: boolean
}

export interface CorporateBoothFavorite {
  boothId: string
  boothNumber: string | null
  colour: string | null
  memo: string
}

export interface CorporateBoothFavoritePatch {
  colour?: string | null
  memo?: string
}

export interface CorporateBoothRepository {
  list(eventId?: string): Promise<CorporateBoothRecord[]>
  findById(id: string): Promise<CorporateBoothRecord | null>
  syncAll(rows: CorporateBoothRecord[]): Promise<number>
  listFavorites(userId: string): Promise<CorporateBoothFavorite[]>
  getFavorite(id: string, userId: string): Promise<{ colour: string | null; memo: string } | null>
  editFavorite(
    id: string,
    userId: string,
    patch: CorporateBoothFavoritePatch,
  ): Promise<{ boothId: string; colour: string | null; memo: string }>
}
