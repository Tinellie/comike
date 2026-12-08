export type SeasonCode = 'wi' | 'sp' | 'su' | 'au'

export type EditionSpec =
  | { kind: 'number'; value: number }
  | { kind: 'season'; year: number; season: SeasonCode }
  | { kind: 'date'; year: number; month: number; day?: number }

export interface EventIdParts {
  seriesCode: string
  branchCode?: string | null | undefined
  editionCode: string
}

export interface EventDraft {
  seriesCode: string
  branchCode?: string | null | undefined
  editionCode: string
  name: string
  shortName: string
  startDate: string
  endDate: string
  venueId?: string | null | undefined
  catalogPrefix?: string | null | undefined
  hasData?: boolean | undefined
}

const SERIES_PATTERN = /^[a-z][a-z0-9]{1,7}$/
const BRANCH_PATTERN = /^[a-z0-9]{2,8}$/
const EDITION_NUMBER_PATTERN = /^[1-9]\d{0,11}$/
const EDITION_SEASON_PATTERN = /^\d{4}(?:wi|sp|su|au)$/
const EDITION_DATE_PATTERN = /^\d{4}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])?$/
const ISO_DATE_PATTERN = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/
const VENUE_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/

export function formatEditionCode(spec: EditionSpec): string {
  if (spec.kind === 'number') {
    if (!Number.isSafeInteger(spec.value) || spec.value < 1) {
      throw new Error(`无效的官方届数：${spec.value}`)
    }
    return String(spec.value)
  }
  if (spec.kind === 'season') {
    if (!Number.isSafeInteger(spec.year) || spec.year < 1900 || spec.year > 9999) {
      throw new Error(`无效的年份：${spec.year}`)
    }
    if (!['wi', 'sp', 'su', 'au'].includes(spec.season)) {
      throw new Error(`无效的季节码：${spec.season}`)
    }
    return `${spec.year}${spec.season}`
  }
  if (!Number.isSafeInteger(spec.year) || spec.year < 1900 || spec.year > 9999) {
    throw new Error(`无效的年份：${spec.year}`)
  }
  if (!Number.isSafeInteger(spec.month) || spec.month < 1 || spec.month > 12) {
    throw new Error(`无效的月份：${spec.month}`)
  }
  const mm = String(spec.month).padStart(2, '0')
  if (spec.day !== undefined) {
    if (!Number.isSafeInteger(spec.day) || spec.day < 1 || spec.day > 31) {
      throw new Error(`无效的日期：${spec.day}`)
    }
    return `${spec.year}${mm}${String(spec.day).padStart(2, '0')}`
  }
  return `${spec.year}${mm}`
}

export function isValidEditionCode(code: string): boolean {
  return code.length >= 1 && code.length <= 12
    && (EDITION_NUMBER_PATTERN.test(code) || EDITION_SEASON_PATTERN.test(code) || EDITION_DATE_PATTERN.test(code))
}

export function generateEventId({ seriesCode, branchCode, editionCode }: EventIdParts): string {
  const series = seriesCode.trim().toLowerCase()
  const branch = branchCode?.trim().toLowerCase() || null
  const edition = editionCode.trim().toLowerCase()

  if (!isValidEditionCode(edition)) {
    throw new Error(`无效的届次码 edition_code：${editionCode}`)
  }

  // Comic Market special case: c<edition> without hyphen (e.g. c109)
  if (series === 'c') {
    if (branch) throw new Error('Comic Market (series=c) 不允许设置 branch_code')
    if (!EDITION_NUMBER_PATTERN.test(edition)) {
      throw new Error(`Comic Market 届次码必须为正整数：${editionCode}`)
    }
    const id = `c${edition}`
    if (id.length < 2 || id.length > 32) throw new Error(`生成的 event_id 长度超出 2~32 范围：${id}`)
    return id
  }

  if (!SERIES_PATTERN.test(series)) {
    throw new Error(`无效的系列码 series_code：${seriesCode}`)
  }
  if (branch !== null && !BRANCH_PATTERN.test(branch)) {
    throw new Error(`无效的分支码 branch_code：${branchCode}`)
  }

  const id = branch ? `${series}-${branch}-${edition}` : `${series}-${edition}`
  if (id.length < 2 || id.length > 32) {
    throw new Error(`生成的 event_id 长度超出 2~32 范围：${id}`)
  }
  return id
}

export function buildEventRecord(draft: EventDraft) {
  const series_code = draft.seriesCode.trim().toLowerCase()
  const branch_code = draft.branchCode?.trim().toLowerCase() || null
  const edition_code = draft.editionCode.trim().toLowerCase()
  const id = generateEventId({ seriesCode: series_code, branchCode: branch_code, editionCode: edition_code })

  const name = draft.name.trim()
  const short_name = draft.shortName.trim()
  if (!name || name.length > 128) throw new Error(`无效的展会全称：${draft.name}`)
  if (!short_name || short_name.length > 32) throw new Error(`无效的界面短称：${draft.shortName}`)

  if (!ISO_DATE_PATTERN.test(draft.startDate) || !ISO_DATE_PATTERN.test(draft.endDate)) {
    throw new Error(`日期格式必须为 YYYY-MM-DD：${draft.startDate} ~ ${draft.endDate}`)
  }
  if (draft.endDate < draft.startDate) {
    throw new Error(`结束日期不能早于开始日期：${draft.startDate} ~ ${draft.endDate}`)
  }

  const venue_id = draft.venueId?.trim().toLowerCase() || null
  if (venue_id !== null && !VENUE_PATTERN.test(venue_id)) {
    throw new Error(`无效的场馆 ID：${draft.venueId}`)
  }
  const catalog_prefix = draft.catalogPrefix?.trim() || null
  if (catalog_prefix !== null && catalog_prefix.length > 8) {
    throw new Error(`catalog_prefix 超过 8 字符：${catalog_prefix}`)
  }

  return {
    id,
    series_code,
    branch_code,
    edition_code,
    name,
    short_name,
    start_date: draft.startDate,
    end_date: draft.endDate,
    venue_id,
    catalog_prefix,
    has_data: Boolean(draft.hasData),
  }
}
