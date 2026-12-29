import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { readBoothApi } from '../booths/api'
import type { BoothOptions } from '../booths/api'
import { pickDayByDate } from '../locations/eventDay'
import { useShinagaki } from '../social/shinagakiContext'
import {
  bulkUpdatePlanPurchased, bulkUpdateSharedPlanPurchased,
  fetchCurrentPlan, fetchSharedPlan, fetchUserPlan,
  generatePlanFromRoute, reorderPlanItems,
  updatePlanItem, updateSharedPlanItem,
} from './api'
import type { PlanBoothItem, PlanData, PlanItemPatch } from './api'

const planOptionsCache = new Map<string, BoothOptions>()
const planDataCache = new Map<string, PlanData | null>()

export function usePlanData() {
  const { user, loading: authLoading } = useAuth()
  const { setEventId: setShinagakiEventId } = useShinagaki()
  const { shareToken, username } = useParams<{ shareToken?: string; username?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()

  const [selectedEventId, setSelectedEventId] = useState(searchParams.get('eventId') ?? '')
  const [weekday, setWeekday] = useState(searchParams.get('weekday') ?? '')

  const [daysState, setDaysState] = useState<{ eventKey: string; options: BoothOptions | null; error: string | null }>(() => {
    const cached = planOptionsCache.get(selectedEventId)
    return { eventKey: selectedEventId, options: cached ?? null, error: null }
  })

  const [loaded, setLoaded] = useState<{ key: string; plan: PlanData | null; error: string | null } | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [copied, setCopied] = useState(false)

  const isShareMode = Boolean(shareToken)
  const isUserMode = Boolean(username)

  const requestKey = isShareMode
    ? `share:${shareToken}`
    : isUserMode
      ? `user:${username}:${selectedEventId}`
      : !authLoading && user
        ? `self:${user.id}:${selectedEventId}`
        : null

  // Fetch options once per selectedEventId (never re-fires when default eventId is resolved).
  useEffect(() => {
    if (isShareMode) return
    const controller = new AbortController()
    const query = selectedEventId ? `?${new URLSearchParams({ eventId: selectedEventId })}` : ''
    void readBoothApi<BoothOptions>(`/options${query}`, controller.signal).then(result => {
      if (controller.signal.aborted) return
      planOptionsCache.set(selectedEventId, result)
      if (result.event?.eventId) planOptionsCache.set(result.event.eventId, result)
      setDaysState({ eventKey: selectedEventId, options: result, error: null })
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      setDaysState(previous => ({
        eventKey: selectedEventId,
        options: previous.eventKey === selectedEventId ? previous.options : null,
        error: reason instanceof Error ? reason.message : '活动日期读取失败',
      }))
    })
    return () => controller.abort()
  }, [isShareMode, selectedEventId])

  // Fetch plan immediately in parallel with options (1 hop when eventId is omitted).
  useEffect(() => {
    if (!requestKey) return
    const controller = new AbortController()
    const request = isShareMode
      ? fetchSharedPlan(shareToken!, controller.signal)
      : isUserMode
        ? fetchUserPlan(username!, selectedEventId, controller.signal)
        : fetchCurrentPlan(selectedEventId, controller.signal)

    void request.then(data => {
      if (controller.signal.aborted) return
      planDataCache.set(requestKey, data)
      if (data && !isShareMode && !selectedEventId) {
        const baseKey = isUserMode ? `user:${username}:${data.eventId}` : `self:${user!.id}:${data.eventId}`
        planDataCache.set(baseKey, data)
      }
      setLoaded({ key: requestKey, plan: data, error: null })
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setLoaded({ key: requestKey, plan: null, error: reason instanceof Error ? reason.message : 'Plan 读取失败' })
      }
    })
    return () => controller.abort()
  }, [requestKey, isShareMode, shareToken, isUserMode, username, selectedEventId, user])

  const daysInfo = daysState.eventKey === selectedEventId
    ? daysState.options
    : (planOptionsCache.get(selectedEventId) ?? null)
  const daysError = daysState.eventKey === selectedEventId ? daysState.error : null

  const currentLoaded = requestKey && loaded?.key === requestKey ? loaded : null
  const cachedPlan = requestKey && planDataCache.has(requestKey) ? (planDataCache.get(requestKey) ?? null) : undefined
  const plan = currentLoaded ? currentLoaded.plan : (cachedPlan ?? null)
  const hasSettled = currentLoaded !== null || cachedPlan !== undefined
  const loading = (!isShareMode && !isUserMode && authLoading) || (Boolean(requestKey) && !hasSettled)
  const error = syncError ?? currentLoaded?.error ?? null

  const eventId = selectedEventId || plan?.eventId || daysInfo?.event?.eventId || ''
  const days = isShareMode ? (plan?.days ?? []) : (daysInfo?.days ?? plan?.days ?? [])
  const eventStartDate = daysInfo?.event?.startDate ?? plan?.startDate ?? null
  const dateDefaultWeekday = eventStartDate ? (pickDayByDate(days, eventStartDate)?.weekday ?? '') : ''
  const activeWeekday = weekday && days.some(d => d.weekday === weekday)
    ? weekday
    : (dateDefaultWeekday && days.some(d => d.weekday === dateDefaultWeekday)
      ? dateDefaultWeekday
      : (plan?.defaultWeekday && days.some(d => d.weekday === plan.defaultWeekday)
        ? plan.defaultWeekday
        : (days[0]?.weekday ?? '')))
  const visibleItems = plan
    ? (activeWeekday ? plan.items.filter(item => item.weekday === activeWeekday) : plan.items)
    : []
  const canEditProgress = Boolean(plan?.canEditProgress)
  const canEditItems = Boolean(plan?.canEditItems)
  const canReorder = Boolean(plan?.isOwner)
  const eventLabel = daysInfo?.event?.shortName ?? daysInfo?.event?.code ?? (eventId ? `活动 ${eventId}` : 'Plan')

  useEffect(() => {
    const activeEvent = daysInfo?.event?.code ?? plan?.eventId ?? eventId
    if (activeEvent) setShinagakiEventId(activeEvent)
  }, [daysInfo, plan?.eventId, eventId, setShinagakiEventId])

  function updateCachedPlan(updater: (previous: PlanData) => PlanData) {
    if (!requestKey) return
    setLoaded(previous => {
      const base = (previous?.key === requestKey ? previous.plan : null) ?? planDataCache.get(requestKey) ?? null
      if (!base) return previous
      const next = updater(base)
      planDataCache.set(requestKey, next)
      return { key: requestKey, plan: next, error: null }
    })
  }

  function changeEvent(nextEventId: string) {
    setSyncError(null)
    setActionError(null)
    setSelectedEventId(nextEventId)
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
      planDataCache.set(requestKey, generated)
      setLoaded({ key: requestKey, plan: generated, error: null })
    } catch (reason) {
      setSyncError(reason instanceof Error ? reason.message : '同步路线失败')
    } finally {
      setSyncing(false)
    }
  }

  function patchItem(boothId: string, patch: Partial<PlanBoothItem>) {
    updateCachedPlan(previous => ({
      ...previous,
      items: previous.items.map(entry => entry.id === boothId ? { ...entry, ...patch } : entry),
    }))
  }

  async function updateItem(item: PlanBoothItem, patch: PlanItemPatch) {
    if (!plan) return
    const rollback: Partial<PlanBoothItem> = {}
    for (const key of Object.keys(patch) as (keyof PlanItemPatch)[]) {
      rollback[key] = item[key] as never
    }
    const optimistic: Partial<PlanBoothItem> = { ...patch }
    if ('purchased' in patch) {
      rollback.purchasedByMe = item.purchasedByMe
      rollback.purchasedByUsername = item.purchasedByUsername
      optimistic.purchasedByMe = patch.purchased ? Boolean(user) : false
      optimistic.purchasedByUsername = patch.purchased ? (user?.username ?? null) : null
    }
    setActionError(null)
    patchItem(item.id, optimistic)
    try {
      if (isShareMode && !plan.isOwner && shareToken) {
        await updateSharedPlanItem(shareToken, item.id, patch)
      } else {
        await updatePlanItem(plan.id, item.id, patch)
      }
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
    updateCachedPlan(previous => ({
      ...previous,
      items: previous.items.map(entry => targetSet.has(entry.id)
        ? {
          ...entry,
          purchased: true,
          purchasedByMe: Boolean(user),
          purchasedByUsername: user?.username ?? null,
        }
        : entry),
    }))
    try {
      if (isShareMode && !plan.isOwner && shareToken) {
        await bulkUpdateSharedPlanPurchased(shareToken, targetIds, true)
      } else {
        await bulkUpdatePlanPurchased(plan.id, targetIds, true)
      }
    } catch (reason) {
      updateCachedPlan(previous => ({ ...previous, items: previousItems }))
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
    updateCachedPlan(previous => ({ ...previous, items: reindexed }))
    try {
      await reorderPlanItems(plan.id, reindexed.map(entry => entry.id))
    } catch (reason) {
      updateCachedPlan(previous => ({ ...previous, items: previousItems }))
      setActionError(reason instanceof Error ? reason.message : '排序保存失败')
    }
  }

  async function copyShareLink() {
    if (!plan) return
    const shareUrl = window.location.href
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
    shareToken,
    username,
    events: daysInfo?.events ?? [],
    days,
    eventId,
    eventLabel,
    weekday: activeWeekday,
    daysError,
    plan,
    visibleItems,
    canEditProgress,
    canEditItems,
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
