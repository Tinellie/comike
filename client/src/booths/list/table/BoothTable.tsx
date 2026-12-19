import type { BoothListItem } from '../../api'
import type { BoothFilterKind, BoothSortColumn, SortDirection } from '../types'
import BaseBoothTable from './BaseBoothTable'
import BoothTableHead from './BoothTableHead'
import BoothTableRow from './BoothTableRow'

const TABLE_GRID_COLUMNS = '48px 220px minmax(180px, 1.15fr) 132px minmax(185px, 1fr) minmax(180px, 1.2fr) 136px 44px'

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
  return <BaseBoothTable
    ariaLabel="Booth 社团列表"
    gridColumns={TABLE_GRID_COLUMNS}
    minWidth={1120}
    minRowHeight={112}
    stickyHeader
    tableSx={{
      '& td:nth-of-type(2)': { p: 0 },
    }}
    empty={!loading && !error && !items.length}
    head={<BoothTableHead
      isLoggedIn={isLoggedIn}
      sort={sort}
      direction={direction}
      colourFilterActive={colourFilterActive}
      locationFilterActive={locationFilterActive}
      genreFilterActive={genreFilterActive}
      onSortChange={onSortChange}
      onOpenFilter={onOpenFilter}
    />}
  >
    {items.map(booth => <BoothTableRow
      key={booth.id}
      booth={booth}
      isLoggedIn={isLoggedIn}
      genreText={genreText}
      onSelect={onSelectBooth}
      onOpenEditor={onOpenEditor}
      onOpenContextMenu={onOpenContextMenu}
    />)}
  </BaseBoothTable>
}
