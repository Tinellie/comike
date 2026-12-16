import { Paper, Table, TableBody, TableContainer, Typography } from '@mui/material'
import type { BoothListItem } from '../../api'
import type { BoothFilterKind, BoothSortColumn, SortDirection } from '../types'
import BoothTableHead from './BoothTableHead'
import BoothTableRow from './BoothTableRow'

const TABLE_GRID_COLUMNS = '104px 160px 160px 128px 240px 240px 136px 40px'

export interface BoothTableProps {
  items: BoothListItem[]
  loading: boolean
  error: string | null
  isLoggedIn: boolean
  sort: BoothSortColumn
  direction: SortDirection
  colourFilterActive: boolean
  locationFilterActive: boolean
  genreFilterActive: boolean
  genreText: (genre: string) => string
  onSortChange: (column: BoothSortColumn) => void
  onOpenFilter: (kind: BoothFilterKind, anchor: HTMLElement) => void
  onSelectBooth: (booth: BoothListItem) => void
  onOpenEditor: (booth: BoothListItem, anchor: HTMLElement) => void
  onOpenContextMenu: (booth: BoothListItem, left: number, top: number) => void
}

export default function BoothTable({
  items, loading, error, isLoggedIn, sort, direction,
  colourFilterActive, locationFilterActive, genreFilterActive, genreText,
  onSortChange, onOpenFilter, onSelectBooth, onOpenEditor, onOpenContextMenu,
}: BoothTableProps) {
  return <TableContainer component={Paper} variant="outlined" sx={{ overflowX: 'auto' }}>
    <Table aria-label="Booth 社团列表" sx={{
      display: 'block', minWidth: 1208,
      '& thead, & tbody': { display: 'block' },
      '& tr': {
        display: 'grid', gridTemplateColumns: TABLE_GRID_COLUMNS,
        justifyContent: 'space-around', borderBottom: 1, borderColor: 'divider',
      },
      '& td, & th': { boxSizing: 'border-box', minWidth: 0, borderBottom: 0 },
      '& td': { py: 0.5, px: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' },
      '& td:nth-of-type(2)': { py: 0, px: 0.75 },
      '& tbody tr': { minHeight: 112 },
      '& thead tr': { bgcolor: 'grey.50', alignItems: 'center' },
      '& th': { py: 1, px: 1, whiteSpace: 'nowrap' },
    }}>
      <BoothTableHead
        isLoggedIn={isLoggedIn}
        sort={sort}
        direction={direction}
        colourFilterActive={colourFilterActive}
        locationFilterActive={locationFilterActive}
        genreFilterActive={genreFilterActive}
        onSortChange={onSortChange}
        onOpenFilter={onOpenFilter}
      />
      <TableBody>
        {items.map(booth => <BoothTableRow
          key={booth.id}
          booth={booth}
          isLoggedIn={isLoggedIn}
          genreText={genreText}
          onSelect={onSelectBooth}
          onOpenEditor={onOpenEditor}
          onOpenContextMenu={onOpenContextMenu}
        />)}
      </TableBody>
    </Table>
    {!loading && !error && !items.length && (
      <Typography sx={{ p: 5, textAlign: 'center', color: 'text.secondary' }}>
        没有符合条件的社团
      </Typography>
    )}
  </TableContainer>
}
