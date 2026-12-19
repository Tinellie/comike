import { alpha, Box, Button, Stack, Typography } from '@mui/material'
import DaySlider from '../../../locations/DaySlider'
import type { DayOption } from '../../../locations/DaySlider'
import { compareHallNames, hallColor } from '../../../locations/hallColors'

export interface LocationFilterPanelProps {
  daysOptions: readonly DayOption[]
  hallOptions: readonly string[]
  days: string[] | null
  halls: string[] | null
  onDaysChange: (values: string[] | null) => void
  onHallsChange: (values: string[] | null) => void
}

export default function LocationFilterPanel({
  daysOptions,
  hallOptions,
  days,
  halls,
  onDaysChange,
  onHallsChange,
}: LocationFilterPanelProps) {
  const selectedDay = days && days.length === 1 ? days[0] : null
  const allHallsSelected = halls === null

  function toggleHall(hall: string) {
    const current = halls ?? [...hallOptions]
    const next = current.includes(hall)
      ? current.filter(item => item !== hall)
      : [...current, hall]
    onHallsChange(next.length === hallOptions.length ? null : next)
  }

  return (
    <Stack spacing={2}>
      <DaySlider
        days={daysOptions}
        value={selectedDay}
        allowAll
        onChange={next => onDaysChange(next ? [next] : null)}
      />

      <Box>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>场馆</Typography>
          <Button
            size="small"
            onClick={() => onHallsChange(allHallsSelected ? [] : null)}
            sx={{ py: 0, minHeight: 24, fontSize: '0.75rem' }}
          >
            {allHallsSelected ? '清空' : '全选'}
          </Button>
        </Stack>

        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
          {[...hallOptions].sort(compareHallNames).map(hall => {
            const active = allHallsSelected || halls.includes(hall)
            const tint = hallColor(hall)
            return (
              <Button
                key={hall}
                size="small"
                aria-pressed={active}
                onClick={() => toggleHall(hall)}
                sx={theme => {
                  const accent = tint ?? theme.palette.primary.main
                  return {
                    minWidth: 56,
                    minHeight: 32,
                    px: 1.25,
                    borderRadius: 1.5,
                    textTransform: 'none',
                    border: '1px solid',
                    borderColor: active ? alpha(accent, 0.45) : 'transparent',
                    bgcolor: active ? alpha(accent, 0.14) : 'action.hover',
                    color: active ? accent : 'text.secondary',
                    fontWeight: active ? 700 : 400,
                    opacity: active ? 1 : 0.72,
                    '&:hover': {
                      bgcolor: active ? alpha(accent, 0.22) : alpha(accent, 0.08),
                      opacity: 1,
                    },
                  }
                }}
              >
                {hall}
              </Button>
            )
          })}
        </Box>
      </Box>
    </Stack>
  )
}
