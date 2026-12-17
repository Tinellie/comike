import { useMemo, useState } from 'react'
import type { Dispatch, MouseEvent, SetStateAction } from 'react'
import { Alert, Box, Checkbox, IconButton, LinearProgress, Paper, Popper, Typography } from '@mui/material'
import type { MapBoothData } from '../../booths/api'
import { useGenreText } from '../../genres/context'
import GenrePicker from '../../genres/GenrePicker'
import type { GenrePickerItem } from '../../genres/GenrePicker'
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
  const open = enabled && anchor !== null

  const items = useMemo<GenrePickerItem[]>(() => (
    boothData?.genres.map(genre => ({
      id: genre.key,
      iconKey: genre.key,
      label: genre.name ? genreText(genre.name) : '未分类',
      rawName: genre.name,
      code: genre.code,
      color: genre.color,
      count: genre.count,
    })) ?? []
  ), [boothData, genreText])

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
    <Popper open={open} anchorEl={anchor} placement="bottom-start"
      sx={{ zIndex: theme => theme.zIndex.modal }}>
      <Paper id="map-genre-options" role="dialog" aria-labelledby="map-genre-title" aria-modal={false}
        elevation={8} onKeyDown={event => {
          if (event.key === 'Escape') { event.stopPropagation(); setAnchor(null); anchor?.focus() }
        }} sx={{ p: 1.5, width: 'min(480px, calc(100vw - 32px))', maxHeight: '65vh', overflowY: 'auto' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1 }}>
          <Typography id="map-genre-title" variant="subtitle2">类别（社团数）</Typography>
          <IconButton size="small" aria-label="关闭 genre 筛选" onClick={() => { setAnchor(null); anchor?.focus() }}>×</IconButton>
        </Box>
        {focus?.loading && <LinearProgress aria-label="定位 Genre" sx={{ mb: 1 }} />}
        {focus?.error && <Alert severity="warning" sx={{ mb: 1 }}>{focus.error}</Alert>}
        {!boothData?.genreReady ? (
          <Typography variant="caption" color="warning.main">请先在 Crawler 整理 genre 数据</Typography>
        ) : (
          <GenrePicker
            items={items}
            selectedIds={selected}
            active={open && !!boothData.genreReady}
            selectAllLabel="全部上色"
            clearAllLabel="全部取消"
            onSelectAll={() => {
              setSelected(null)
              recordActivity('地图设置', 'genre 全部上色')
            }}
            onClearAll={() => {
              setSelected([])
              recordActivity('地图设置', 'genre 全部取消')
            }}
            onToggle={item => {
              const active = selected === null || selected.includes(item.id)
              recordActivity('地图设置', `genre ${item.rawName ?? '未分类'} ${active && selected !== null ? '取消' : '选择'}`)
              setSelected(previous => previous === null
                ? [item.id]
                : previous.includes(item.id)
                  ? previous.filter(key => key !== item.id)
                  : [...previous, item.id])
              onFocusGenre(selected === null || !active ? item.id : null)
            }}
          />
        )}
      </Paper>
    </Popper>
  </>
}
