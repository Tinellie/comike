import { Box, Slider, Typography } from '@mui/material'

interface Props {
  days: { weekday: string; label: string }[]
  weekday: string
  onDayChange: (weekday: string) => void
}

export default function DaySettings({ days, weekday, onDayChange }: Props) {
  const dayIndex = days.findIndex(day => day.weekday === weekday)
  return <>
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 0.5 }}>
      <Typography variant="body2">日期</Typography>
      {dayIndex >= 0 && <Typography variant="body2" sx={{ textAlign: 'right' }}>
        {days[dayIndex].label}（{days[dayIndex].weekday}）
      </Typography>}
    </Box>
    <Box sx={{ px: 1.5 }}>
      <Slider size="small" aria-label="日期" value={Math.max(dayIndex, 0)}
        min={0} max={Math.max(days.length - 1, 1)} step={null}
        marks={days.map((_, index) => ({ value: index }))}
        disabled={days.length <= 1 || dayIndex < 0}
        sx={{ '& .MuiSlider-mark': {
          width: 6, height: 6, borderRadius: '50%', border: '1px solid',
          borderColor: 'primary.dark', bgcolor: 'background.paper', opacity: 1,
        } }}
        getAriaValueText={value => {
          const day = days[value]
          return day ? `${day.label}（${day.weekday}）` : ''
        }}
        onChange={(_, value) => {
          if (typeof value === 'number' && days[value] && value !== dayIndex) onDayChange(days[value].weekday)
        }} />
    </Box>
  </>
}
