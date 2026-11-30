import { Alert, Box, Button, IconButton, LinearProgress, MenuItem, MenuList, Popover } from '@mui/material'
import type { ColourPriority } from '../../booths/colourApi'

interface Props {
  position: { left: number; top: number; saving?: boolean; loading?: boolean; error?: string }
  selected?: string
  config: { colours: ColourPriority[]; error?: string } | null
  onClose: () => void
  onRetry: () => void
  onSelect: (colour: string | null) => void
  disabled?: boolean
  onSetGenreIcon?: (imageIndex: 1 | 2) => void
  imageCount?: number
}

export default function FavoriteColourMenu({ position, selected, config, onClose, onRetry, onSelect,
  disabled = false, onSetGenreIcon, imageCount = 0 }: Props) {
  return <Popover open anchorReference="anchorPosition" anchorPosition={position}
    onClose={() => { if (!position.saving) onClose() }}>
    <Box role="dialog" aria-label={onSetGenreIcon ? '摊位操作' : '收藏颜色'}
      aria-busy={position.saving || position.loading} sx={{ p: 1 }}>
      {position.loading && <LinearProgress aria-label="读取摊位" />}
      {!config && <LinearProgress aria-label="加载颜色配置" />}
      {config?.error && <Alert severity="error" action={<Button size="small" onClick={onRetry}>重试</Button>}>
        {config.error}
      </Alert>}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, maxWidth: 248 }}>
        {[...new Set([...(config && !config.error ? config.colours.map(entry => entry.colour) : []), ...(selected ? [selected] : [])])].map(colour =>
          <IconButton key={colour} size="small" aria-label={colour} aria-pressed={selected === colour}
            disabled={disabled || position.saving || position.loading} onClick={() => onSelect(colour)}>
            <Box sx={{ width: 18, height: 18, borderRadius: '50%', bgcolor: colour,
              outline: selected === colour ? '2px solid' : '1px solid', outlineOffset: 2,
              outlineColor: selected === colour ? 'text.primary' : 'divider' }} />
          </IconButton>)}
        <IconButton size="small" aria-label="取消收藏" title="取消收藏" aria-pressed={!selected}
          disabled={disabled || position.saving || position.loading} onClick={() => onSelect(null)}>
          <Box sx={{ width: 18, height: 18, borderRadius: '50%', outline: !selected ? '2px solid' : '1px solid',
            outlineOffset: 2, outlineColor: !selected ? 'text.primary' : 'divider' }} />
        </IconButton>
      </Box>
      {onSetGenreIcon && <MenuList disablePadding sx={{ mt: selected ? 0.5 : 0 }}>
        {([1, 2] as const).map(imageIndex => <MenuItem key={imageIndex}
          disabled={position.saving || position.loading || imageCount < imageIndex}
          onClick={() => onSetGenreIcon(imageIndex)} sx={{ borderRadius: 1 }}>
          {position.saving ? '保存中…' : `将第${imageIndex === 1 ? '一' : '二'}张图设为 Genre 头图`}
        </MenuItem>)}
      </MenuList>}
      {position.error && <Alert severity="error" sx={{ mt: 0.5 }}>{position.error}</Alert>}
    </Box>
  </Popover>
}
