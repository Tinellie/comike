import { alpha, Box, IconButton, Stack, SvgIcon, Typography } from '@mui/material'
import { hallColor } from '../../locations/hallColors'
import LocationText from '../../locations/LocationText'
import type { PlanBoothItem, PlanItemPatch } from '../api'
import InlineBudgetCell from '../InlineBudgetCell'
import PlanStatusActions from '../PlanStatusActions'
import PurchaseMarkers from '../PurchaseMarkers'

function XIcon() {
  return (
    <SvgIcon sx={{ fontSize: 13 }} viewBox="0 0 24 24">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </SvgIcon>
  )
}

export interface PlanCardProps {
  cardRef?: (el: HTMLDivElement | null) => void
  item: PlanBoothItem
  index: number
  canEditProgress: boolean
  canEditItems: boolean
  canReorder?: boolean
  showDay?: boolean
  isDragging?: boolean
  isDropTarget?: boolean
  dropBelow?: boolean
  onHandleDragStart?: () => void
  onHandleDragMove?: (clientY: number) => void
  onHandleDragEnd?: (commit: boolean) => void
  onSelectBooth: (item: PlanBoothItem) => void
  onUpdateItem: (item: PlanBoothItem, patch: PlanItemPatch) => void
  onToggleSkip: (item: PlanBoothItem) => void
  onTogglePurchased: (item: PlanBoothItem) => void
  onMarkPurchasedUpTo: (index: number) => void
  onResetItem: (item: PlanBoothItem) => void
  onOpenEditor: (item: PlanBoothItem, anchor: HTMLElement) => void
}

