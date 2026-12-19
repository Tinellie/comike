import { Box, Slider, Typography } from '@mui/material'

export interface DayOption {
  weekday: string
  label: string
}

export interface DaySliderProps {
  days: readonly DayOption[]
  /** When `allowAll` is true, `null` means all days. */
  value: string | null
  allowAll?: boolean
  compact?: boolean
  onChange: (weekday: string | null) => void
  title?: string
}

export default function DaySlider({
  days,
  value,
  allowAll = false,
  compact = false,
  onChange,
  title = '日期',
}: DaySliderProps) {
  const options: { value: string | null; label: string; shortLabel: string }[] = [
    ...(allowAll ? [{ value: null, label: '全部日期', shortLabel: '全部' }] : []),
    ...days.map(day => ({
      value: day.weekday,
      label: `${day.label}（${day.weekday}）`,
      shortLabel: day.label,
    })),
  ]

  const currentIndex = options.findIndex(option => option.value === value)
  const resolvedIndex = currentIndex >= 0 ? currentIndex : 0
  const activeOption = options[resolvedIndex]
  const disabled = options.length <= 1 || (!allowAll && currentIndex < 0)

  const slider = (
    <Slider
      size="small"
      aria-label={title}
      value={resolvedIndex}
      min={0}
      max={Math.max(options.length - 1, 1)}
      step={null}
      marks={options.map((option, index) => ({
        value: index,
        label: !compact && allowAll ? option.shortLabel : undefined,
      }))}
      disabled={disabled}
      sx={{
        mb: !compact && allowAll ? 2.5 : compact ? 0 : 0.5,
        ...(compact && { py: 0.5, width: { xs: 68, sm: 88 } }),
        '& .MuiSlider-mark': {
          width: 6,
          height: 6,
          borderRadius: '50%',
          border: '1px solid',
          borderColor: 'primary.dark',
          bgcolor: 'background.paper',
          opacity: 1,
        },
        '& .MuiSlider-markLabel': {
          fontSize: '0.72rem',
          top: 24,
        },
      }}
      getAriaValueText={index => options[index]?.label ?? ''}
      onChange={(_, next) => {
        if (typeof next === 'number' && options[next] && next !== resolvedIndex) {
          onChange(options[next].value)
        }
      }}
    />
  )

  if (compact) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        {activeOption && (
          <Typography
            variant="body2"
            color={activeOption.value === null ? 'text.secondary' : 'primary.main'}
            sx={{ fontWeight: 600, fontSize: '0.8125rem', whiteSpace: 'nowrap' }}
          >
            {activeOption.shortLabel}
          </Typography>
        )}
        <Box sx={{ display: 'flex', alignItems: 'center', px: 0.5 }}>
          {slider}
        </Box>
      </Box>
    )
  }

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 0.5 }}>
        <Typography variant="body2" sx={{ fontWeight: 500 }}>{title}</Typography>
        {activeOption && (
          <Typography variant="body2" color={activeOption.value === null ? 'text.secondary' : 'primary.main'} sx={{ fontWeight: activeOption.value === null ? 400 : 600, textAlign: 'right' }}>
            {activeOption.label}
          </Typography>
        )}
      </Box>
      <Box sx={{ px: 1.5, pt: 0.25 }}>
        {slider}
      </Box>
    </Box>
  )
}
