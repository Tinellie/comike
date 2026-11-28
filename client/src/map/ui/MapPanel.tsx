import { Paper } from '@mui/material'
import type { PaperProps } from '@mui/material'

export default function MapPanel({ sx, ...props }: PaperProps) {
  return <Paper elevation={4} {...props} sx={[
    { width: 180, overflow: 'auto' },
    ...(Array.isArray(sx) ? sx : sx ? [sx] : []),
  ]} />
}