export default function PlanCard({
  cardRef,
  item,
  index,
  canEditProgress,
  canEditItems,
  canReorder = canEditItems,
  showDay = false,
  isDragging = false,
  isDropTarget = false,
  dropBelow = false,
  onHandleDragStart,
  onHandleDragMove,
  onHandleDragEnd,
  onSelectBooth,
  onUpdateItem,
  onToggleSkip,
  onTogglePurchased,
  onMarkPurchasedUpTo,
  onResetItem,
  onOpenEditor,
}: PlanCardProps) {
  const locationColor = hallColor(item.hall) ?? undefined
  const twitterHref = item.twitter_id
    ? `https://x.com/${encodeURIComponent(item.twitter_id)}/media?filter=photo`
    : null

  return (
    <Box
      ref={cardRef}
      role="article"
      aria-label={`${item.circle_name}`}
      onClick={() => onSelectBooth(item)}
      sx={theme => ({
        position: 'relative',
        display: 'flex',
        borderBottom: '1px solid',
        borderColor: 'divider',
        overflow: 'hidden',
        bgcolor: item.enabled && item.purchased
          ? alpha(item.purchasedByMe ? theme.palette.success.main : theme.palette.info.main, 0.2)
          : 'background.paper',
        opacity: isDragging ? 0.35 : (!item.enabled || item.purchased ? 0.48 : 1),
        cursor: 'pointer',
        transition: 'opacity 120ms ease, background-color 120ms ease',
        '&:active': { bgcolor: 'action.hover' },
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
      {/* 左侧收藏色直边竖条（内嵌白色序号，按住拖动调整顺序） */}
      <Box
        aria-label={canReorder ? `按住拖动调整 ${item.circle_name} 顺序` : undefined}
        onClick={event => event.stopPropagation()}
        onPointerDown={event => {
          if (!canReorder) return
          event.stopPropagation()
          event.currentTarget.setPointerCapture(event.pointerId)
          onHandleDragStart?.()
        }}
        onPointerMove={event => {
          if (!canReorder || !event.currentTarget.hasPointerCapture(event.pointerId)) return
          onHandleDragMove?.(event.clientY)
        }}
        onPointerUp={event => {
          if (!canReorder || !event.currentTarget.hasPointerCapture(event.pointerId)) return
          event.currentTarget.releasePointerCapture(event.pointerId)
          onHandleDragEnd?.(true)
        }}
        onPointerCancel={event => {
          if (!canReorder || !event.currentTarget.hasPointerCapture(event.pointerId)) return
          event.currentTarget.releasePointerCapture(event.pointerId)
          onHandleDragEnd?.(false)
        }}
        sx={{
          width: 22,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: item.colour || 'divider',
          color: '#fff',
          fontSize: '0.68rem',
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

      <Stack
        direction="row"
        spacing={0.875}
        sx={{ flex: 1, minWidth: 0, px: 0.875, py: 0.625, alignItems: 'center' }}
      >
        {/* 竖向缩略图 */}
        <Box sx={{
          width: 42,
          height: 58,
          flexShrink: 0,
          borderRadius: 0.75,
          overflow: 'hidden',
          bgcolor: 'action.hover',
        }}>
          {item.imageUrls[0] && (
            <Box
              component="img"
              src={item.imageUrls[0]}
              alt=""
              loading="lazy"
              decoding="async"
              onError={event => { event.currentTarget.hidden = true }}
              sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          )}
        </Box>

        {/* 三行紧凑信息区 */}
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
          {/* 第 1 行：位置 | 金额 + 编辑 */}
          <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }} onClick={event => event.stopPropagation()}>
            {showDay && (
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 500, mr: 0.25 }}>
                {item.dayLabel}
              </Typography>
            )}
            <Typography variant="body2" sx={{ fontWeight: 600, fontSize: '0.75rem', lineHeight: 1.2, color: locationColor }} noWrap>
              <LocationText location={item} />
            </Typography>

            <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0 }}>
              <InlineBudgetCell
                budget={item.budget}
                canEdit={canEditItems}
                align="right"
                onSave={budget => onUpdateItem(item, { budget })}
              />
              {canEditItems && (
                <IconButton
                  size="small"
                  aria-label={`编辑 ${item.circle_name}`}
                  onClick={event => { event.stopPropagation(); onOpenEditor(item, event.currentTarget) }}
                  sx={{ p: 0.125, lineHeight: 1 }}
                >
                  ⋯
                </IconButton>
              )}
            </Box>
          </Stack>

          {/* 第 2 行：社团 + 作者 | X 图标 */}
          <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
            <Typography
              variant="body2"
              sx={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: '0.8125rem', lineHeight: 1.25 }}
              noWrap
            >
              {item.circle_name}
              {item.author_name && (
                <Typography
                  component="span"
                  variant="caption"
                  color="text.secondary"
                  sx={{ fontWeight: 400, ml: 0.5, fontSize: '0.72rem' }}
                >
                  {item.author_name}
                </Typography>
              )}
            </Typography>

            {twitterHref && (
              <IconButton
                component="a"
                href={twitterHref}
                target="_blank"
                rel="noopener noreferrer"
                size="small"
                aria-label={`${item.circle_name} X`}
                onClick={event => event.stopPropagation()}
                sx={{ p: 0.25, flexShrink: 0, color: 'text.secondary' }}
              >
                <XIcon />
              </IconButton>
            )}
          </Stack>

          {/* 第 3 行：购买项 | 状态操作按钮 */}
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 0.5 }}>
            <PurchaseMarkers
              item={item}
              interactive={canEditItems}
              onToggle={field => onUpdateItem(item, { [field]: !item[field] })}
            />
            <Box sx={{ flexShrink: 0 }}>
              <PlanStatusActions
                item={item}
                canEdit={canEditProgress}
                spacing={0.125}
                onToggleSkip={() => onToggleSkip(item)}
                onTogglePurchased={() => onTogglePurchased(item)}
                onMarkPurchasedUpTo={() => onMarkPurchasedUpTo(index)}
                onReset={() => onResetItem(item)}
              />
            </Box>
          </Stack>
        </Box>
      </Stack>
    </Box>
  )
}
