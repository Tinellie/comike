import type { ReactNode } from 'react'
import { Box, Button } from '@mui/material'
import MapPanel from './MapPanel'

interface Props {
  id: string
  label: string
  open: boolean
  onToggle: () => void
  children: ReactNode
}

export default function CollapsibleMapPanel({ id, label, open, onToggle, children }: Props) {
  return <>
    <MapPanel id={id} sx={{
      display: open ? 'block' : 'none', flexShrink: 0, maxHeight: '100%',
      p: 2, pointerEvents: 'auto',
      '@media (max-width: 700px)': { width: 'clamp(144px, 42vw, 180px)', maxHeight: '40%' },
    }}>
      {children}
    </MapPanel>
    <Button size="small" aria-label={`${open ? '收起' : '展开'} ${label}`}
      aria-expanded={open} aria-controls={id} onClick={onToggle}
      sx={{ minWidth: 24, width: 24, height: 48, mt: 1, p: 0, flexShrink: 0,
        borderRadius: '0 4px 4px 0', bgcolor: 'background.paper', color: 'text.primary',
        boxShadow: 4, pointerEvents: 'auto', '&:hover': { bgcolor: 'action.hover' },
        '@media (max-width: 700px)': { mt: 0, mb: 1 } }}>
      <Box sx={{ width: 8, height: 8, borderTop: '1.5px solid', borderRight: '1.5px solid',
        transform: open ? 'rotate(-135deg)' : 'rotate(45deg)' }} />
    </Button>
  </>
}
