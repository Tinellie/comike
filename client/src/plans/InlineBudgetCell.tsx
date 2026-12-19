import { useState } from 'react'
import type { KeyboardEvent, MouseEvent } from 'react'
import { Box, InputAdornment, TextField } from '@mui/material'
import { budgetTierColor, formatBudgetDigits, formatYen, parseBudgetDigits } from './budget'

export interface InlineBudgetCellProps {
  budget: number | null
  canEdit: boolean
  align?: 'left' | 'right'
  onSave: (budget: number | null) => void
}

export default function InlineBudgetCell({ budget, canEdit, align = 'right', onSave }: InlineBudgetCellProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  function startEdit() {
    if (!canEdit) return
    setDraft(budget ? budget.toLocaleString('en-US') : '')
    setEditing(true)
  }

  function commit() {
    setEditing(false)
    const parsed = parseBudgetDigits(draft)
    if (parsed !== budget) onSave(parsed)
  }

  if (editing) {
    return (
      <TextField
        size="small"
        autoFocus
        value={draft}
        placeholder="0"
        onClick={event => event.stopPropagation()}
        onKeyDown={event => {
          event.stopPropagation()
          if (event.key === 'Enter') {
            commit()
          } else if (event.key === 'Escape') {
            setEditing(false)
          }
        }}
        onChange={event => setDraft(formatBudgetDigits(event.target.value))}
        onBlur={commit}
        slotProps={{
          htmlInput: {
            inputMode: 'numeric',
            'aria-label': '预计消费',
            style: { padding: '2px 4px', fontSize: '0.8125rem', textAlign: align },
          },
          input: {
            startAdornment: <InputAdornment position="start" sx={{ mr: 0.25, '& .MuiTypography-root': { fontSize: '0.75rem' } }}>¥</InputAdornment>,
          },
        }}
        sx={{ width: 78 }}
      />
    )
  }

  return (
    <Box
      component={canEdit ? 'button' : 'span'}
      type={canEdit ? 'button' : undefined}
      onClick={(event: MouseEvent<HTMLElement>) => {
        if (!canEdit) return
        event.stopPropagation()
        startEdit()
      }}
      onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
        if (canEdit) event.stopPropagation()
      }}
      sx={{
        p: canEdit ? '1px 3px' : 0,
        m: 0,
        border: 0,
        borderRadius: 1,
        bgcolor: 'transparent',
        fontFamily: 'inherit',
        fontSize: '0.8125rem',
        fontWeight: budget ? 700 : 400,
        fontVariantNumeric: 'tabular-nums',
        color: budgetTierColor(budget),
        cursor: canEdit ? 'pointer' : 'inherit',
        textAlign: align,
        '&:hover': canEdit ? { bgcolor: 'action.hover' } : undefined,
        '&:focus-visible': canEdit ? { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 1 } : undefined,
      }}
    >
      {formatYen(budget)}
    </Box>
  )
}
