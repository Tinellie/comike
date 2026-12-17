import DaySlider from '../../locations/DaySlider'

interface Props {
  days: { weekday: string; label: string }[]
  weekday: string
  onDayChange: (weekday: string) => void
}

export default function DaySettings({ days, weekday, onDayChange }: Props) {
  return (
    <DaySlider
      days={days}
      value={weekday || null}
      onChange={next => {
        if (next) onDayChange(next)
      }}
    />
  )
}
