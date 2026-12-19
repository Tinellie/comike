import { useState } from 'react'
import { TableCell, TableHead, TableRow } from '@mui/material'
import BaseBoothTable from '../../booths/list/table/BaseBoothTable'
import type { PlanBoothItem, PlanItemPatch } from '../api'
import PlanTableRow from './PlanTableRow'

const PLAN_GRID_COLUMNS = '24px 132px minmax(160px, 1.1fr) 108px 96px 152px minmax(156px, 1.15fr) 48px 92px 36px'

export interface PlanTableProps {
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

export default function PlanTable({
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
}: PlanTableProps) {
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)

  function endDrag() {
    setDragging(null)
    setOver(null)
  }

  return (
    <BaseBoothTable
      ariaLabel="Plan 路线清单"
      gridColumns={PLAN_GRID_COLUMNS}
      minWidth={996}
      minRowHeight={72}
      compact
      stickyHeader
      empty={!items.length}
      emptyMessage="Plan 暂无摊位"
      tableSx={{
        '& td:nth-of-type(1)': { p: 0, flexDirection: 'row', alignItems: 'stretch', justifyContent: 'flex-start' },
        '& td:nth-of-type(2)': { py: 0, px: 0.5 },
      }}
      head={
        <TableHead>
          <TableRow>
            <TableCell aria-label="排序" />
            <TableCell align="center">图片</TableCell>
            <TableCell>社团</TableCell>
            <TableCell>位置</TableCell>
            <TableCell align="right">金额</TableCell>
            <TableCell>购买项</TableCell>
            <TableCell>Memo</TableCell>
            <TableCell align="center">X</TableCell>
            <TableCell align="center">进度</TableCell>
            <TableCell align="center" sx={{ px: 0.25 }}><span aria-label="操作">⋯</span></TableCell>
          </TableRow>
        </TableHead>
      }
    >
      {items.map((item, index) => (
        <PlanTableRow
          key={item.id}
          item={item}
          index={index}
          total={items.length}
          canEditProgress={canEditProgress}
          canEditItems={canEditItems}
          canReorder={canReorder}
          showDay={showDay}
          isDragging={dragging === index}
          isDropTarget={over === index && dragging !== null && dragging !== index}
          dropBelow={dragging !== null && dragging < index}
          onDragStart={() => setDragging(index)}
          onDragOver={() => { if (dragging !== null) setOver(index) }}
          onDrop={() => {
            if (dragging !== null && dragging !== index) onReorder(dragging, index)
            endDrag()
          }}
          onDragEnd={endDrag}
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
    </BaseBoothTable>
  )
}
