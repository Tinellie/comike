import { useState } from 'react'
import { Box, Checkbox, FormControlLabel, IconButton, MenuItem, Popover, TextField, Typography } from '@mui/material'
import { useGenreSettings } from './context'
import type { Language } from './context'

export default function GenreMenu() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const { enabled, language, setEnabled, setLanguage, status } = useGenreSettings()
  return <>
    <IconButton color="inherit" aria-label="设置" aria-haspopup="dialog" aria-expanded={!!anchor}
      onClick={event => setAnchor(event.currentTarget)}>⋮</IconButton>
    <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ paper: { role: 'dialog', 'aria-label': '设置', sx: { p: 2, minWidth: 200 } } }}>
      <Box sx={{ display: 'grid', gap: 1 }}>
        <FormControlLabel label="Genre 语言" control={<Checkbox checked={enabled}
          onChange={(_, checked) => setEnabled(checked)} />} />
        {enabled && <TextField select size="small" label="语言" value={language}
          onChange={event => setLanguage(event.target.value as Language)}>
          <MenuItem value="ja">日本語</MenuItem><MenuItem value="zh">中文</MenuItem><MenuItem value="en">English</MenuItem>
        </TextField>}
        {enabled && status === 'running' && <Typography variant="caption">翻译中…</Typography>}
      </Box>
    </Popover>
  </>
}
