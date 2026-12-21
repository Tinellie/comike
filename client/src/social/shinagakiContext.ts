import { createContext, useContext } from 'react'

export type ShinagakiIndicatorStatus = 'history' | 'latest_release' | 'latest'
export interface ShinagakiIndicator {
  status: ShinagakiIndicatorStatus
  count: number
}
export interface ShinagakiJobStatus {
  status: 'idle' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  total: number
  completed: number
  skipped: number
  failed: number
  message: string | null
  busy: boolean
  cancelling: boolean
  items: {
    boothId: string
    name: string
    imageUrl: string | null
    username: string | null
    status: 'pending' | 'running' | 'succeeded' | 'skipped' | 'failed' | 'cancelled'
    message: string | null
  }[]
}
export interface ShinagakiState {
  indicators: Record<string, ShinagakiIndicator>
  error: string | null
  eventId: string | undefined
  setEventId: (eventId: string | undefined) => void
  refresh: () => Promise<void>
}
export const ShinagakiContext = createContext<ShinagakiState | null>(null)

export function useShinagaki() {
  const context = useContext(ShinagakiContext)
  if (!context) throw new Error('ShinagakiProvider is missing')
  return context
}

export async function requestShinagaki<T>(path: string, signal: AbortSignal, post = false): Promise<T> {
  const response = await fetch(`/api/social/twitter/shinagaki${path}`, {
    method: post ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
  })
  if (!response.ok) {
    const body: { message?: string } = await response.json()
    throw new Error(body.message ?? `品书请求失败（HTTP ${response.status}）`)
  }
  return response.json()
}
