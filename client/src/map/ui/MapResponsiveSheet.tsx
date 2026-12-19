import type { ReactNode } from 'react'
import { Box, Drawer, IconButton, Popover, SvgIcon, Typography, useMediaQuery } from '@mui/material'
import { mapSurfaceSx } from './tokens'

function CloseIcon() {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      <path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
    </SvgIcon>
  )
}

export interface MapResponsiveSheetProps {
  open: boolean
  anchorEl: HTMLElement | null
  onClose: () => void
  title?: string
  id?: string
  desktopWidth?: number | string
  maxHeight?: string
  children: ReactNode
}

export default function MapResponsiveSheet({
  open,
  anchorEl,
  onClose,
  title,
  id,
  desktopWidth = 228,
  maxHeight,
  children,
}: MapResponsiveSheetProps) {
  const mobile = useMediaQuery('(max-width: 700px)')

  if (mobile) {
    return (
      <Drawer
        anchor="bottom"
        open={open}
        onClose={onClose}
        slotProps={{
          paper: {
            id,
            role: 'dialog',
            sx: {
              borderRadius: '16px 16px 0 0',
              maxHeight: maxHeight ?? '65dvh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              pb: 'env(safe-area-inset-bottom)',
            },
          },
        }}
      >
        <Box sx={{ display: 'flex', justifyContent: 'center', pt: 1, pb: 0.25, flexShrink: 0 }}>
          <Box sx={{ width: 36, height: 4, borderRadius: 2, bgcolor: 'divider' }} />
        </Box>
        {title && (
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, pb: 0.75, flexShrink: 0 }}>
            <Typography variant="subtitle2">{title}</Typography>
            <IconButton size="small" aria-label={`关闭${title}`} onClick={onClose} sx={{ p: 0.25 }}>
              <CloseIcon />
            </IconButton>
          </Box>
        )}
        <Box sx={{ px: 2, pb: 2, pt: title ? 0 : 1, overflowY: 'auto', flex: 1 }}>
          {children}
        </Box>
      </Drawer>
    )
  }

  return (
    <Popover
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      transformOrigin={{ vertical: 'top', horizontal: 'center' }}
      slotProps={{
        paper: {
          elevation: 0,
          id,
          role: 'dialog',
          sx: theme => ({
            ...mapSurfaceSx(theme),
            mt: 1,
            p: 1.25,
            width: desktopWidth,
            maxHeight: maxHeight ?? '65vh',
            overflowY: 'auto',
          }),
        },
      }}
    >
      {title && (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 0.75 }}>
          <Typography variant="subtitle2">{title}</Typography>
          <IconButton size="small" aria-label={`关闭${title}`} onClick={onClose} sx={{ p: 0.25 }}>
            <CloseIcon />
          </IconButton>
        </Box>
      )}
      {children}
    </Popover>
  )
}
