import { Alert, Button, Chip, MenuItem, Stack, TextField } from '@mui/material'

export interface ColourSelectorProps {
  colour: string | null
  colours: string[]
  loading: boolean
  error: string | null
  disabled: boolean
  onSelect: (colour: string) => void
  onClear: () => void
  onRetryPalette: () => void
}

export default function ColourSelector({
  colour, colours, loading, error, disabled, onSelect, onClear, onRetryPalette,
}: ColourSelectorProps) {
  const options = [...new Set([...(colour ? [colour] : []), ...colours])]
  return <>
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
      <TextField
        select
        label="收藏颜色"
        size="small"
        value={colour ?? ''}
        fullWidth
        disabled={loading || Boolean(error) || disabled}
        helperText={!loading && !error && !colours.length ? '暂无已有颜色，请先导入收藏' : undefined}
        onChange={event => onSelect(event.target.value)}
      >
        <MenuItem value="" disabled>未收藏</MenuItem>
        {options.map(value => <MenuItem key={value} value={value}>
          <Chip size="small" label={value} sx={theme => ({ bgcolor: value, color: theme.palette.getContrastText(value) })} />
        </MenuItem>)}
      </TextField>
      <Button size="small" disabled={!colour || disabled} sx={{ flexShrink: 0 }} onClick={onClear}>
        取消收藏
      </Button>
    </Stack>
    {error && <Alert severity="error" action={<Button onClick={onRetryPalette}>重试</Button>}>{error}</Alert>}
  </>
}
