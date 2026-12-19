import { Box, Button, FormControlLabel, Stack, SvgIcon, Switch, Typography } from '@mui/material'

function CheckIcon() {
  return (
    <SvgIcon sx={{ fontSize: 15 }} viewBox="0 0 24 24">
      <path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
    </SvgIcon>
  )
}

export interface ColourFilterPanelProps {
  availableColours: readonly string[]
  colours: (string | null)[] | null
  onColoursChange: (values: (string | null)[] | null) => void
}

export default function ColourFilterPanel({
  availableColours,
  colours,
  onColoursChange,
}: ColourFilterPanelProps) {
  const allOptions: (string | null)[] = [...availableColours, null]
  const allSelected = colours === null
  const includeUnfavorited = allSelected || colours.includes(null)

  function toggleValue(value: string | null) {
    const current = colours ?? allOptions
    const next = current.includes(value)
      ? current.filter(item => item !== value)
      : [...current, value]
    onColoursChange(next.length === allOptions.length ? null : next)
  }

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography variant="body2" sx={{ fontWeight: 500 }}>收藏颜色</Typography>
        <Button
          size="small"
          onClick={() => onColoursChange(allSelected ? [] : null)}
          sx={{ py: 0, minHeight: 24, fontSize: '0.75rem' }}
        >
          {allSelected ? '清空' : '全选'}
        </Button>
      </Stack>

      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {availableColours.map(colour => {
          const active = allSelected || colours.includes(colour)
          return (
            <Box
              key={colour}
              component="button"
              type="button"
              aria-label={`颜色 ${colour}`}
              aria-pressed={active}
              onClick={() => toggleValue(colour)}
              sx={theme => ({
                width: 28,
                height: 28,
                p: 0,
                borderRadius: '50%',
                border: '1px solid rgba(0, 0, 0, 0.14)',
                bgcolor: colour,
                color: theme.palette.getContrastText(colour),
                opacity: active ? 1 : 0.28,
                transform: active ? 'scale(1)' : 'scale(0.88)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                transition: 'opacity 140ms ease, transform 120ms ease',
                '&:hover': { opacity: active ? 1 : 0.65, transform: 'scale(1.06)' },
                '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
              })}
            >
              {active && <CheckIcon />}
            </Box>
          )
        })}
      </Box>

      <FormControlLabel
        sx={{ m: 0 }}
        label={<Typography variant="body2">包含未收藏</Typography>}
        control={
          <Switch
            size="small"
            checked={includeUnfavorited}
            onChange={() => toggleValue(null)}
          />
        }
      />
    </Stack>
  )
}
