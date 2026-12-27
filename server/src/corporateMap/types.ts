export interface CorporateMapTile {
  col: number
  row: number
  x: number
  y: number
  width: number
  height: number
  file: string
  overlayFile?: string
}

export interface CorporateMapBoothLabel {
  id: string
  label: string
  x: number
  y: number
  width: number
  height: number
  areaName?: string
}

export interface CorporateMapManifest {
  schemaVersion: 1
  mapId: string
  sourceUrl: string
  edition: string | null
  zoom: number
  availableZooms: number[]
  crawledAt: string
  tileWidth: number
  tileHeight: number
  tileStepX: number
  tileStepY: number
  hasOverlay: boolean
  cols: number
  rows: number
  totalWidth: number
  totalHeight: number
  tileCount: number
  boothCount: number
  tiles: CorporateMapTile[]
  booths: CorporateMapBoothLabel[]
}

export type CorporateMapJobStatus =
  | 'idle'
  | 'logging_in'
  | 'discovering'
  | 'downloading'
  | 'completed'
  | 'failed'

export interface CorporateMapCrawlStatus {
  status: CorporateMapJobStatus
  action: string
  downloaded: number
  total: number
  error: string | null
  hasSavedSession: boolean
  hasManifest: boolean
  manifest: CorporateMapManifest | null
}

export interface CrawlCorporateMapRequest {
  username?: string
  password?: string
  useSavedSession?: boolean
  zoomMode?: 'highest' | 'page'
}
