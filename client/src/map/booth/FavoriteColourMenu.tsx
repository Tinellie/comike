import { Alert, Box, Button, IconButton, LinearProgress, Popover } from '@mui/material'
import type { ColourPriority } from '../../booths/colourApi'

interface Props {
  position: { left: number; top: number; saving?: boolean; error?: string }
  selected: string
  config: { colours: ColourPriority[]; error?: string } | null
  onClose: () => void
  onRetry: () => void
  onSelect: (colour: string) => void
}

export default function FavoriteColourMenu({ position, selected, config, onClose, onRetry, onSelect }: Props) {
  return <Popover open anchorReference="anchorPosition" anchorPosition={position}
    onClose={() => { if (!position.saving) onClose() }}>
    <Box role="dialog" aria-label="收藏颜色" aria-busy={position.saving} sx={{ p: 1 }}>
      {!config && <LinearProgress aria-label="加载颜色配置" />}
      {config?.error && <Alert severity="error" action={<Button size="small" onClick={onRetry}>重试</Button>}>
        {config.error}
      </Alert>}
      {config && !config.error && <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, maxWidth: 248 }}>
        {[...new Set([...config.colours.map(entry => entry.colour), selected])].map(colour =>
          <IconButton key={colour} size="small" aria-label={colour} aria-pressed={selected === colour}
            disabled={position.saving} onClick={() => onSelect(colour)}>
            <Box sx={{ width: 18, height: 18, borderRadius: '50%', bgcolor: colour,
              outline: selected === colour ? '2px solid' : '1px solid', outlineOffset: 2,
              outlineColor: selected === colour ? 'text.primary' : 'divider' }} />
          </IconButton>)}
      </Box>}
      {position.error && <Alert severity="error" sx={{ mt: 0.5 }}>{position.error}</Alert>}
    </Box>
  </Popover>
}
