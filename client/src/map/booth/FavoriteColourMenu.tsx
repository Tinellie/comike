import { Alert, Box, Button, LinearProgress, MenuItem, MenuList, Popover, SvgIcon } from '@mui/material'
import type { ColourPriority } from '../../booths/colourApi'
import { mapAlertSx, mapSurfaceSx } from '../ui/tokens'

function CheckIcon() {
  return (
    <SvgIcon sx={{ fontSize: 14 }} viewBox="0 0 24 24">
      <path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
    </SvgIcon>
  )
}

function ClearIcon() {
  return (
    <SvgIcon sx={{ fontSize: 14 }} viewBox="0 0 24 24">
      <path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
    </SvgIcon>
  )
}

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
  routeAction?: { label: string; onClick: () => void; disabled?: boolean }
}

export default function FavoriteColourMenu({
  position, selected, config, onClose, onRetry, onSelect,
  disabled = false, onSetGenreIcon, imageCount = 0, routeAction,
}: Props) {
  const colours = [
    ...new Set([
      ...(config && !config.error ? config.colours.map(entry => entry.colour) : []),
      ...(selected ? [selected] : []),
    ]),
  ]

  return (
    <Popover
      open
      anchorReference="anchorPosition"
      anchorPosition={position}
      onClose={() => { if (!position.saving) onClose() }}
      slotProps={{
        paper: {
          elevation: 0,
          sx: theme => ({
            ...mapSurfaceSx(theme),
            borderRadius: 2.5,
          }),
        },
      }}
    >
      <Box
        role="dialog"
        aria-label={onSetGenreIcon || routeAction ? '摊位操作' : '收藏颜色'}
        aria-busy={position.saving || position.loading}
        sx={{ p: 1.25 }}
      >
        {position.loading && <LinearProgress aria-label="读取摊位" sx={{ mb: 0.75 }} />}
        {!config && <LinearProgress aria-label="加载颜色配置" sx={{ mb: 0.75 }} />}
        {config?.error && (
          <Alert severity="error" sx={[mapAlertSx, { mb: 0.75 }]} action={
            <Button size="small" onClick={onRetry}>重试</Button>
          }>
            {config.error}
          </Alert>
        )}

        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, maxWidth: 232 }}>
          {colours.map(colour => {
            const active = selected === colour
            return (
              <Box
                key={colour}
                component="button"
                type="button"
                aria-label={colour}
                aria-pressed={active}
                disabled={disabled || position.saving || position.loading}
                onClick={() => onSelect(colour)}
                sx={theme => ({
                  width: 24,
                  height: 24,
                  p: 0,
                  borderRadius: '50%',
                  border: '1px solid rgba(0, 0, 0, 0.14)',
                  bgcolor: colour,
                  color: theme.palette.getContrastText(colour),
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: disabled || position.saving || position.loading ? 'default' : 'pointer',
                  opacity: disabled || position.saving || position.loading ? 0.5 : 1,
                  transition: 'transform 120ms ease, opacity 120ms ease',
                  '&:hover:not(:disabled)': { transform: 'scale(1.1)' },
                  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
                })}
              >
                {active && <CheckIcon />}
              </Box>
            )
          })}

          <Box
            component="button"
            type="button"
            aria-label="取消收藏"
            title="取消收藏"
            aria-pressed={!selected}
            disabled={disabled || position.saving || position.loading}
            onClick={() => onSelect(null)}
            sx={{
              width: 24,
              height: 24,
              p: 0,
              borderRadius: '50%',
              border: '1px solid',
              borderColor: !selected ? 'primary.main' : 'divider',
              bgcolor: !selected ? 'action.selected' : 'transparent',
              color: !selected ? 'primary.main' : 'text.secondary',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: disabled || position.saving || position.loading ? 'default' : 'pointer',
              opacity: disabled || position.saving || position.loading ? 0.5 : 1,
              transition: 'transform 120ms ease, background-color 120ms ease',
              '&:hover:not(:disabled)': { bgcolor: 'action.hover', transform: 'scale(1.08)' },
              '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
            }}
          >
            <ClearIcon />
          </Box>
        </Box>

        {(routeAction || onSetGenreIcon) && (
          <MenuList disablePadding sx={{ mt: 0.75, pt: 0.75, borderTop: '1px solid', borderColor: 'divider' }}>
            {routeAction && (
              <MenuItem
                disabled={position.saving || position.loading || routeAction.disabled}
                onClick={routeAction.onClick}
                sx={{ borderRadius: 1.5, fontSize: '0.8125rem', minHeight: 32, px: 1 }}
              >
                {routeAction.label}
              </MenuItem>
            )}
            {onSetGenreIcon && ([1, 2] as const).map(imageIndex => (
              <MenuItem
                key={imageIndex}
                disabled={position.saving || position.loading || imageCount < imageIndex}
                onClick={() => onSetGenreIcon(imageIndex)}
                sx={{ borderRadius: 1.5, fontSize: '0.8125rem', minHeight: 32, px: 1 }}
              >
                {position.saving ? '保存中…' : `将第${imageIndex === 1 ? '一' : '二'}张图设为 Genre 头图`}
              </MenuItem>
            ))}
          </MenuList>
        )}

        {position.error && <Alert severity="error" sx={[mapAlertSx, { mt: 0.75 }]}>{position.error}</Alert>}
      </Box>
    </Popover>
  )
}
