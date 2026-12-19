import { alpha } from '@mui/material'
import type { Theme } from '@mui/material'

export const MAP_PANEL_PADDING = 1.25
export const MAP_FONT_SIZE = '0.8125rem'

export function mapSurfaceSx(theme: Theme) {
  return {
    borderRadius: 3,
    border: '1px solid',
    borderColor: 'divider',
    bgcolor: alpha(theme.palette.background.paper, 0.92),
    backdropFilter: 'blur(8px)',
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.08)',
  } as const
}

export function mapPillSx(theme: Theme) {
  return {
    borderRadius: 2.5,
    border: '1px solid',
    borderColor: 'divider',
    bgcolor: alpha(theme.palette.background.paper, 0.92),
    backdropFilter: 'blur(8px)',
    boxShadow: '0 2px 10px rgba(0, 0, 0, 0.08)',
  } as const
}

export function mapTooltipProps(placement: 'left' | 'right' | 'top' | 'bottom' = 'bottom') {
  return {
    placement,
    disableInteractive: true,
    slotProps: {
      popper: {
        modifiers: [{ name: 'preventOverflow', options: { boundary: 'viewport', padding: 8 } }],
      },
    },
  }
}

export const mapAlertSx = {
  py: 0.25,
  px: 1,
  borderRadius: 1.5,
  alignItems: 'center',
  '& .MuiAlert-message': { py: 0.25, fontSize: '0.75rem' },
} as const

export const mapCheckboxGroupSx = {
  '& .MuiFormControlLabel-root': { m: 0, minHeight: 26 },
  '& .MuiCheckbox-root': { p: 0.375 },
  '& .MuiFormControlLabel-label': { fontSize: '0.75rem' },
} as const

export const mapCollapsibleBodySx = {
  ml: 1,
  pl: 1,
  mt: 0.25,
  mb: 0.25,
  borderLeft: '2px solid',
  borderLeftColor: 'divider',
} as const
