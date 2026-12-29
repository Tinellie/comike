import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Alert, Box, Button, LinearProgress, Stack, Typography } from '@mui/material'
import {
  bulkUpdatePlanPurchased,
  fetchCurrentPlan,
  generatePlanFromRoute,
  reorderPlanItems,
  updatePlanItem,
} from '../../plans/api'
import type { PlanBoothItem, PlanData, PlanItemPatch } from '../../plans/api'
import PlanCardList from '../../plans/card/PlanCardList'
import PlanItemEditor from '../../plans/PlanItemEditor'
import type { MapBoothHit, RouteListBooth, RouteListStop } from '../ComiketMapLayer'
import { mapAlertSx } from '../ui/tokens'
import { savedStopKey } from './savedRoute'

export interface MobileMapPlanListProps {
  userId: string
  username?: string
  eventId: string
  weekday: string
  stops: readonly RouteListStop[]
  onSelectBooth: (hit: MapBoothHit, suffix?: RouteListBooth['suffix']) => void
  onFocusStop?: (stop: RouteListStop) => void
  onReorderRoute?: (from: number, to: number) => void
  onPlanChange?: (plan: PlanData) => void
  fallback?: ReactNode
}

function matchStopIndex(stops: readonly RouteListStop[], item: PlanBoothItem): number {
  const byKey = stops.findIndex(stop => stop.kind === 'booth'
    && savedStopKey({ ...stop.hit, suffix: stop.suffix }) === item.stopKey)
  if (byKey >= 0) return byKey
  const island = item.island_code.normalize('NFKC')
  const number = item.booth_number.padStart(2, '0')
  return stops.findIndex(stop => stop.kind === 'booth'
    && stop.hit.island.normalize('NFKC') === island
    && stop.hit.number.padStart(2, '0') === number
    && (stop.suffix === 'ab' || item.booth_suffix === 'ab' || stop.suffix === item.booth_suffix))
}

