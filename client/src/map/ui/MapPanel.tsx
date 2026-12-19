import { Paper } from '@mui/material'
import type { PaperProps } from '@mui/material'
import { mapSurfaceSx } from './tokens'

export default function MapPanel({ sx, ...props }: PaperProps) {
  return (
    <Paper
      elevation={0}
      {...props}
      sx={[
        theme => ({
          width: 216,
          overflow: 'auto',
          ...mapSurfaceSx(theme),
        }),
        ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
      ]}
    />
  )
}
