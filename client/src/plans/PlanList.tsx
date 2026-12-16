import { useState } from 'react'
import { Alert, Button, Stack, Typography } from '@mui/material'
import type { BoothSummary } from '../booths/api'
import BoothDetail from '../booths/BoothDetail'
import { reorderPlanItems, updatePlanItem } from './api'
import type { PlanBoothItem, PlanData } from './api'
import { formatYen } from './budget'
import PlanItemEditor from './PlanItemEditor'
import PlanTable from './PlanTable'

export interface PlanListProps {
  plan: PlanData
  onPlanChange: (updater: (previous: PlanData) => PlanData) => void
}

export default function PlanList({ plan, onPlanChange }: PlanListProps) {
  const [selected, setSelected] = useState<BoothSummary | null>(null)
  const [editor, setEditor] = useState<{ item: PlanBoothItem; anchor: HTMLElement } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const enabledItems = plan.items.filter(item => item.enabled)
  const totalBudget = enabledItems.reduce((sum, item) => sum + (item.budget ?? 0), 0)

  async function toggleEnabled(item: PlanBoothItem, enabled: boolean) {
    setActionError(null)
    onPlanChange(previous => ({
      ...previous,
      items: previous.items.map(entry => entry.id === item.id ? { ...entry, enabled } : entry),
    }))
    try {
      await updatePlanItem(plan.id, item.id, { enabled })
    } catch (reason) {
      onPlanChange(previous => ({
        ...previous,
        items: previous.items.map(entry => entry.id === item.id ? { ...entry, enabled: !enabled } : entry),
      }))
      setActionError(reason instanceof Error ? reason.message : '更新状态失败')
    }
  }

  async function reorder(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex) return
    setActionError(null)
    const previousItems = plan.items
    const nextItems = [...previousItems]
    const [moved] = nextItems.splice(fromIndex, 1)
    if (!moved) return
    nextItems.splice(toIndex, 0, moved)
    const reindexed = nextItems.map((entry, idx) => ({ ...entry, sort_order: idx }))
    onPlanChange(previous => ({ ...previous, items: reindexed }))
    try {
      await reorderPlanItems(plan.id, reindexed.map(entry => entry.id))
    } catch (reason) {
      onPlanChange(previous => ({ ...previous, items: previousItems }))
      setActionError(reason instanceof Error ? reason.message : '排序保存失败')
    }
  }

  async function copyShareLink() {
    const shareUrl = `${window.location.origin}/plan/share/${plan.shareToken}`
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setActionError(`请手动复制链接：${shareUrl}`)
    }
  }

  return <>
    <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', mb: 1.5 }}>
      <Typography variant="body2" color="text.secondary">
        {enabledItems.length} / {plan.items.length} 个摊位 · 预计总计 {totalBudget > 0 ? formatYen(totalBudget) : '¥0'}
        {!plan.isOwner ? ` · 来自 ${plan.ownerUsername}` : ''}
      </Typography>
      <Button size="small" onClick={() => { void copyShareLink() }}>
        {copied ? '已复制分享链接' : '分享链接'}
      </Button>
    </Stack>

    {actionError && <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setActionError(null)}>{actionError}</Alert>}

    <PlanTable
      items={plan.items}
      canEdit={plan.isOwner}
      onSelectBooth={setSelected}
      onToggleEnabled={(item, enabled) => { void toggleEnabled(item, enabled) }}
      onReorder={(from, to) => { void reorder(from, to) }}
      onOpenEditor={(item, anchor) => setEditor({ item, anchor })}
    />

    {editor && plan.isOwner && (
      <PlanItemEditor
        key={`${plan.id}:${editor.item.id}`}
        planId={plan.id}
        item={editor.item}
        anchor={editor.anchor}
        onChange={patch => {
          onPlanChange(previous => ({
            ...previous,
            items: previous.items.map(entry => entry.id === editor.item.id ? { ...entry, ...patch } : entry),
          }))
          setEditor(previous => previous ? { ...previous, item: { ...previous.item, ...patch } } : null)
        }}
        onClose={() => setEditor(null)}
      />
    )}

    <BoothDetail key={selected?.id ?? 'closed'} booth={selected} onClose={() => setSelected(null)} />
  </>
}
