import type { KeyboardEvent, MouseEvent } from 'react'
import { Box } from '@mui/material'
import type { PlanBoothItem } from './api'

export type PurchaseToggleField = 'buy_new' | 'buy_old' | 'buy_set' | 'buy_other'

export interface PurchaseMarkersProps {
  item: PlanBoothItem
  interactive?: boolean
  onToggle?: (field: PurchaseToggleField) => void
}

export default function PurchaseMarkers({ item, interactive = false, onToggle }: PurchaseMarkersProps) {
  const oldLabel = item.buy_old && item.buy_old_count > 1 ? `既×${item.buy_old_count}` : '既'
  const otherTitle = item.buy_other && item.buy_other_text.trim()
    ? `其他：${item.buy_other_text.trim()}`
    : '其他'

  const flags: { key: string; field: PurchaseToggleField; label: string; active: boolean; title: string }[] = [
    { key: 'new', field: 'buy_new', label: '新', active: item.buy_new, title: '新刊' },
    { key: 'old', field: 'buy_old', label: oldLabel, active: item.buy_old, title: item.buy_old ? `既刊 ${item.buy_old_count} 本` : '既刊' },
    { key: 'set', field: 'buy_set', label: 'Set', active: item.buy_set, title: 'Set' },
    { key: 'other', field: 'buy_other', label: '他', active: item.buy_other, title: otherTitle },
  ]

  return (
    <Box sx={{ display: 'flex', gap: 0.375, alignItems: 'center', flexWrap: 'wrap' }}>
      {flags.map(flag => (
        <Box
          key={flag.key}
          component={interactive ? 'button' : 'span'}
          type={interactive ? 'button' : undefined}
          title={flag.title}
          aria-label={`${flag.title}：${flag.active ? '已选' : '未选'}`}
          aria-pressed={interactive ? flag.active : undefined}
          onClick={interactive ? (event: MouseEvent<HTMLElement>) => {
            event.stopPropagation()
            onToggle?.(flag.field)
          } : undefined}
          onKeyDown={interactive ? (event: KeyboardEvent<HTMLElement>) => event.stopPropagation() : undefined}
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            minWidth: 22,
            height: 18,
            px: 0.375,
            border: 0,
            borderRadius: 0.75,
            fontFamily: 'inherit',
            fontSize: '0.6875rem',
            fontWeight: flag.active ? 700 : 500,
            lineHeight: 1,
            fontVariantNumeric: 'tabular-nums',
            bgcolor: flag.active ? 'primary.main' : 'action.hover',
            color: flag.active ? 'primary.contrastText' : 'text.disabled',
            cursor: interactive ? 'pointer' : 'inherit',
            transition: 'opacity 120ms ease, background-color 120ms ease',
            '&:hover': interactive ? { opacity: flag.active ? 0.88 : 1, bgcolor: flag.active ? 'primary.dark' : 'action.selected' } : undefined,
            '&:focus-visible': interactive ? { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 1 } : undefined,
          }}
        >
          {flag.label}
        </Box>
      ))}
    </Box>
  )
}
