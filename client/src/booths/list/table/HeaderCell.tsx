import { Box, IconButton, SvgIcon, TableCell, TableSortLabel, Tooltip } from '@mui/material'
import type { SortDirection } from '../types'

function FilterIcon() {
  return (
    <SvgIcon sx={{ fontSize: 17 }} viewBox="0 0 24 24">
      <path d="M3 5h18v2H3zm4 6h10v2H7zm3 6h4v2h-4z" />
    </SvgIcon>
  )
}

export interface HeaderCellProps {
  label?: string
  ariaLabel?: string
  align?: 'left' | 'center' | 'right'
  sortActive?: boolean
  sortDirection?: SortDirection
  sortTooltip?: string
  onSort?: () => void
  filterActive?: boolean
  filterTooltip?: string
  onFilter?: (anchor: HTMLElement) => void
}

export default function HeaderCell({
  label,
  ariaLabel,
  align = 'left',
  sortActive = false,
  sortDirection = 'asc',
  sortTooltip,
  onSort,
  filterActive = false,
  filterTooltip,
  onFilter,
}: HeaderCellProps) {
  const justifyContent = align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start'

  const sortControl = onSort ? (
    <Tooltip title={sortTooltip ?? (label ? `按${label}排序` : '排序')}>
      <TableSortLabel
        aria-label={sortTooltip ?? (label ? `按${label}排序` : '排序')}
        active={sortActive}
        direction={sortActive ? sortDirection : 'asc'}
        onClick={onSort}
        sx={{
          fontWeight: sortActive ? 700 : 600,
          color: sortActive ? 'primary.main' : 'text.secondary',
          '&.Mui-active': { color: 'primary.main' },
          '&.Mui-active .MuiTableSortLabel-icon': { color: 'primary.main' },
          ...(!label && {
            width: 26,
            height: 26,
            justifyContent: 'center',
            '& .MuiTableSortLabel-icon': { opacity: sortActive ? 1 : 0.65, mx: 0 },
          }),
        }}
      >
        {label}
      </TableSortLabel>
    </Tooltip>
  ) : label ? (
    <Box component="span" sx={{ fontWeight: 600, color: 'text.secondary', fontSize: '0.8125rem' }}>
      {label}
    </Box>
  ) : null

  return (
    <TableCell
      aria-label={ariaLabel}
      sortDirection={sortActive ? sortDirection : false}
      sx={{ display: 'flex', alignItems: 'center', justifyContent, gap: 0.25 }}
    >
      {sortControl}
      {onFilter && (
        <Tooltip title={filterTooltip ?? `筛选${label ?? ''}`}>
          <IconButton
            size="small"
            aria-label={filterTooltip ?? `筛选${label ?? ''}`}
            color={filterActive ? 'primary' : 'default'}
            onClick={event => onFilter(event.currentTarget)}
            sx={{
              position: 'relative',
              width: 28,
              height: 28,
              p: 0.25,
              color: filterActive ? 'primary.main' : 'text.secondary',
              bgcolor: filterActive ? 'action.selected' : 'transparent',
              '&:hover': { bgcolor: filterActive ? 'action.selected' : 'action.hover' },
            }}
          >
            <FilterIcon />
            {filterActive && (
              <Box
                component="span"
                aria-hidden="true"
                sx={{
                  position: 'absolute',
                  top: 3,
                  right: 3,
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  bgcolor: 'primary.main',
                }}
              />
            )}
          </IconButton>
        </Tooltip>
      )}
    </TableCell>
  )
}
