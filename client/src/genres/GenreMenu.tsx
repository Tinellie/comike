import { useState } from 'react'
import { Alert, Box, Checkbox, FormControlLabel, IconButton, MenuItem, Popover, SvgIcon, TextField, Tooltip, Typography } from '@mui/material'
import { useGenreSettings } from './context'
import type { Language } from './context'
import { useLocationSettings } from '../locations/context'
import { recordActivity } from '../activity'

function SettingsIcon() {
  return (
    <SvgIcon fontSize="small" viewBox="0 0 24 24">
      <path d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96a7.03 7.03 0 0 0-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.48.41l-.36 2.54a7.03 7.03 0 0 0-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.74 8.87a.48.48 0 0 0 .12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.04.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.48-.41l.36-2.54c.58-.24 1.12-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.49.49 0 0 0-.12-.61zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2" />
    </SvgIcon>
  )
}

export default function GenreMenu() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const { enabled, language, setLanguage, status } = useGenreSettings()
  const { annotateKana, setAnnotateKana, error } = useLocationSettings()
  return <>
    <Tooltip title="偏好设置">
      <IconButton color="inherit" aria-label="偏好设置" aria-haspopup="dialog" aria-expanded={!!anchor}
        onClick={event => setAnchor(event.currentTarget)} sx={{ width: 40, height: 40 }}>
        <SettingsIcon />
      </IconButton>
    </Tooltip>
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
