import type { ReactNode } from 'react'
import { Box, Button, Divider, Drawer, Popover, Stack, useMediaQuery, useTheme } from '@mui/material'

export interface FilterSurfaceProps {
  open: boolean
  anchor: HTMLElement | null
  header?: ReactNode
  children: ReactNode
  canReset: boolean
  onReset: () => void
  onClose: () => void
}

export default function FilterSurface({
  open,
  anchor,
  header,
  children,
  canReset,
  onReset,
  onClose,
}: FilterSurfaceProps) {
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('md'))

  const body = (
    <Box
      role="dialog"
      aria-label="筛选条件"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        width: isMobile ? '100%' : 460,
        maxWidth: isMobile ? '100%' : 'calc(100vw - 32px)',
        maxHeight: isMobile ? '78dvh' : '72vh',
        boxSizing: 'border-box',
      }}
    >
      {header && (
        <>
          <Box sx={{ px: 1.5, pt: isMobile ? 1 : 0.5 }}>{header}</Box>
          <Divider />
        </>
      )}

      <Box sx={{ p: 2, overflowY: 'auto', flex: 1 }}>
        {children}
      </Box>

      <Divider />
      <Stack
        direction="row"
        sx={{
          px: 2,
          py: 1,
          pb: isMobile ? 'calc(10px + env(safe-area-inset-bottom))' : 1,
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
        }}
      >
        <Button size="small" color="inherit" disabled={!canReset} onClick={onReset} sx={{ color: 'text.secondary' }}>
          重置当前项
        </Button>
        <Button size="small" variant="contained" onClick={onClose}>
          完成
        </Button>
      </Stack>
    </Box>
  )

  if (isMobile) {
    return (
      <Drawer
        anchor="bottom"
        open={open}
        onClose={onClose}
        slotProps={{ paper: { sx: { borderRadius: '16px 16px 0 0' } } }}
      >
        {body}
      </Drawer>
    )
  }

  return (
    <Popover
      open={open}
      anchorEl={anchor}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      transformOrigin={{ vertical: 'top', horizontal: 'left' }}
    >
      {body}
    </Popover>
  )
}
