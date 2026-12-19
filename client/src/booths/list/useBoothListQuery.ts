import { useCallback, useEffect, useRef, useState } from 'react'
import { readBoothApi } from '../api'
import type { BoothListItem, BoothPage } from '../api'
import { useTwitterCompletion } from '../useTwitterCompletion'
import type { BoothSortColumn, SortDirection } from './types'

export interface BoothListQueryParams {
  eventId: string
  userId: string | undefined
  isLoggedIn: boolean
  favoritesOnly: boolean
  search: string
  sort: BoothSortColumn
  direction: SortDirection
  days: string[] | null
  halls: string[] | null
  genres: (string | null)[] | null
  colours: (string | null)[] | null
  colourRevision: number
}

export function useBoothListQuery(params: BoothListQueryParams) {
  const {
    eventId, userId, isLoggedIn, favoritesOnly, search, sort, direction,
    days, halls, genres, colours, colourRevision,
  } = params

  const [items, setItems] = useState<BoothListItem[]>([])
  const [total, setTotal] = useState(0)
  const [nextOffset, setNextOffset] = useState<number | null>(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const requestRef = useRef<AbortController | null>(null)
  const inFlightRef = useRef(false)

  const query = new URLSearchParams({ eventId, sort, direction, limit: '20' })
  if (favoritesOnly) query.set('favoritesOnly', 'true')
  if (search.trim()) query.set('search', search.trim())
  if (days !== null) query.set('days', days.join(','))
  if (halls !== null) query.set('halls', halls.join(','))
  if (genres !== null) query.set('genres', JSON.stringify(genres))
  if (colours !== null) query.set('colours', JSON.stringify(colours))
  const queryString = query.toString()

  const completion = useTwitterCompletion(`${userId ?? ''}:${queryString}`, isLoggedIn, changes => {
    const updates = new Map(changes.map(change => [change.id, change]))
    setItems(previous => previous.map(item => {
      const update = updates.get(item.id)
      return update && item.pixiv_id?.trim() === update.pixivId && !item.twitter_id?.trim()
        ? { ...item, twitter_id: update.twitterId }
        : item
    }))
  })
  const completeTwitter = completion.complete

  const loadPage = useCallback((offset: number, signal: AbortSignal) => {
    inFlightRef.current = true
    return readBoothApi<BoothPage>(`?${queryString}&offset=${offset}`, signal).then(result => {
      if (signal.aborted) return
      setItems(previous => {
        if (offset === 0) return result.items
        const existingIds = new Set(previous.map(item => item.id))
        return [...previous, ...result.items.filter(item => !existingIds.has(item.id))]
      })
      setTotal(result.total)
      setNextOffset(result.nextOffset)
      completeTwitter(result.items)
    }).catch((reason: unknown) => {
      if (signal.aborted) return
      console.error('Booth list failed:', reason)
      setError(reason instanceof Error ? reason.message : '列表加载失败')
    }).finally(() => {
      if (!signal.aborted) {
        inFlightRef.current = false
        setLoading(false)
      }
    })
  }, [queryString, completeTwitter])

  useEffect(() => {
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    void loadPage(0, controller.signal)
    return () => {
      controller.abort()
      requestRef.current?.abort()
    }
  }, [loadPage, colourRevision])

  const loadMore = useCallback(() => {
    if (inFlightRef.current || nextOffset === null) return
    setLoading(true)
    setError(null)
    const controller = new AbortController()
    requestRef.current = controller
    void loadPage(nextOffset, controller.signal)
  }, [loadPage, nextOffset])

  useEffect(() => {
    if (!sentinelRef.current || loading || error || nextOffset === null || !items.length) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) loadMore()
    }, { rootMargin: '400px' })
    observer.observe(sentinelRef.current)
    return () => observer.disconnect()
  }, [items.length, loading, error, nextOffset, loadMore])

  const resetPage = useCallback(() => {
    requestRef.current?.abort()
    inFlightRef.current = false
    setItems([])
    setTotal(0)
    setNextOffset(0)
    setLoading(true)
    setError(null)
  }, [])

  return {
    items,
    setItems,
    total,
    nextOffset,
    loading,
    error,
    sentinelRef,
    loadMore,
    resetPage,
    completion,
  }
}
