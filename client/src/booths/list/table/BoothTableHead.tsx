import { TableHead, TableRow } from '@mui/material'
import type { BoothFilterKind, BoothSortColumn, SortDirection } from '../types'
import HeaderCell from './HeaderCell'

export interface BoothTableHeadProps {
  isLoggedIn: boolean
  sort: BoothSortColumn
  direction: SortDirection
  colourFilterActive: boolean
  locationFilterActive: boolean
  genreFilterActive: boolean
  onSortChange: (column: BoothSortColumn) => void
  onOpenFilter: (kind: BoothFilterKind, anchor: HTMLElement) => void
}

export default function BoothTableHead({
  isLoggedIn,
  sort,
  direction,
  colourFilterActive,
  locationFilterActive,
  genreFilterActive,
  onSortChange,
  onOpenFilter,
}: BoothTableHeadProps) {
  return (
    <TableHead>
      <TableRow>
        <HeaderCell
          ariaLabel="颜色标记"
          align="center"
          sortActive={isLoggedIn && sort === 'colour'}
          sortDirection={direction}
          sortTooltip="按颜色排序"
          onSort={isLoggedIn ? () => onSortChange('colour') : undefined}
          filterActive={isLoggedIn && colourFilterActive}
          filterTooltip="按收藏颜色筛选"
          onFilter={isLoggedIn ? anchor => onOpenFilter('colour', anchor) : undefined}
        />

        <HeaderCell label="图片" align="center" />

        <HeaderCell
          label="社团"
          sortActive={sort === 'name'}
          sortDirection={direction}
          sortTooltip="按社团名排序"
          onSort={() => onSortChange('name')}
        />

        <HeaderCell
          label="位置"
          sortActive={sort === 'location'}
          sortDirection={direction}
          sortTooltip="按位置排序"
          onSort={() => onSortChange('location')}
          filterActive={locationFilterActive}
          filterTooltip="按日期和场馆筛选"
          onFilter={anchor => onOpenFilter('location', anchor)}
        />

        <HeaderCell
          label="类别"
          sortActive={sort === 'genre'}
          sortDirection={direction}
          sortTooltip="按类别排序"
          onSort={() => onSortChange('genre')}
          filterActive={genreFilterActive}
          filterTooltip="按类别筛选"
          onFilter={anchor => onOpenFilter('genre', anchor)}
        />

        <HeaderCell label="Memo" />
        <HeaderCell label="Links" />
        <HeaderCell label="⋯" ariaLabel="操作" align="center" />
      </TableRow>
    </TableHead>
  )
}
