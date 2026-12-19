import { Link } from 'react-router-dom'
import { Box, IconButton, Stack, SvgIcon, Tooltip, Typography } from '@mui/material'
import { budgetTierColor, formatYen } from '../plans/budget'
import { sharePermissionLabel } from './api'
import type { ReceivedShareSummary } from './api'

function CloseIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
    </SvgIcon>
  )
}

export interface ReceivedShareGridProps {
  items: ReceivedShareSummary[]
  onRemove: (shareToken: string) => void
}

export default function ReceivedShareGrid({ items, onRemove }: ReceivedShareGridProps) {
  if (!items.length) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 3 }}>
        暂无记录
      </Typography>
    )
  }

  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: {
          xs: '1fr',
          sm: 'repeat(2, 1fr)',
          md: 'repeat(3, 1fr)',
          lg: 'repeat(4, 1fr)',
        },
        gap: 1.5,
      }}
    >
      {items.map(item => {
        const done = item.itemCount > 0 && item.purchasedCount === item.itemCount
        return (
          <Box
            key={item.shareToken}
            component={item.active ? Link : 'div'}
            to={item.active
              ? `/plan/share/${item.shareToken}${item.dayWeekday ? `?weekday=${encodeURIComponent(item.dayWeekday)}` : ''}`
              : undefined}
            sx={{
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              gap: 0.75,
              p: 1.5,
              borderRadius: 2,
              border: '1px solid',
              borderColor: 'divider',
              bgcolor: 'background.paper',
              color: 'inherit',
              textDecoration: 'none',
              opacity: item.active ? 1 : 0.55,
              transition: 'border-color 120ms ease, background-color 120ms ease',
              ...(item.active && {
                '&:hover': {
                  borderColor: 'primary.main',
                  bgcolor: 'action.hover',
                },
              }),
            }}
          >
            <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between', gap: 0.5 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>
                  {item.ownerUsername} 的 Plan
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap>
                  {item.eventLabel}{item.dayLabel ? ` ${item.dayLabel}` : ''}{item.shareName ? ` · ${item.shareName}` : ''}
                </Typography>
              </Box>
              <Tooltip title="移除记录">
                <IconButton
                  size="small"
                  aria-label="移除记录"
                  onClick={event => {
                    event.preventDefault()
                    event.stopPropagation()
                    onRemove(item.shareToken)
                  }}
                  sx={{ p: 0.25, flexShrink: 0, color: 'text.secondary' }}
                >
                  <CloseIcon />
                </IconButton>
              </Tooltip>
            </Stack>

            <Stack
              direction="row"
              sx={{
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1,
                mt: 'auto',
                pt: 0.5,
                borderTop: '1px solid',
                borderColor: 'divider',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <Typography
                variant="caption"
                sx={{
                  fontWeight: 600,
                  color: !item.active ? 'text.disabled' : done ? 'success.main' : 'text.secondary',
                }}
              >
                {item.active ? `${item.purchasedCount} / ${item.itemCount}` : '已停用'}
              </Typography>

              <Typography
                variant="caption"
                sx={{
                  fontWeight: 600,
                  color: item.totalBudget > 0 ? budgetTierColor(item.totalBudget) : 'text.disabled',
                }}
              >
                {item.totalBudget > 0 ? formatYen(item.totalBudget) : '¥0'}
              </Typography>

              <Typography variant="caption" color="text.secondary">
                {sharePermissionLabel(item.permission)}
              </Typography>
            </Stack>
          </Box>
        )
      })}
    </Box>
  )
}
