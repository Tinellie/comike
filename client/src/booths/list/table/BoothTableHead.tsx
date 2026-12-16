import { IconButton, SvgIcon, TableCell, TableHead, TableRow, TableSortLabel, Tooltip } from '@mui/material'
import type { BoothFilterKind, BoothSortColumn, SortDirection } from '../types'

function FilterIcon() {
  return <SvgIcon fontSize="small" viewBox="0 0 24 24">
    <path d="M3 5h18v2H3zm4 6h10v2H7zm3 6h4v2h-4z" />
  </SvgIcon>
}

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
  isLoggedIn, sort, direction, colourFilterActive, locationFilterActive, genreFilterActive,
  onSortChange, onOpenFilter,
}: BoothTableHeadProps) {
  return <TableHead>
    <TableRow>
      <TableCell
        aria-label="颜色标记"
        sortDirection={sort === 'colour' ? direction : false}
        sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        {isLoggedIn && <>
          <Tooltip title="按颜色排序">
            <TableSortLabel
              aria-label="按颜色排序"
              active={sort === 'colour'}
              direction={sort === 'colour' ? direction : 'asc'}
              sx={{ width: 28, height: 28, justifyContent: 'center', '& .MuiTableSortLabel-icon': { opacity: 1, mx: 0 } }}
              onClick={() => onSortChange('colour')}
            />
          </Tooltip>
          <Tooltip title="按收藏颜色筛选">
            <IconButton
              size="small"
              aria-label="筛选颜色"
              color={colourFilterActive ? 'primary' : 'default'}
              onClick={event => onOpenFilter('colour', event.currentTarget)}
            >
              <FilterIcon />
            </IconButton>
          </Tooltip>
        </>}
      </TableCell>

      <TableCell align="center">社团图片</TableCell>

      <TableCell sortDirection={sort === 'name' ? direction : false}>
        <TableSortLabel
          active={sort === 'name'}
          direction={sort === 'name' ? direction : 'asc'}
          onClick={() => onSortChange('name')}
        >
          社团 / 作者
        </TableSortLabel>
      </TableCell>

      <TableCell sortDirection={sort === 'location' ? direction : false}>
        <TableSortLabel
          active={sort === 'location'}
          direction={sort === 'location' ? direction : 'asc'}
          onClick={() => onSortChange('location')}
        >
          位置
        </TableSortLabel>
        <Tooltip title="按日期和场馆筛选">
          <IconButton
            size="small"
            aria-label="筛选日期和场馆"
            color={locationFilterActive ? 'primary' : 'default'}
            onClick={event => onOpenFilter('location', event.currentTarget)}
          >
            <FilterIcon />
          </IconButton>
        </Tooltip>
      </TableCell>

      <TableCell sortDirection={sort === 'genre' ? direction : false}>
        <TableSortLabel
          active={sort === 'genre'}
          direction={sort === 'genre' ? direction : 'asc'}
          onClick={() => onSortChange('genre')}
        >
          类别 / 标签
        </TableSortLabel>
        <Tooltip title="按类别筛选">
          <IconButton
            size="small"
            aria-label="筛选类别"
            color={genreFilterActive ? 'primary' : 'default'}
            onClick={event => onOpenFilter('genre', event.currentTarget)}
          >
            <FilterIcon />
          </IconButton>
        </Tooltip>
      </TableCell>

      <TableCell>Memo</TableCell>
      <TableCell>Links</TableCell>
      <TableCell><span aria-label="操作">⋯</span></TableCell>
    </TableRow>
  </TableHead>
}
