import { useState } from 'react'
import { Alert, Box, Checkbox, FormControlLabel, IconButton, MenuItem, Popover, TextField, Typography } from '@mui/material'
import { useGenreSettings } from './context'
import type { Language } from './context'
import { useLocationSettings } from '../locations/context'
import { recordActivity } from '../activity'

export default function GenreMenu() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const { enabled, language, setLanguage, status } = useGenreSettings()
  const { annotateKana, setAnnotateKana, error } = useLocationSettings()
  return <>
    <IconButton color="inherit" aria-label="设置" aria-haspopup="dialog" aria-expanded={!!anchor}
      onClick={event => setAnchor(event.currentTarget)}>⋮</IconButton>
    <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{ paper: { role: 'dialog', 'aria-label': '设置', sx: { p: 2, minWidth: 200 } } }}>
      <Box sx={{ display: 'grid', gap: 1 }}>
        <TextField select size="small" label="语言" value={language}
          onChange={event => { setLanguage(event.target.value as Language); recordActivity('网站设置', `语言 ${event.target.value}`) }}>
          <MenuItem value="ja">日本語</MenuItem><MenuItem value="zh">中文</MenuItem><MenuItem value="en">English</MenuItem>
          <MenuItem value="mixed">混合语言</MenuItem>
        </TextField>
        <FormControlLabel label="Island Code 假名注音" control={<Checkbox checked={annotateKana}
          onChange={(_, checked) => { setAnnotateKana(checked); recordActivity('网站设置', `假名注音 ${checked ? '开启' : '关闭'}`) }} />} />
        {error && <Alert severity="error">{error}</Alert>}
        {enabled && status === 'running' && <Typography variant="caption">翻译中…</Typography>}
      </Box>
    </Popover>
  </>
}
