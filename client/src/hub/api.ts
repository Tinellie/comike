export type PlanSharePermission = 'read' | 'progress' | 'edit'

export const SHARE_PERMISSION_OPTIONS: {
  value: PlanSharePermission
  label: string
  hint: string
}[] = [
  { value: 'read', label: '仅查看', hint: '只能浏览清单' },
  { value: 'progress', label: '协同勾选', hint: '可标记已购与跳过' },
  { value: 'edit', label: '完全协作', hint: '可修改金额与购买项' },
]

export function sharePermissionLabel(permission: PlanSharePermission): string {
  return SHARE_PERMISSION_OPTIONS.find(o => o.value === permission)?.label ?? '仅查看'
}

export interface SentShareSummary {
  id: string
  planId: string
  eventId: string
  eventLabel: string
  token: string
  name: string
  permission: PlanSharePermission
  active: boolean
  createdAt: string
  updatedAt: string
}

export interface ReceivedShareSummary {
  shareToken: string
  planId: string
  eventId: string
  eventLabel: string
  dayWeekday: string
  dayLabel: string
  ownerUsername: string
  shareName: string | null
  permission: PlanSharePermission
  active: boolean
  itemCount: number
  purchasedCount: number
  totalBudget: number
  lastOpenedAt: string
}

export interface HubData {
  received: ReceivedShareSummary[]
  sent: SentShareSummary[]
}

async function readJson<T>(response: Response, fallbackMessage: string): Promise<T> {
  const body = await response.json().catch(() => null) as (T & { message?: string }) | null
  if (!response.ok) {
    throw new Error(body?.message ?? `${fallbackMessage}（HTTP ${response.status}）`)
  }
  if (!body) throw new Error(`${fallbackMessage}（响应为空）`)
  return body
}

export async function fetchHubData(signal?: AbortSignal): Promise<HubData> {
  const response = await fetch('/api/plans/hub', { cache: 'no-store', signal })
  return readJson<HubData>(response, 'Hub 数据读取失败')
}

export async function createPlanShare(
  planId: string,
  name: string,
  permission: PlanSharePermission,
): Promise<SentShareSummary> {
  const response = await fetch(`/api/plans/${encodeURIComponent(planId)}/shares`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, permission }),
    signal: AbortSignal.timeout(20_000),
  })
  const body = await readJson<{ share: SentShareSummary }>(response, '创建分享失败')
  return body.share
}

export async function updatePlanShare(
  shareId: string,
  patch: { name?: string; permission?: PlanSharePermission; active?: boolean },
): Promise<SentShareSummary> {
  const response = await fetch(`/api/plans/shares/${encodeURIComponent(shareId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
    signal: AbortSignal.timeout(20_000),
  })
  const body = await readJson<{ share: SentShareSummary }>(response, '更新分享失败')
  return body.share
}

export async function deletePlanShare(shareId: string): Promise<void> {
  const response = await fetch(`/api/plans/shares/${encodeURIComponent(shareId)}`, {
    method: 'DELETE',
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null
    throw new Error(body?.message ?? `删除分享失败（HTTP ${response.status}）`)
  }
}

export async function removeReceivedShare(shareToken: string): Promise<void> {
  const response = await fetch(`/api/plans/hub/received/${encodeURIComponent(shareToken)}`, {
    method: 'DELETE',
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null
    throw new Error(body?.message ?? `移除记录失败（HTTP ${response.status}）`)
  }
}
