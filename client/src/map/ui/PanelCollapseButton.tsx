import { Button, IconButton, SvgIcon, Tooltip } from '@mui/material'
import type { SxProps, Theme } from '@mui/material'
import { MAP_FONT_SIZE, mapPillSx, mapTooltipProps } from './tokens'

function ChevronIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      {direction === 'left'
        ? <path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
        : <path d="M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z" />}
    </SvgIcon>
  )
}

export interface PanelCollapseButtonProps {
  side: 'left' | 'right'
  label: string
  controlsId: string
  onClick: () => void
}

export function PanelCollapseButton({ side, label, controlsId, onClick }: PanelCollapseButtonProps) {
  return (
    <Tooltip title={`收起${label}`} {...mapTooltipProps(side === 'right' ? 'left' : 'right')}>
      <IconButton
        size="small"
        aria-label={`收起${label}`}
        aria-expanded
        aria-controls={controlsId}
        onClick={onClick}
        sx={{
          p: 0.25,
          color: 'text.secondary',
          '&:hover': { color: 'text.primary' },
          '@media (max-width: 700px)': { display: 'none' },
        }}
      >
        <ChevronIcon direction={side === 'right' ? 'right' : 'left'} />
      </IconButton>
    </Tooltip>
  )
}

export interface PanelExpandButtonProps {
  side: 'left' | 'right'
  label: string
  controlsId: string
  onClick: () => void
  sx?: SxProps<Theme>
}

export function PanelExpandButton({ side, label, controlsId, onClick, sx }: PanelExpandButtonProps) {
  const icon = <ChevronIcon direction={side === 'right' ? 'left' : 'right'} />

  return (
    <Button
      size="small"
      aria-label={`展开${label}`}
      aria-expanded={false}
      aria-controls={controlsId}
      onClick={onClick}
      startIcon={side === 'right' ? icon : undefined}
      endIcon={side === 'left' ? icon : undefined}
      sx={[
        theme => ({
          height: 34,
          px: 1,
          minWidth: 0,
          flexShrink: 0,
          ...mapPillSx(theme),
          color: 'text.primary',
          pointerEvents: 'auto',
          textTransform: 'none',
          fontSize: MAP_FONT_SIZE,
          fontWeight: 500,
          whiteSpace: 'nowrap',
          '& .MuiButton-startIcon': { mr: 0.25, ml: -0.25 },
          '& .MuiButton-endIcon': { ml: 0.25, mr: -0.25 },
          '&:hover': { bgcolor: 'background.paper' },
          '@media (max-width: 700px)': { display: 'none' },
        }),
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      {label}
    </Button>
  )
}
