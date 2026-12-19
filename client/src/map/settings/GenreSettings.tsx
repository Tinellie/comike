import { useMemo, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { Alert, Box, IconButton, LinearProgress, Popover, SvgIcon, Tooltip, Typography } from '@mui/material'
import type { MapBoothData } from '../../booths/api'
import { useGenreText } from '../../genres/context'
import GenrePicker from '../../genres/GenrePicker'
import type { GenrePickerItem } from '../../genres/GenrePicker'
import { mapAlertSx, mapSurfaceSx, mapTooltipProps } from '../ui/tokens'
import { recordActivity } from '../../activity'

function CategoryIcon() {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      <path d="M12 2l-5.5 9h11zM17.5 13a4.5 4.5 0 1 0 4.5 4.5 4.5 4.5 0 0 0-4.5-4.5zM3 13.5h8v8H3z" />
    </SvgIcon>
  )
}

function CloseIcon() {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      <path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
    </SvgIcon>
  )
}

interface Props {
  boothData: MapBoothData | null
  selected: string[] | null
  setSelected: Dispatch<SetStateAction<string[] | null>>
  onFocusGenre: (key: string | null) => void
  focus: { loading: boolean; error: string | null } | null
}

export default function GenreSettings({ boothData, selected, setSelected, onFocusGenre, focus }: Props) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const open = Boolean(anchor)
  const hasSelection = selected === null || selected.length > 0
  const genreText = useGenreText(!!boothData, boothData)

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
    <Tooltip title="类别高亮" {...mapTooltipProps('bottom')}>
      <IconButton
        size="small"
        color={hasSelection || open ? 'primary' : 'default'}
        aria-label="类别高亮"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? 'map-genre-options' : undefined}
        onClick={event => setAnchor(open ? null : event.currentTarget)}
        sx={{
          bgcolor: hasSelection || open ? 'action.selected' : 'transparent',
          '&:hover': { bgcolor: hasSelection || open ? 'action.selected' : 'action.hover' },
        }}
      >
        <CategoryIcon />
      </IconButton>
    </Tooltip>

    <Popover
      open={open}
      anchorEl={anchor}
      onClose={() => setAnchor(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      transformOrigin={{ vertical: 'top', horizontal: 'center' }}
      slotProps={{
        paper: {
          elevation: 0,
          id: 'map-genre-options',
          role: 'dialog',
          'aria-labelledby': 'map-genre-title',
          sx: theme => ({
            ...mapSurfaceSx(theme),
            mt: 1,
            p: 1.5,
            width: 'min(480px, calc(100vw - 24px))',
            maxHeight: '65vh',
            overflowY: 'auto',
          }),
        },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1 }}>
        <Typography id="map-genre-title" variant="subtitle2">类别（社团数）</Typography>
        <IconButton size="small" aria-label="关闭类别筛选" onClick={() => setAnchor(null)} sx={{ p: 0.25 }}>
          <CloseIcon />
        </IconButton>
      </Box>

      {focus?.loading && <LinearProgress aria-label="定位 Genre" sx={{ mb: 1 }} />}
      {focus?.error && <Alert severity="warning" sx={[mapAlertSx, { mb: 1 }]}>{focus.error}</Alert>}
      {!boothData?.genreReady ? (
        <Typography variant="caption" color="warning.main">请先在 Crawler 整理 genre 数据</Typography>
      ) : (
        <GenrePicker
          items={items}
          selectedIds={selected}
          active={open && !!boothData.genreReady}
          selectAllLabel="全选"
          clearAllLabel="清空"
          onSelectAll={() => {
            setSelected(null)
            recordActivity('地图设置', 'genre 全部上色')
          }}
          onClearAll={() => {
            setSelected([])
            onFocusGenre(null)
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
    </Popover>
  </>
}
