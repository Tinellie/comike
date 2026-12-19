import { alpha, Box, ButtonBase } from '@mui/material'
import { hallColor } from '../../locations/hallColors'
import type { PlannerSide } from './navigation'

export interface PlannerSideToggleProps {
  side: PlannerSide
  onChange: (side: PlannerSide) => void
}

const OPTIONS: { value: PlannerSide; label: string; accent: string }[] = [
  { value: '東', label: '東', accent: hallColor('東') ?? '#b43a3a' },
  { value: '西南', label: '西南', accent: hallColor('西') ?? '#2a57ad' },
]

export default function PlannerSideToggle({ side, onChange }: PlannerSideToggleProps) {
  return (
    <Box
      role="group"
      aria-label="出发区域"
      sx={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: 0.375,
        p: 0.375,
        borderRadius: 2,
        bgcolor: 'action.hover',
      }}
    >
      {OPTIONS.map(option => {
        const active = side === option.value
        return (
          <ButtonBase
            key={option.value}
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            sx={{
              height: 28,
              borderRadius: 1.5,
              fontSize: '0.8125rem',
              fontWeight: active ? 700 : 500,
              color: active ? option.accent : 'text.secondary',
              bgcolor: active ? alpha(option.accent, 0.14) : 'transparent',
              border: '1px solid',
              borderColor: active ? alpha(option.accent, 0.35) : 'transparent',
              transition: 'background-color 140ms ease, color 140ms ease, border-color 140ms ease',
              '&:hover': {
                bgcolor: active ? alpha(option.accent, 0.2) : 'action.selected',
              },
            }}
          >
            {option.label}
          </ButtonBase>
        )
      })}
    </Box>
  )
}
