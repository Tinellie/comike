import { alpha, Box, IconButton, TableCell, TableRow, Tooltip, Typography } from '@mui/material'
import { BoothImages, BoothLinks } from '../../booths/BoothMedia'
import { hallColor } from '../../locations/hallColors'
import LocationText from '../../locations/LocationText'
import type { PlanBoothItem, PlanItemPatch } from '../api'
import InlineBudgetCell from '../InlineBudgetCell'
import PlanStatusActions from '../PlanStatusActions'
import PurchaseMarkers from '../PurchaseMarkers'

export interface PlanTableRowProps {
  item: PlanBoothItem
  index: number
  total: number
  canEditProgress: boolean
  canEditItems: boolean
  canReorder?: boolean
  showDay?: boolean
  isDragging: boolean
  isDropTarget: boolean
  dropBelow: boolean
  onDragStart: () => void
  onDragOver: () => void
  onDrop: () => void
  onDragEnd: () => void
  onSelectBooth: (item: PlanBoothItem) => void
  onUpdateItem: (item: PlanBoothItem, patch: PlanItemPatch) => void
  onToggleSkip: (item: PlanBoothItem) => void
  onTogglePurchased: (item: PlanBoothItem) => void
  onMarkPurchasedUpTo: (index: number) => void
  onResetItem: (item: PlanBoothItem) => void
  onReorder: (fromIndex: number, toIndex: number) => void
  onOpenEditor: (item: PlanBoothItem, anchor: HTMLElement) => void
}

