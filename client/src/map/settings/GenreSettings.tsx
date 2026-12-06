import { useState } from 'react'
import type { Dispatch, MouseEvent, SetStateAction } from 'react'
import { Alert, alpha, Box, Button, Checkbox, Chip, IconButton, LinearProgress, Paper, Popper, Typography } from '@mui/material'
import type { MapBoothData } from '../../booths/api'
import { useGenreText } from '../../genres/context'
import { useGenreIcons } from '../../genres/useGenreIcons'
import GenreIcon from '../../genres/GenreIcon'
import { recordActivity } from '../../activity'

interface Props {
  boothData: MapBoothData | null
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
  selected: string[] | null
  setSelected: Dispatch<SetStateAction<string[] | null>>
  onFocusGenre: (key: string | null) => void
  focus: { loading: boolean; error: string | null } | null
}

export default function GenreSettings({ boothData, enabled, onEnabledChange, selected, setSelected, onFocusGenre, focus }: Props) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const genreText = useGenreText(!!boothData, boothData)
  const icons = useGenreIcons(boothData?.genres.map(genre => genre.key) ?? [],
    enabled && anchor !== null && !!boothData?.genreReady)
  return <>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <Typography component={enabled ? 'button' : 'span'} variant="body2"
        type={enabled ? 'button' : undefined}
        aria-haspopup={enabled ? 'dialog' : undefined}
        aria-expanded={enabled ? anchor !== null : undefined}
        aria-controls={anchor ? 'map-genre-options' : undefined}
        onClick={enabled ? (event: MouseEvent<HTMLElement>) => setAnchor(anchor ? null : event.currentTarget) : undefined}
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
    <Popper open={enabled && anchor !== null} anchorEl={anchor} placement="bottom-start"
      sx={{ zIndex: theme => theme.zIndex.modal }}>
      <Paper id="map-genre-options" role="dialog" aria-labelledby="map-genre-title" aria-modal={false}
        elevation={8} onKeyDown={event => {
          if (event.key === 'Escape') { event.stopPropagation(); setAnchor(null); anchor?.focus() }
        }} sx={{ p: 1.5, maxWidth: 'min(560px, calc(100vw - 32px))', maxHeight: '65vh', overflowY: 'auto' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <Typography id="map-genre-title" variant="subtitle2">genre（社团数）</Typography>
        <IconButton size="small" aria-label="关闭 genre 筛选" onClick={() => { setAnchor(null); anchor?.focus() }}>×</IconButton>
      </Box>
      {icons.loading && <LinearProgress aria-label="加载 Genre 头图" sx={{ mb: 1 }} />}
      {focus?.loading && <LinearProgress aria-label="定位 Genre" sx={{ mb: 1 }} />}
      {focus?.error && <Alert severity="warning" sx={{ mb: 1 }}>{focus.error}</Alert>}
      {icons.error && <Alert severity="warning" sx={{ mb: 1 }}
        action={<Button size="small" onClick={icons.retry}>重试</Button>}>{icons.error}</Alert>}
      {!boothData?.genreReady ? (
        <Typography variant="caption" color="warning.main">请先在 Crawler 整理 genre 数据</Typography>
      ) : <>
        <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
          <Button size="small" onClick={() => { setSelected(null); recordActivity('地图设置', 'genre 全部上色') }}>全部上色</Button>
          <Button size="small" onClick={() => { setSelected([]); recordActivity('地图设置', 'genre 全部取消') }}>全部取消</Button>
        </Box>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
          {boothData.genres.map(genre => {
            const active = selected === null || selected.includes(genre.key)
            return <Chip key={genre.key} size="small" label={`${genre.name ? genreText(genre.name) : '未分类'}（${genre.count}）`}
              title={genre.code ? `genre code: ${genre.code}` : '无 genre code'}
              aria-pressed={active} variant={active ? 'filled' : 'outlined'}
              icon={<GenreIcon key={`${genre.key}:${icons.attempt}`} url={icons.urls.get(genre.key)}
                color={genre.color} onMissing={icons.onMissing} onLoaded={icons.onLoaded} />}
              sx={{
                height: 40, bgcolor: alpha(genre.color, active ? 0.18 : 0.05), border: '1px solid',
                borderColor: alpha(genre.color, active ? 1 : 0.35),
                '&:hover': { bgcolor: alpha(genre.color, active ? 0.28 : 0.12) },
                '& .MuiChip-icon': { ml: 0.5, mr: -0.5, opacity: active ? 1 : 0.55 },
              }}
              onClick={() => {
                recordActivity('地图设置', `genre ${genre.name ?? '未分类'} ${active && selected !== null ? '取消' : '选择'}`)
                setSelected(previous => previous === null ? [genre.key]
                  : previous.includes(genre.key) ? previous.filter(key => key !== genre.key) : [...previous, genre.key])
                onFocusGenre(selected === null || !active ? genre.key : null)
              }} />
          })}
        </Box>
      </>}
      </Paper>
    </Popper>
  </>
}
