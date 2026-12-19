import { useState } from 'react'
import { Button, Menu, MenuItem, Stack } from '@mui/material'
import type { BoothFilterKind, BoothSortColumn, SortDirection } from './types'

const SORT_LABELS: Record<BoothSortColumn, string> = {
  location: '位置',
  name: '社团名',
  genre: '类别',
  colour: '颜色',
}

export interface MobileFilterBarProps {
  isLoggedIn: boolean
  sort: BoothSortColumn
  direction: SortDirection
  locationFilterActive: boolean
  genreFilterActive: boolean
  colourFilterActive: boolean
  onSortChange: (column: BoothSortColumn) => void
  onOpenFilter: (kind: BoothFilterKind, anchor: HTMLElement) => void
}

export default function MobileFilterBar({
  isLoggedIn,
  sort,
  direction,
  locationFilterActive,
  genreFilterActive,
  colourFilterActive,
  onSortChange,
  onOpenFilter,
}: MobileFilterBarProps) {
  const [sortAnchor, setSortAnchor] = useState<HTMLElement | null>(null)
  const sortColumns: BoothSortColumn[] = isLoggedIn
    ? ['location', 'name', 'genre', 'colour']
    : ['location', 'name', 'genre']

  return (
    <Stack
      direction="row"
      spacing={0.75}
      sx={{
        display: { xs: 'flex', md: 'none' },
        mb: 1.25,
        overflowX: 'auto',
        alignItems: 'center',
      }}
    >
      <Button
        size="small"
        color="inherit"
        onClick={event => setSortAnchor(event.currentTarget)}
        sx={{
          flexShrink: 0,
          height: 30,
          fontSize: '0.8125rem',
          textTransform: 'none',
          bgcolor: 'action.hover',
          borderRadius: 1.5,
          px: 1.25,
        }}
      >
        排序：{SORT_LABELS[sort]} {direction === 'asc' ? '↑' : '↓'}
      </Button>

      <Menu
        open={Boolean(sortAnchor)}
        anchorEl={sortAnchor}
        onClose={() => setSortAnchor(null)}
      >
        {sortColumns.map(column => (
          <MenuItem
            key={column}
            selected={sort === column}
            onClick={() => {
              onSortChange(column)
              setSortAnchor(null)
            }}
          >
            {SORT_LABELS[column]}{sort === column ? (direction === 'asc' ? ' ↑' : ' ↓') : ''}
          </MenuItem>
        ))}
      </Menu>

      {isLoggedIn && (
        <Button
          size="small"
          color={colourFilterActive ? 'primary' : 'inherit'}
          onClick={event => onOpenFilter('colour', event.currentTarget)}
          sx={{
            flexShrink: 0,
            height: 30,
            fontSize: '0.8125rem',
            textTransform: 'none',
            borderRadius: 1.5,
            px: 1.25,
            bgcolor: colourFilterActive ? 'action.selected' : 'action.hover',
            fontWeight: colourFilterActive ? 700 : 500,
          }}
        >
          颜色
        </Button>
      )}

      <Button
        size="small"
        color={locationFilterActive ? 'primary' : 'inherit'}
        onClick={event => onOpenFilter('location', event.currentTarget)}
        sx={{
          flexShrink: 0,
          height: 30,
          fontSize: '0.8125rem',
          textTransform: 'none',
          borderRadius: 1.5,
          px: 1.25,
          bgcolor: locationFilterActive ? 'action.selected' : 'action.hover',
          fontWeight: locationFilterActive ? 700 : 500,
        }}
      >
        位置
      </Button>

      <Button
        size="small"
        color={genreFilterActive ? 'primary' : 'inherit'}
        onClick={event => onOpenFilter('genre', event.currentTarget)}
        sx={{
          flexShrink: 0,
          height: 30,
          fontSize: '0.8125rem',
          textTransform: 'none',
          borderRadius: 1.5,
          px: 1.25,
          bgcolor: genreFilterActive ? 'action.selected' : 'action.hover',
          fontWeight: genreFilterActive ? 700 : 500,
        }}
      >
        类别
      </Button>
    </Stack>
  )
}
