import { alpha, Box, IconButton, Stack, SvgIcon, Typography } from '@mui/material'
import { BoothLinks } from '../../booths/BoothMedia'
import { hallColor } from '../../locations/hallColors'
import LocationText from '../../locations/LocationText'
import type { PlanBoothItem, PlanItemPatch } from '../api'
import InlineBudgetCell from '../InlineBudgetCell'
import PlanStatusActions from '../PlanStatusActions'
import PurchaseMarkers from '../PurchaseMarkers'

function ArrowUpIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="m7 14 5-5 5 5z" />
    </SvgIcon>
  )
}

function ArrowDownIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="m7 10 5 5 5-5z" />
    </SvgIcon>
  )
}

export interface PlanCardProps {
  item: PlanBoothItem
  index: number
  total: number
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

export default function PlanCard({
  item,
  index,
  total,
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
}: PlanCardProps) {
  const otherText = item.buy_other && item.buy_other_text.trim() ? item.buy_other_text.trim() : null
  const memoText = item.memo?.trim() ? item.memo : null
  const locationColor = hallColor(item.hall) ?? undefined

  return (
    <Box
      role="article"
      aria-label={`${item.circle_name}`}
      onClick={() => onSelectBooth(item)}
      sx={theme => ({
        display: 'flex',
        borderRadius: 2,
        border: '1px solid',
        borderColor: 'divider',
        overflow: 'hidden',
        bgcolor: item.enabled && item.purchased
          ? alpha(item.purchasedByMe ? theme.palette.success.main : theme.palette.info.main, 0.2)
          : 'background.paper',
        opacity: !item.enabled || item.purchased ? 0.48 : 1,
        cursor: 'pointer',
        transition: 'opacity 120ms ease, background-color 120ms ease',
        '&:active': { bgcolor: 'action.hover' },
      })}
    >
      {/* 左侧收藏色直边竖条（内嵌白色序号） */}
      <Box
        aria-hidden="true"
        sx={{
          width: 20,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: item.colour || 'divider',
          color: '#fff',
          fontSize: '0.72rem',
          fontWeight: 700,
          fontVariantNumeric: 'tabular-nums',
          textShadow: '0 1px 2px rgba(0, 0, 0, 0.35)',
        }}
      >
        {index + 1}
      </Box>

      <Box sx={{ flex: 1, minWidth: 0, p: 1, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        {/* 顶行：位置 | 金额 + 编辑 */}
        <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }} onClick={event => event.stopPropagation()}>
          {showDay && (
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 500, mr: 0.25 }}>
              {item.dayLabel}
            </Typography>
          )}
          <Typography variant="body2" sx={{ fontWeight: 600, fontSize: '0.8125rem', color: locationColor }}>
            <LocationText location={item} />
          </Typography>

          <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.5 }}>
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
                sx={{ p: 0.25 }}
              >
                ⋯
              </IconButton>
            )}
          </Box>
        </Stack>

        {/* 中行：竖向缩略图 + 社团信息 + 购买标记 + Twitter */}
        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
          <Box sx={{
            width: 48,
            height: 66,
            flexShrink: 0,
            borderRadius: 1,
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

          <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.375 }}>
            <Typography variant="body2" sx={{
              fontWeight: 700,
              fontSize: '0.875rem',
              lineHeight: 1.3,
              overflowWrap: 'anywhere',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}>
              {item.circle_name}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap>
              {item.author_name || '—'}
            </Typography>
            <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 0.75, mt: 0.25 }}>
              <PurchaseMarkers
                item={item}
                interactive={canEditItems}
                onToggle={field => onUpdateItem(item, { [field]: !item[field] })}
              />
              <BoothLinks booth={item} only={['twitter']} size={28} />
            </Stack>
          </Box>
        </Stack>

        {(otherText || memoText) && (
          <Box sx={{ minWidth: 0 }}>
            {otherText && (
              <Typography variant="caption" color="primary.main" sx={{ fontWeight: 600, display: 'block' }} noWrap>
                其他：{otherText}
              </Typography>
            )}
            {memoText && (
              <Typography variant="caption" color="text.secondary" sx={{
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                whiteSpace: 'pre-wrap',
              }}>
                {memoText}
              </Typography>
            )}
          </Box>
        )}

        {/* 底行：左侧上下调序按钮 | 右侧状态操作按钮 */}
        <Stack
          direction="row"
          spacing={1}
          sx={{
            alignItems: 'center',
            justifyContent: 'space-between',
            pt: 0.5,
            borderTop: '1px solid',
            borderColor: 'divider',
          }}
        >
          {canReorder ? (
            <Stack direction="row" spacing={0.75} sx={{ flexShrink: 0 }} onClick={event => event.stopPropagation()}>
              <IconButton
                size="small"
                aria-label={`上移 ${item.circle_name}`}
                disabled={index === 0}
                onClick={() => onReorder(index, index - 1)}
                sx={{ p: 0.5 }}
              >
                <ArrowUpIcon />
              </IconButton>
              <IconButton
                size="small"
                aria-label={`下移 ${item.circle_name}`}
                disabled={index === total - 1}
                onClick={() => onReorder(index, index + 1)}
                sx={{ p: 0.5 }}
              >
                <ArrowDownIcon />
              </IconButton>
            </Stack>
          ) : (
            <Box />
          )}

          <PlanStatusActions
            item={item}
            canEdit={canEditProgress}
            spacing={0.75}
            onToggleSkip={() => onToggleSkip(item)}
            onTogglePurchased={() => onTogglePurchased(item)}
            onMarkPurchasedUpTo={() => onMarkPurchasedUpTo(index)}
            onReset={() => onResetItem(item)}
          />
        </Stack>
      </Box>
    </Box>
  )
}
