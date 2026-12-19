import type { ReactNode } from 'react'
import { Box, Typography } from '@mui/material'
import type { SxProps, Theme } from '@mui/material'
import { MAP_FONT_SIZE } from './tokens'

export interface MapPanelHeaderProps {
  id?: string
  title: string
  action?: ReactNode
  desktopOnly?: boolean
  sx?: SxProps<Theme>
}

export default function MapPanelHeader({ id, title, action, desktopOnly = false, sx }: MapPanelHeaderProps) {
  return (
    <Box
      sx={[
        {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          minHeight: 28,
          px: 0.5,
          ...(desktopOnly && { '@media (max-width: 700px)': { display: 'none' } }),
        },
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    >
      <Typography id={id} variant="body2" sx={{ fontWeight: 600, fontSize: MAP_FONT_SIZE }}>
        {title}
      </Typography>
      {action}
    </Box>
  )
}
