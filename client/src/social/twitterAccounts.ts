export interface TwitterAccountStatus {
  id: number
  configured: boolean
  enabled: boolean
  usage: number
  locked: boolean
  nextRefill: string | null
  warningAt: string | null
}

export interface TwitterApiIoCreditStatus {
  provider?: 'tweetapi' | 'twitterapi-io'
  configured: boolean
  credits: number | null
  maxCredits: number | null
  updatedAt: string | null
  periodEnd?: string | null
  usedUnits?: number | null
}

export type TwitterApiIoMetricsRange = '24h' | '1h'

export interface TwitterApiIoMetrics {
  range: TwitterApiIoMetricsRange
  totalCalls: number
  totalCredits: number
  buckets: { label: string; startAt: string; calls: number; credits: number }[]
  recent: {
    id: number
    summary: string
    createdAt: string
    creditsUsed: number
    status: 'succeeded' | 'failed'
    resultCount: number
    errorMessage: string | null
  }[]
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`/api/admin${path}`, { ...init, cache: 'no-store' })
  if (!response.ok) {
    if (response.headers.get('content-type')?.includes('application/json')) {
      const body: { message?: string } = await response.json()
      throw new Error(body.message ?? `操作失败（HTTP ${response.status}）`)
    }
    throw new Error(`操作失败（HTTP ${response.status}）`)
  }
  return response
}

export async function adminRequest<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request(path, init)).json() as Promise<T>
}

export async function adminUpdate(path: string, init: RequestInit): Promise<void> {
  await request(path, init)
}
