import type { ReactNode } from 'react'
import { Paper, Table, TableBody, TableContainer, Typography } from '@mui/material'
import type { SxProps, Theme } from '@mui/material'

export interface BaseBoothTableProps {
  ariaLabel: string
  gridColumns: string
  minWidth: number
  minRowHeight?: number
  compact?: boolean
  stickyHeader?: boolean
  head: ReactNode
  children: ReactNode
  empty?: boolean
  emptyMessage?: string
  tableSx?: SxProps<Theme>
}

export default function BaseBoothTable({
  ariaLabel,
  gridColumns,
  minWidth,
  minRowHeight = 112,
  compact = false,
  stickyHeader = false,
  head,
  children,
  empty = false,
  emptyMessage = '没有符合条件的社团',
  tableSx,
}: BaseBoothTableProps) {
  return <TableContainer component={Paper} variant="outlined" sx={{ overflowX: 'auto', borderRadius: 1.5 }}>
    <Table aria-label={ariaLabel} sx={[{
      display: 'block', minWidth,
      '& thead, & tbody': { display: 'block' },
      ...(stickyHeader && { '& thead': { position: 'sticky', top: 0, zIndex: 2 } }),
      '& tr': {
        display: 'grid', gridTemplateColumns: gridColumns,
        justifyContent: 'space-around', borderBottom: 1, borderColor: 'divider',
      },
      '& td, & th': { boxSizing: 'border-box', minWidth: 0, borderBottom: 0 },
      '& td': { py: compact ? 0.5 : 0.75, px: compact ? 0.75 : 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' },
      '& tbody tr': { minHeight: minRowHeight },
      '& thead tr': { bgcolor: 'grey.50', alignItems: 'center', minHeight: 42 },
      '& th': { py: 0.75, px: compact ? 0.75 : 1, whiteSpace: 'nowrap' },
    }, ...(Array.isArray(tableSx) ? tableSx : tableSx ? [tableSx] : [])]}>
      {head}
      <TableBody>
        {children}
      </TableBody>
    </Table>
    {empty && (
      <Typography sx={{ p: 5, textAlign: 'center', color: 'text.secondary' }}>
        {emptyMessage}
      </Typography>
    )}
  </TableContainer>
}