export default function PlanTableRow({
  item,
  index,
  total,
  canEditProgress,
  canEditItems,
  canReorder = canEditItems,
  showDay = false,
  isDragging,
  isDropTarget,
  dropBelow,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onSelectBooth,
  onUpdateItem,
  onToggleSkip,
  onTogglePurchased,
  onMarkPurchasedUpTo,
  onResetItem,
  onReorder,
  onOpenEditor,
}: PlanTableRowProps) {
  const otherText = item.buy_other && item.buy_other_text.trim() ? item.buy_other_text.trim() : null
  const memoText = item.memo?.trim() ? item.memo : null
  const locationColor = hallColor(item.hall) ?? undefined

  return (
    <TableRow
      hover
      tabIndex={0}
      aria-label={`查看 ${item.circle_name} 详情`}
      onClick={() => onSelectBooth(item)}
      onKeyDown={event => {
        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          onSelectBooth(item)
        }
      }}
      onDragOver={event => {
        if (!canReorder) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        onDragOver()
      }}
      onDrop={event => {
        if (!canReorder) return
        event.preventDefault()
        onDrop()
      }}
      sx={theme => ({
        position: 'relative',
        cursor: 'pointer',
        opacity: isDragging ? 0.35 : (!item.enabled || item.purchased) ? 0.48 : 1,
        bgcolor: item.enabled && item.purchased
          ? alpha(item.purchasedByMe ? theme.palette.success.main : theme.palette.info.main, 0.2)
          : undefined,
        transition: 'opacity 120ms ease, background-color 120ms ease',
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
        ...(isDropTarget && {
          '&::after': {
            content: '""',
            position: 'absolute',
            insetInline: 0,
            height: 2,
            bgcolor: 'primary.main',
            pointerEvents: 'none',
            ...(dropBelow ? { bottom: 0 } : { top: 0 }),
          },
        }),
      })}
    >
      {/* 列 1：直边颜色拖动手柄 + 状态操作图标组 */}
      <TableCell onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
        <Tooltip title={canReorder ? '拖动调整顺序' : ''}>
          <Box
            component="div"
            role={canReorder ? 'button' : undefined}
            tabIndex={canReorder ? 0 : -1}
            aria-label={canReorder ? `拖动调整 ${item.circle_name} 顺序` : undefined}
            draggable={canReorder}
            onDragStart={event => {
              if (!canReorder) return
              event.dataTransfer.setData('text/plain', item.id)
              event.dataTransfer.effectAllowed = 'move'
              onDragStart()
            }}
            onDragEnd={onDragEnd}
            onKeyDown={event => {
              if (!canReorder || !event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
              const target = index + (event.key === 'ArrowUp' ? -1 : 1)
              event.preventDefault()
              if (target >= 0 && target < total) onReorder(index, target)
            }}
            sx={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: item.colour || 'divider',
              color: '#fff',
              fontSize: '0.72rem',
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
              textShadow: '0 1px 2px rgba(0, 0, 0, 0.35)',
              cursor: canReorder ? 'grab' : 'default',
              touchAction: canReorder ? 'none' : 'auto',
              userSelect: 'none',
              '&:active': { cursor: canReorder ? 'grabbing' : 'default' },
            }}
          >
            {index + 1}
          </Box>
        </Tooltip>
      </TableCell>

      {/* 列 2：紧凑社团图 */}
      <TableCell>
        <BoothImages booth={item} compact />
      </TableCell>

      {/* 列 4：社团 / 作者 */}
      <TableCell>
        <Typography variant="body2" sx={{
          fontSize: '0.8125rem',
          lineHeight: 1.25,
          fontWeight: 700,
          overflowWrap: 'anywhere',
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}>
          {item.circle_name}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.2 }} noWrap>
          {item.author_name || '—'}
        </Typography>
      </TableCell>

      {/* 列 5：位置（按馆色着色） */}
      <TableCell>
        {showDay && (
          <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.2 }}>
            {item.dayLabel}
          </Typography>
        )}
        <Typography variant="body2" sx={{ fontSize: '0.8125rem', lineHeight: 1.25, fontWeight: 600, color: locationColor }}>
          <LocationText location={item} />
        </Typography>
      </TableCell>

      {/* 列 6：点击即编辑预计金额 */}
      <TableCell sx={{ alignItems: 'flex-end' }}>
        <InlineBudgetCell
          budget={item.budget}
          canEdit={canEditItems}
          align="right"
          onSave={budget => onUpdateItem(item, { budget })}
        />
      </TableCell>

      {/* 列 7：点击即切换购买项 */}
      <TableCell>
        <PurchaseMarkers
          item={item}
          interactive={canEditItems}
          onToggle={field => onUpdateItem(item, { [field]: !item[field] })}
        />
      </TableCell>

      {/* 列 8：其他物品说明 + Memo */}
      <TableCell>
        {otherText && (
          <Typography variant="caption" color="primary.main" sx={{ fontWeight: 600, display: 'block', mb: memoText ? 0.25 : 0 }}>
            其他：{otherText}
          </Typography>
        )}
        <Typography variant="body2" sx={{
          fontSize: '0.8125rem',
          lineHeight: 1.25,
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          color: memoText ? 'text.primary' : 'text.disabled',
        }}>
          {memoText ?? (otherText ? '' : '—')}
        </Typography>
      </TableCell>

      {/* 列 8：Twitter 链接 */}
      <TableCell sx={{ alignItems: 'center' }}>
        <BoothLinks booth={item} only={['twitter']} size={26} />
      </TableCell>

      {/* 列 9：状态操作图标组 */}
      <TableCell sx={{ alignItems: 'center', px: 0.25 }}>
        <PlanStatusActions
          item={item}
          canEdit={canEditProgress}
          onToggleSkip={() => onToggleSkip(item)}
          onTogglePurchased={() => onTogglePurchased(item)}
          onMarkPurchasedUpTo={() => onMarkPurchasedUpTo(index)}
          onReset={() => onResetItem(item)}
        />
      </TableCell>

      {/* 列 10：编辑按钮 */}
      <TableCell sx={{ alignItems: 'center', px: 0.25 }}>
        {canEditItems && (
          <IconButton
            size="small"
            aria-label={`编辑 ${item.circle_name}`}
            onClick={event => { event.stopPropagation(); onOpenEditor(item, event.currentTarget) }}
            onKeyDown={event => event.stopPropagation()}
            sx={{ p: 0.25 }}
          >
            ⋯
          </IconButton>
        )}
      </TableCell>
    </TableRow>
  )
}
