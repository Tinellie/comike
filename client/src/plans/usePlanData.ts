import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { readBoothApi } from '../booths/api'
import type { BoothOptions } from '../booths/api'
import { useShinagaki } from '../social/shinagakiContext'
import {
  bulkUpdatePlanPurchased, fetchCurrentPlan, fetchSharedPlan, fetchUserPlan,
  generatePlanFromRoute, reorderPlanItems, updatePlanItem,
} from './api'
import type { PlanBoothItem, PlanData, PlanItemPatch } from './api'

export function usePlanData() {
  const { user, loading: authLoading } = useAuth()
  const { setEventId: setShinagakiEventId } = useShinagaki()
  const { shareToken, username } = useParams<{ shareToken?: string; username?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()

  const [daysInfo, setDaysInfo] = useState<BoothOptions | null>(null)
  const [daysError, setDaysError] = useState<string | null>(null)
  const [eventId, setEventId] = useState(searchParams.get('eventId') ?? '')
  const [weekday, setWeekday] = useState(searchParams.get('weekday') ?? '')

  const [loaded, setLoaded] = useState<{ key: string; plan: PlanData | null; error: string | null } | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [copied, setCopied] = useState(false)

  const isShareMode = Boolean(shareToken)
  const isUserMode = Boolean(username)

  const requestKey = isShareMode
    ? `share:${shareToken}`
    : !authLoading && (isUserMode || Boolean(user)) && eventId
      ? (isUserMode ? `user:${username}:${eventId}` : `self:${user!.id}:${eventId}`)
      : null

  useEffect(() => {
    if (isShareMode) return
    const controller = new AbortController()
    const query = eventId ? `?${new URLSearchParams({ eventId })}` : ''
    void readBoothApi<BoothOptions>(`/options${query}`, controller.signal).then(result => {
      if (controller.signal.aborted) return
      setDaysInfo(result)
      setDaysError(null)
      const nextEventId = result.event?.eventId ?? ''
      if (nextEventId && nextEventId !== eventId) setEventId(nextEventId)
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      setDaysError(reason instanceof Error ? reason.message : '活动日期读取失败')
    })
    return () => controller.abort()
  }, [isShareMode, eventId])

  const currentLoaded = requestKey && loaded?.key === requestKey ? loaded : null
  const plan = currentLoaded?.plan ?? null
  const loading = Boolean(requestKey) && currentLoaded === null
  const error = syncError ?? currentLoaded?.error ?? null

  const days = isShareMode ? (plan?.days ?? []) : (daysInfo?.days ?? plan?.days ?? [])
  const activeWeekday = weekday && days.some(d => d.weekday === weekday) ? weekday : ''
  const visibleItems = plan
    ? (activeWeekday ? plan.items.filter(item => item.weekday === activeWeekday) : plan.items)
    : []
  const canReorder = Boolean(plan?.isOwner) && (Boolean(activeWeekday) || days.length <= 1)

  useEffect(() => {
    const activeEvent = daysInfo?.event?.code ?? plan?.eventId ?? eventId
    if (activeEvent) setShinagakiEventId(activeEvent)
  }, [daysInfo, plan?.eventId, eventId, setShinagakiEventId])

  useEffect(() => {
    if (!requestKey) return
    const controller = new AbortController()
    const request = isShareMode
      ? fetchSharedPlan(shareToken!, controller.signal)
      : isUserMode
        ? fetchUserPlan(username!, eventId, controller.signal)
        : fetchCurrentPlan(eventId, controller.signal)

    void request.then(data => {
      if (!controller.signal.aborted) setLoaded({ key: requestKey, plan: data, error: null })
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setLoaded({ key: requestKey, plan: null, error: reason instanceof Error ? reason.message : 'Plan 读取失败' })
      }
    })
    return () => controller.abort()
  }, [requestKey, isShareMode, shareToken, isUserMode, username, eventId])

  function changeEvent(nextEventId: string) {
    setSyncError(null)
    setActionError(null)
    setEventId(nextEventId)
    setWeekday('')
    setSearchParams({ eventId: nextEventId }, { replace: true })
  }

  function changeWeekday(nextWeekday: string) {
    setActionError(null)
    setWeekday(nextWeekday)
    if (isShareMode) {
      setSearchParams(nextWeekday ? { weekday: nextWeekday } : {}, { replace: true })
    } else if (eventId) {
      setSearchParams(nextWeekday ? { eventId, weekday: nextWeekday } : { eventId }, { replace: true })
    }
  }

  async function syncFromRoute() {
    if (!eventId || !requestKey) return
    setSyncing(true)
    setSyncError(null)
    try {
      const generated = await generatePlanFromRoute(eventId)
      setLoaded({ key: requestKey, plan: generated, error: null })
    } catch (reason) {
      setSyncError(reason instanceof Error ? reason.message : '同步路线失败')
    } finally {
      setSyncing(false)
    }
  }

  function patchItem(boothId: string, patch: Partial<PlanBoothItem>) {
    setLoaded(previous => {
      if (!previous?.plan) return previous
      return {
        ...previous,
        plan: {
          ...previous.plan,
          items: previous.plan.items.map(entry => entry.id === boothId ? { ...entry, ...patch } : entry),
        },
      }
    })
  }

  async function updateItem(item: PlanBoothItem, patch: PlanItemPatch) {
    if (!plan) return
    const rollback: PlanItemPatch = {}
    for (const key of Object.keys(patch) as (keyof PlanItemPatch)[]) {
      rollback[key] = item[key] as never
    }
    setActionError(null)
    patchItem(item.id, patch)
    try {
      await updatePlanItem(plan.id, item.id, patch)
    } catch (reason) {
      patchItem(item.id, rollback)
      setActionError(reason instanceof Error ? reason.message : '更新失败')
    }
  }

  function toggleSkip(item: PlanBoothItem) {
    if (item.enabled) {
      void updateItem(item, { enabled: false, purchased: false })
    } else {
      void updateItem(item, { enabled: true })
    }
  }

  function togglePurchased(item: PlanBoothItem) {
    if (!item.purchased) {
      void updateItem(item, { enabled: true, purchased: true })
    } else {
      void updateItem(item, { purchased: false })
    }
  }

  async function markPurchasedUpTo(visibleIndex: number) {
    if (!plan) return
    const targetIds = visibleItems
      .slice(0, visibleIndex + 1)
      .filter(entry => entry.enabled && !entry.purchased)
      .map(entry => entry.id)
    if (!targetIds.length) return
    const targetSet = new Set(targetIds)
    const previousItems = plan.items
    setActionError(null)
    setLoaded(previous => previous?.plan ? {
      ...previous,
      plan: {
        ...previous.plan,
        items: previous.plan.items.map(entry => targetSet.has(entry.id) ? { ...entry, purchased: true } : entry),
      },
    } : previous)
    try {
      await bulkUpdatePlanPurchased(plan.id, targetIds, true)
    } catch (reason) {
      setLoaded(previous => previous?.plan ? { ...previous, plan: { ...previous.plan, items: previousItems } } : previous)
      setActionError(reason instanceof Error ? reason.message : '进度保存失败')
    }
  }

  function resetItem(item: PlanBoothItem) {
    void updateItem(item, { enabled: true, purchased: false })
  }

  async function reorder(fromVisibleIndex: number, toVisibleIndex: number) {
    if (!plan || !canReorder || fromVisibleIndex === toVisibleIndex
      || toVisibleIndex < 0 || toVisibleIndex >= visibleItems.length) return
    setActionError(null)
    const previousItems = plan.items
    const nextVisible = [...visibleItems]
    const [moved] = nextVisible.splice(fromVisibleIndex, 1)
    if (!moved) return
    nextVisible.splice(toVisibleIndex, 0, moved)

    let nextAll: PlanBoothItem[]
    if (activeWeekday) {
      let cursor = 0
      nextAll = previousItems.map(entry => entry.weekday === activeWeekday ? nextVisible[cursor++]! : entry)
    } else {
      nextAll = nextVisible
    }

    const reindexed = nextAll.map((entry, idx) => ({ ...entry, sort_order: idx }))
    setLoaded(previous => previous?.plan ? { ...previous, plan: { ...previous.plan, items: reindexed } } : previous)
    try {
      await reorderPlanItems(plan.id, reindexed.map(entry => entry.id))
    } catch (reason) {
      setLoaded(previous => previous?.plan ? { ...previous, plan: { ...previous.plan, items: previousItems } } : previous)
      setActionError(reason instanceof Error ? reason.message : '排序保存失败')
    }
  }

  async function copyShareLink() {
    if (!plan) return
    const shareUrl = `${window.location.origin}/plan/share/${plan.shareToken}`
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setActionError(`请手动复制链接：${shareUrl}`)
    }
  }

  return {
    user,
    authLoading,
    isShareMode,
    isUserMode,
    username,
    events: daysInfo?.events ?? [],
    days,
    eventId,
    weekday: activeWeekday,
    daysError,
    plan,
    visibleItems,
    canReorder,
    loading,
    error,
    syncing,
    actionError,
    clearActionError: () => setActionError(null),
    copied,
    changeEvent,
    changeWeekday,
    syncFromRoute,
    updateItem,
    toggleSkip,
    togglePurchased,
    markPurchasedUpTo,
    resetItem,
    reorder,
    patchItem,
    copyShareLink,
  }
}
