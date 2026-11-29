import { useState } from 'react'
import type { Dispatch, MouseEvent, SetStateAction } from 'react'
import { Box, Button, Checkbox, Chip, Popover, Typography } from '@mui/material'
import type { MapBoothData } from '../../booths/api'
import { useGenreText } from '../../genres/context'

interface Props {
  boothData: MapBoothData | null
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
  selected: string[] | null
  setSelected: Dispatch<SetStateAction<string[] | null>>
}

export default function GenreSettings({ boothData, enabled, onEnabledChange, selected, setSelected }: Props) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const genreText = useGenreText(!!boothData, boothData)
  return <>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <Typography component={enabled ? 'button' : 'span'} variant="body2"
        type={enabled ? 'button' : undefined}
        aria-haspopup={enabled ? 'dialog' : undefined}
        aria-expanded={enabled ? anchor !== null : undefined}
        aria-controls={anchor ? 'map-genre-options' : undefined}
        onClick={enabled ? (event: MouseEvent<HTMLElement>) => setAnchor(event.currentTarget) : undefined}
        sx={{
          display: 'flex', alignItems: 'center', flex: 1, height: 30, px: 0.5,
          border: 0, borderRadius: 1, color: 'text.primary',
          bgcolor: enabled ? 'action.hover' : 'transparent',
          ...(enabled && { cursor: 'pointer', '&:hover': { bgcolor: 'action.selected' } }),
        }}>genre</Typography>
      <Checkbox size="small" checked={enabled} sx={{ p: 0.5 }}
        slotProps={{ input: { 'aria-label': '启用 genre 上色' } }}
        onChange={(_, checked) => {
          onEnabledChange(checked)
          if (!checked) setAnchor(null)
        }} />
    </Box>
    <Popover open={enabled && anchor !== null} anchorEl={anchor} onClose={() => setAnchor(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{ paper: { id: 'map-genre-options', role: 'dialog', 'aria-labelledby': 'map-genre-title',
        sx: { p: 1.5, maxWidth: 'min(560px, calc(100vw - 32px))', maxHeight: '65vh' } } }}>
      <Typography id="map-genre-title" variant="subtitle2">genre（社团数）</Typography>
      {!boothData?.genreReady ? (
        <Typography variant="caption" color="warning.main">请先在 Crawler 整理 genre 数据</Typography>
      ) : <>
        <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
          <Button size="small" onClick={() => setSelected(null)}>全部上色</Button>
          <Button size="small" onClick={() => setSelected([])}>全部取消</Button>
        </Box>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
          {boothData.genres.map(genre => {
            const active = selected === null || selected.includes(genre.key)
            return <Chip key={genre.key} size="small" label={`${genre.name ? genreText(genre.name) : '未分类'}（${genre.count}）`}
              title={genre.code ? `genre code: ${genre.code}` : '无 genre code'}
              aria-pressed={active} variant={active ? 'filled' : 'outlined'}
              icon={<Box component="span" sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: genre.color }} />}
              onClick={() => setSelected(previous => previous === null ? [genre.key]
                : previous.includes(genre.key) ? previous.filter(key => key !== genre.key) : [...previous, genre.key])} />
          })}
        </Box>
      </>}
    </Popover>
  </>
}