export default function MobileMapPlanList({
  userId,
  username,
  eventId,
  weekday,
  stops,
  onSelectBooth,
  onFocusStop,
  onReorderRoute,
  onPlanChange,
  fallback,
}: MobileMapPlanListProps) {
  const requestKey = `${userId}:${eventId}`
  const [loaded, setLoaded] = useState<{ key: string; plan: PlanData | null; error: string | null } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [editor, setEditor] = useState<{ item: PlanBoothItem; anchor: HTMLElement } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void fetchCurrentPlan(eventId, controller.signal)
      .then(plan => {
        if (!controller.signal.aborted) {
          setLoaded({ key: requestKey, plan, error: null })
          if (plan) onPlanChange?.(plan)
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setLoaded({
            key: requestKey,
            plan: null,
            error: reason instanceof Error ? reason.message : 'Plan 读取失败',
          })
        }
      })
    return () => controller.abort()
  }, [eventId, requestKey, attempt])

  const current = loaded?.key === requestKey ? loaded : null
  const plan = current?.plan ?? null
  const loading = !current
  const visibleItems = plan
    ? (weekday ? plan.items.filter(item => item.weekday === weekday) : plan.items)
    : []

  function patchLocalItem(boothId: string, patch: Partial<PlanBoothItem>) {
    setLoaded(previous => {
      if (!previous || previous.key !== requestKey || !previous.plan) return previous
      const nextPlan: PlanData = {
        ...previous.plan,
        items: previous.plan.items.map(entry => entry.id === boothId ? { ...entry, ...patch } : entry),
      }
      onPlanChange?.(nextPlan)
      return { ...previous, plan: nextPlan }
    })
  }

  async function handleUpdateItem(item: PlanBoothItem, patch: PlanItemPatch) {
    if (!plan) return
    const rollback: Partial<PlanBoothItem> = {}
    for (const key of Object.keys(patch) as (keyof PlanItemPatch)[]) {
      rollback[key] = item[key] as never
    }
    const optimistic: Partial<PlanBoothItem> = { ...patch }
    if ('purchased' in patch) {
      rollback.purchasedByMe = item.purchasedByMe
      rollback.purchasedByUsername = item.purchasedByUsername
      optimistic.purchasedByMe = Boolean(patch.purchased)
      optimistic.purchasedByUsername = patch.purchased ? (username ?? null) : null
    }
    setActionError(null)
    patchLocalItem(item.id, optimistic)
    try {
      await updatePlanItem(plan.id, item.id, patch)
    } catch (reason) {
      patchLocalItem(item.id, rollback)
      setActionError(reason instanceof Error ? reason.message : '更新失败')
    }
  }

  function handleToggleSkip(item: PlanBoothItem) {
    if (item.enabled) void handleUpdateItem(item, { enabled: false, purchased: false })
    else void handleUpdateItem(item, { enabled: true })
  }

  function handleTogglePurchased(item: PlanBoothItem) {
    if (!item.purchased) void handleUpdateItem(item, { enabled: true, purchased: true })
    else void handleUpdateItem(item, { purchased: false })
  }

  async function handleMarkPurchasedUpTo(visibleIndex: number) {
    if (!plan) return
    const targetIds = visibleItems
      .slice(0, visibleIndex + 1)
      .filter(entry => entry.enabled && !entry.purchased)
      .map(entry => entry.id)
    if (!targetIds.length) return
    const targetSet = new Set(targetIds)
    const previousItems = plan.items
    setActionError(null)
    setLoaded(previous => previous && previous.key === requestKey && previous.plan ? {
      ...previous,
      plan: {
        ...previous.plan,
        items: previous.plan.items.map(entry => targetSet.has(entry.id)
          ? { ...entry, purchased: true, purchasedByMe: true, purchasedByUsername: username ?? null }
          : entry),
      },
    } : previous)
    try {
      await bulkUpdatePlanPurchased(plan.id, targetIds, true)
    } catch (reason) {
      setLoaded(previous => previous && previous.key === requestKey && previous.plan
        ? { ...previous, plan: { ...previous.plan, items: previousItems } }
        : previous)
      setActionError(reason instanceof Error ? reason.message : '进度保存失败')
    }
  }

  function handleResetItem(item: PlanBoothItem) {
    void handleUpdateItem(item, { enabled: true, purchased: false })
  }

  async function handleReorder(fromVisibleIndex: number, toVisibleIndex: number) {
    if (!plan || !plan.isOwner || fromVisibleIndex === toVisibleIndex
      || toVisibleIndex < 0 || toVisibleIndex >= visibleItems.length) return
    const movedItem = visibleItems[fromVisibleIndex]
    const targetItem = visibleItems[toVisibleIndex]
    setActionError(null)
    const previousItems = plan.items
    const nextVisible = [...visibleItems]
    const [moved] = nextVisible.splice(fromVisibleIndex, 1)
    if (!moved) return
    nextVisible.splice(toVisibleIndex, 0, moved)

    let nextAll: PlanBoothItem[]
    if (weekday) {
      let cursor = 0
      nextAll = previousItems.map(entry => entry.weekday === weekday ? nextVisible[cursor++]! : entry)
    } else {
      nextAll = nextVisible
    }
    const reindexed = nextAll.map((entry, idx) => ({ ...entry, sort_order: idx }))
    setLoaded(previous => previous && previous.key === requestKey && previous.plan
      ? { ...previous, plan: { ...previous.plan, items: reindexed } }
      : previous)
    try {
      await reorderPlanItems(plan.id, reindexed.map(entry => entry.id))
      if (movedItem && targetItem && onReorderRoute) {
        const fromStopIdx = matchStopIndex(stops, movedItem)
        const toStopIdx = matchStopIndex(stops, targetItem)
        if (fromStopIdx >= 0 && toStopIdx >= 0 && fromStopIdx !== toStopIdx) {
          onReorderRoute(fromStopIdx, toStopIdx)
        }
      }
    } catch (reason) {
      setLoaded(previous => previous && previous.key === requestKey && previous.plan
        ? { ...previous, plan: { ...previous.plan, items: previousItems } }
        : previous)
      setActionError(reason instanceof Error ? reason.message : '排序保存失败')
    }
  }

  function handleSelectBooth(item: PlanBoothItem) {
    const idx = matchStopIndex(stops, item)
    const matched = idx >= 0 ? stops[idx] : null
    if (matched && matched.kind === 'booth') {
      onFocusStop?.(matched)
      onSelectBooth(matched.hit, matched.suffix)
      return
    }
    const hallGroup = item.hall.trim().split(/\s+/)[0] ?? item.hall.trim()
    const suffix: RouteListBooth['suffix'] = item.booth_suffix === 'a' || item.booth_suffix === 'b' ? item.booth_suffix : 'ab'
    onSelectBooth({
      hallGroup,
      island: item.island_code,
      number: item.booth_number,
      suffix: suffix === 'b' ? 'b' : 'a',
    }, suffix)
  }

  async function handleGeneratePlan() {
    setGenerating(true)
    setActionError(null)
    try {
      const created = await generatePlanFromRoute(eventId)
      setLoaded({ key: requestKey, plan: created, error: null })
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : '生成 Plan 失败')
    } finally {
      setGenerating(false)
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {loading && <LinearProgress aria-label="加载 Plan 列表" />}
      {current?.error && (
        <Alert severity="warning" sx={[mapAlertSx, { mx: 1.25, my: 0.5 }]} action={
          <Button size="small" onClick={() => { setLoaded(null); setAttempt(v => v + 1) }}>重试</Button>
        }>
          {current.error}
        </Alert>
      )}
      {actionError && (
        <Alert severity="error" sx={[mapAlertSx, { mx: 1.25, my: 0.5 }]} onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      )}

      {!loading && plan && visibleItems.length > 0 && (
        <PlanCardList
          items={visibleItems}
          canEditProgress={plan.canEditProgress}
          canEditItems={plan.canEditItems}
          canReorder={plan.isOwner}
          onSelectBooth={handleSelectBooth}
          onUpdateItem={(item, patch) => { void handleUpdateItem(item, patch) }}
          onToggleSkip={handleToggleSkip}
          onTogglePurchased={handleTogglePurchased}
          onMarkPurchasedUpTo={index => { void handleMarkPurchasedUpTo(index) }}
          onResetItem={handleResetItem}
          onReorder={(from, to) => { void handleReorder(from, to) }}
          onOpenEditor={(item, anchor) => setEditor({ item, anchor })}
        />
      )}

      {!loading && (!plan || visibleItems.length === 0) && (
        <Box sx={{ px: 1.25, py: 0.5 }}>
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: fallback ? 0.75 : 0 }}>
            <Typography variant="caption" color="text.secondary">
              {plan ? '当天暂无 Plan 摊位' : '尚未生成 Plan'}
            </Typography>
            {stops.length > 0 && (
              <Button size="small" variant="outlined" disabled={generating} onClick={() => { void handleGeneratePlan() }}
                sx={{ py: 0.125, fontSize: '0.75rem' }}>
                {generating ? '生成中…' : '从路线生成 Plan'}
              </Button>
            )}
          </Stack>
          {fallback}
        </Box>
      )}

      {editor && plan && plan.canEditItems && (
        <PlanItemEditor
          key={`${plan.id}:${editor.item.id}`}
          planId={plan.id}
          canEditMemo={plan.isOwner}
          item={editor.item}
          anchor={editor.anchor}
          onChange={patch => {
            patchLocalItem(editor.item.id, patch)
            setEditor(previous => previous ? { ...previous, item: { ...previous.item, ...patch } } : null)
          }}
          onClose={() => setEditor(null)}
        />
      )}
    </Box>
  )
}
