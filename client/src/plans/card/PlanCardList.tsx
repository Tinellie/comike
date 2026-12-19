import { useRef, useState } from 'react'
import { Stack, Typography } from '@mui/material'
import type { PlanBoothItem, PlanItemPatch } from '../api'
import PlanCard from './PlanCard'

export interface PlanCardListProps {
  items: PlanBoothItem[]
  canEditProgress: boolean
  canEditItems: boolean
  canReorder?: boolean
  showDay?: boolean
  onSelectBooth: (item: PlanBoothItem) => void
  onUpdateItem: (item: PlanBoothItem, patch: PlanItemPatch) => void
  onToggleSkip: (item: PlanBoothItem) => void
  onTogglePurchased: (item: PlanBoothItem) => void
  onMarkPurchasedUpTo: (index: number) => void
  onResetItem: (item: PlanBoothItem) => void
  onReorder: (fromIndex: number, toIndex: number) => void
  onOpenEditor: (item: PlanBoothItem, anchor: HTMLElement) => void
}

export default function PlanCardList({
  items,
  canEditProgress,
  canEditItems,
  canReorder = canEditItems,
  showDay = false,
  onSelectBooth,
  onUpdateItem,
  onToggleSkip,
  onTogglePurchased,
  onMarkPurchasedUpTo,
  onResetItem,
  onReorder,
  onOpenEditor,
}: PlanCardListProps) {
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const cardRefs = useRef<(HTMLDivElement | null)[]>([])

  function handleDragStart(index: number) {
    setDragging(index)
    setOver(index)
  }

  function handleDragMove(clientY: number) {
    if (dragging === null) return
    let target = items.length - 1
    for (let i = 0; i < items.length; i += 1) {
      const el = cardRefs.current[i]
      if (!el) continue
      const rect = el.getBoundingClientRect()
      if (clientY < rect.top + rect.height / 2) {
        target = i
        break
      }
    }
    setOver(previous => previous === target ? previous : target)
  }

  function handleDragEnd(commit: boolean) {
    if (commit && dragging !== null && over !== null && dragging !== over) {
      onReorder(dragging, over)
    }
    setDragging(null)
    setOver(null)
  }

  if (!items.length) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 6, textAlign: 'center' }}>
        Plan 暂无摊位
      </Typography>
    )
  }

  return (
    <Stack spacing={0} sx={{ borderTop: '1px solid', borderColor: 'divider' }}>
      {items.map((item, index) => (
        <PlanCard
          key={item.id}
          cardRef={el => { cardRefs.current[index] = el }}
          item={item}
          index={index}
          canEditProgress={canEditProgress}
          canEditItems={canEditItems}
          canReorder={canReorder}
          showDay={showDay}
          isDragging={dragging === index}
          isDropTarget={over === index && dragging !== null && dragging !== index}
          dropBelow={dragging !== null && dragging < index}
          onHandleDragStart={() => handleDragStart(index)}
          onHandleDragMove={handleDragMove}
          onHandleDragEnd={handleDragEnd}
          onSelectBooth={onSelectBooth}
          onUpdateItem={onUpdateItem}
          onToggleSkip={onToggleSkip}
          onTogglePurchased={onTogglePurchased}
          onMarkPurchasedUpTo={onMarkPurchasedUpTo}
          onResetItem={onResetItem}
          onOpenEditor={onOpenEditor}
        />
      ))}
    </Stack>
  )
}
