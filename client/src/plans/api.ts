import type { BoothListItem } from '../booths/api'
import type { PlanSharePermission } from '../hub/api'

export interface PlanBoothItem extends BoothListItem {
  sort_order: number
  enabled: boolean
  purchased: boolean
  purchasedByUsername: string | null
  purchasedByMe: boolean
  budget: number | null
  buy_new: boolean
  buy_old: boolean
  buy_old_count: number
  buy_set: boolean
  buy_other: boolean
  buy_other_text: string
  stopKey: string
}

export interface PlanDayOption {
  weekday: string
  label: string
  order: number
}

export interface PlanData {
  id: string
  eventId: string
  shareToken: string
  sharePermission: PlanSharePermission | null
  shareName: string | null
  canEditProgress: boolean
  canEditItems: boolean
  ownerUsername: string
  isOwner: boolean
  updatedAt: string
  defaultWeekday: string
  startDate?: string | null
  days: PlanDayOption[]
  items: PlanBoothItem[]
}

export interface PlanItemPatch {
  enabled?: boolean
  purchased?: boolean
  budget?: number | null
  buy_new?: boolean
  buy_old?: boolean
  buy_old_count?: number
  buy_set?: boolean
  buy_other?: boolean
  buy_other_text?: string
}

async function readJson<T>(response: Response, fallbackMessage: string): Promise<T> {
  const body = await response.json().catch(() => null) as (T & { message?: string }) | null
  if (!response.ok) {
    throw new Error(body?.message ?? `${fallbackMessage}（HTTP ${response.status}）`)
  }
  if (!body) throw new Error(`${fallbackMessage}（响应为空）`)
  return body
}

export async function fetchCurrentPlan(eventId: string, signal?: AbortSignal): Promise<PlanData | null> {
  const query = eventId ? `?${new URLSearchParams({ eventId })}` : ''
  const response = await fetch(`/api/plans/current${query}`, { cache: 'no-store', signal })
  const body = await readJson<{ plan: PlanData | null }>(response, 'Plan 读取失败')
  return body.plan
}

export async function fetchSharedPlan(shareToken: string, signal?: AbortSignal): Promise<PlanData> {
  const response = await fetch(`/api/plans/share/${encodeURIComponent(shareToken)}`, { cache: 'no-store', signal })
  const body = await readJson<{ plan: PlanData }>(response, '分享 Plan 读取失败')
  return body.plan
}

export async function fetchUserPlan(username: string, eventId: string, signal?: AbortSignal): Promise<PlanData> {
  const query = eventId ? `?${new URLSearchParams({ eventId })}` : ''
  const response = await fetch(`/api/plans/users/${encodeURIComponent(username)}${query}`, { cache: 'no-store', signal })
  const body = await readJson<{ plan: PlanData }>(response, '用户 Plan 读取失败')
  return body.plan
}

export async function fetchHiddenStopKeys(eventId: string, weekday: string, signal?: AbortSignal): Promise<string[]> {
  const query = new URLSearchParams({ eventId, weekday })
  const response = await fetch(`/api/plans/hidden-stops?${query}`, { cache: 'no-store', signal })
  const body = await readJson<{ hiddenStopKeys: string[] }>(response, 'Plan 隐藏摊位读取失败')
  return body.hiddenStopKeys
}

export async function generatePlanFromRoute(eventId: string): Promise<PlanData> {
  const response = await fetch('/api/plans/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventId }),
    signal: AbortSignal.timeout(20_000),
  })
  const body = await readJson<{ plan: PlanData }>(response, '生成 Plan 失败')
  return body.plan
}

export async function updatePlanItem(planId: string, boothId: string, patch: PlanItemPatch): Promise<void> {
  const response = await fetch(`/api/plans/${encodeURIComponent(planId)}/items/${encodeURIComponent(boothId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null
    throw new Error(body?.message ?? `保存失败（HTTP ${response.status}）`)
  }
}

export async function reorderPlanItems(planId: string, boothIds: string[]): Promise<void> {
  const response = await fetch(`/api/plans/${encodeURIComponent(planId)}/order`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boothIds }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null
    throw new Error(body?.message ?? `排序保存失败（HTTP ${response.status}）`)
  }
}

export async function bulkUpdatePlanPurchased(planId: string, boothIds: string[], purchased: boolean): Promise<void> {
  const response = await fetch(`/api/plans/${encodeURIComponent(planId)}/progress`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boothIds, purchased }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null
    throw new Error(body?.message ?? `进度保存失败（HTTP ${response.status}）`)
  }
}

export async function updateSharedPlanItem(shareToken: string, boothId: string, patch: PlanItemPatch): Promise<void> {
  const response = await fetch(`/api/plans/share/${encodeURIComponent(shareToken)}/items/${encodeURIComponent(boothId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null
    throw new Error(body?.message ?? `保存失败（HTTP ${response.status}）`)
  }
}

export async function bulkUpdateSharedPlanPurchased(shareToken: string, boothIds: string[], purchased: boolean): Promise<void> {
  const response = await fetch(`/api/plans/share/${encodeURIComponent(shareToken)}/progress`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boothIds, purchased }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null
    throw new Error(body?.message ?? `进度保存失败（HTTP ${response.status}）`)
  }
}
