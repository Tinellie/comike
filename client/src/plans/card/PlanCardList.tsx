import { Stack, Typography } from '@mui/material'
import type { PlanBoothItem, PlanItemPatch } from '../api'
import PlanCard from './PlanCard'

export interface PlanCardListProps {
  items: PlanBoothItem[]
  canEdit: boolean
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
  canEdit,
  onSelectBooth,
  onUpdateItem,
  onToggleSkip,
  onTogglePurchased,
  onMarkPurchasedUpTo,
  onResetItem,
  onReorder,
  onOpenEditor,
}: PlanCardListProps) {
  if (!items.length) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 6, textAlign: 'center' }}>
        Plan 暂无摊位
      </Typography>
    )
  }

  return (
    <Stack spacing={1}>
      {items.map((item, index) => (
        <PlanCard
          key={item.id}
          item={item}
          index={index}
          total={items.length}
          canEdit={canEdit}
          onSelectBooth={onSelectBooth}
          onUpdateItem={onUpdateItem}
          onToggleSkip={onToggleSkip}
          onTogglePurchased={onTogglePurchased}
          onMarkPurchasedUpTo={onMarkPurchasedUpTo}
          onResetItem={onResetItem}
          onReorder={onReorder}
          onOpenEditor={onOpenEditor}
        />
      ))}
    </Stack>
  )
}
