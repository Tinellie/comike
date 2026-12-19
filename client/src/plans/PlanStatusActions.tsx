import { Box, IconButton, Stack, SvgIcon, Tooltip, Typography } from '@mui/material'
import type { PlanBoothItem } from './api'

function SkipIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zM4 12c0-4.42 3.58-8 8-8 1.85 0 3.55.63 4.9 1.69L5.69 16.9A7.902 7.902 0 0 1 4 12zm8 8c-1.85 0-3.55-.63-4.9-1.69L18.31 7.1A7.902 7.902 0 0 1 20 12c0 4.42-3.58 8-8 8z" />
    </SvgIcon>
  )
}

function RestoreIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z" />
    </SvgIcon>
  )
}

function CheckIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
    </SvgIcon>
  )
}

function DoneAllIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="m18 7-1.41-1.41-6.34 6.34 1.41 1.41L18 7zm4.24-1.41L11.66 16.17 7.48 12l-1.41 1.41L11.66 19l12-12-1.42-1.41zM.41 13.41 6 19l1.41-1.41L1.83 12 .41 13.41z" />
    </SvgIcon>
  )
}

function ResetIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4z" />
    </SvgIcon>
  )
}

export interface PlanStatusActionsProps {
  item: PlanBoothItem
  canEdit: boolean
  spacing?: number
  onToggleSkip: () => void
  onTogglePurchased: () => void
  onMarkPurchasedUpTo: () => void
  onReset: () => void
}

export default function PlanStatusActions({
  item,
  canEdit,
  spacing = 0.125,
  onToggleSkip,
  onTogglePurchased,
  onMarkPurchasedUpTo,
  onReset,
}: PlanStatusActionsProps) {
  if (!canEdit) {
    if (!item.enabled) {
      return <Typography variant="caption" color="text.disabled">已跳过</Typography>
    }
    if (item.purchased) {
      const label = item.purchasedByUsername ? `已购（${item.purchasedByUsername}）` : '已购'
      return (
        <Box
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.375,
            color: item.purchasedByMe ? 'success.main' : 'info.main',
          }}
          title={label}
        >
          <CheckIcon />
          {!item.purchasedByMe && item.purchasedByUsername && (
            <Typography variant="caption" sx={{ color: 'inherit', fontWeight: 600 }} noWrap>
              {item.purchasedByUsername}
            </Typography>
          )}
        </Box>
      )
    }
    return <Typography variant="caption" color="text.disabled">—</Typography>
  }

  return (
    <Stack
      direction="row"
      spacing={spacing}
      sx={{ alignItems: 'center' }}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => event.stopPropagation()}
    >
      <Tooltip title={item.enabled ? '跳过' : '恢复'} disableInteractive>
        <IconButton
          size="small"
          color={!item.enabled ? 'warning' : 'default'}
          aria-label={item.enabled ? `跳过 ${item.circle_name}` : `恢复 ${item.circle_name}`}
          onClick={onToggleSkip}
          sx={{ p: 0.375 }}
        >
          {item.enabled ? <SkipIcon /> : <RestoreIcon />}
        </IconButton>
      </Tooltip>

      <Tooltip
        title={item.purchased
          ? (item.purchasedByUsername && !item.purchasedByMe
            ? `已购（${item.purchasedByUsername}），点击取消`
            : '取消已购')
          : '已购'}
        disableInteractive
      >
        <IconButton
          size="small"
          color={item.purchased ? (item.purchasedByMe ? 'success' : 'info') : 'default'}
          aria-label={item.purchased ? `取消已购 ${item.circle_name}` : `标记已购 ${item.circle_name}`}
          aria-pressed={item.purchased}
          onClick={onTogglePurchased}
          sx={{
            p: 0.375,
            bgcolor: item.purchased ? 'action.selected' : 'transparent',
          }}
        >
          <CheckIcon />
        </IconButton>
      </Tooltip>

      {item.purchased ? (
        <Tooltip title="重置" disableInteractive>
          <IconButton
            size="small"
            color="primary"
            aria-label={`重置 ${item.circle_name}`}
            onClick={onReset}
            sx={{ p: 0.375, bgcolor: 'action.selected' }}
          >
            <ResetIcon />
          </IconButton>
        </Tooltip>
      ) : (
        <Tooltip title="以上已购" disableInteractive>
          <IconButton
            size="small"
            aria-label={`标记 ${item.circle_name} 及以上已购`}
            onClick={onMarkPurchasedUpTo}
            sx={{ p: 0.375 }}
          >
            <DoneAllIcon />
          </IconButton>
        </Tooltip>
      )}
    </Stack>
  )
}
