export interface CorporateBoothRecord {
  id: string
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

export interface CorporateBoothRepository {
  list(): Promise<CorporateBoothRecord[]>
  findById(id: string): Promise<CorporateBoothRecord | null>
  syncAll(rows: CorporateBoothRecord[]): Promise<number>
}
