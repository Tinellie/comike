import { Box, IconButton, Link, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material'
import type { CorporateBoothSummary } from '../../corporateApi'
import type { SortDirection } from '../types'
import BaseBoothTable from './BaseBoothTable'
import HeaderCell from './HeaderCell'

export type CorporateBoothSortColumn = 'colour' | 'name' | 'number'

export interface CorporateBoothListItem extends CorporateBoothSummary {
  colour: string | null
  memo: string
}

// Match BoothTable grid column widths exactly to prevent CLS when toggling modes.
const TABLE_GRID_COLUMNS = '48px 220px minmax(180px, 1.15fr) 132px minmax(185px, 1fr) minmax(180px, 1.2fr) 136px 44px'

function boothZoneLabel(boothNumber: string): string {
  const num = Number.parseInt(boothNumber, 10)
  if (Number.isFinite(num) && num >= 2000) return '南 3・4'
  if (Number.isFinite(num) && num >= 1000) return '西 3・4'
  return '南 3 周辺'
}

export interface CorporateBoothTableProps {
  items: CorporateBoothListItem[]
  loading: boolean
  error: string | null
  isLoggedIn: boolean
  sort: CorporateBoothSortColumn
  direction: SortDirection
  onSortChange: (column: CorporateBoothSortColumn) => void
  onSelectBooth: (booth: CorporateBoothListItem) => void
  onOpenContextMenu: (booth: CorporateBoothListItem, left: number, top: number) => void
}

export default function CorporateBoothTable({
  items,
  loading,
  error,
  isLoggedIn,
  sort,
  direction,
  onSortChange,
  onSelectBooth,
  onOpenContextMenu,
}: CorporateBoothTableProps) {
  return (
    <BaseBoothTable
      ariaLabel="企业摊位列表"
      gridColumns={TABLE_GRID_COLUMNS}
      minWidth={1120}
      minRowHeight={112}
      stickyHeader
      tableSx={{
        '& td:nth-of-type(2)': { p: 0 },
      }}
      empty={!loading && !error && !items.length}
      emptyMessage="没有符合条件的企业摊位"
      head={
        <TableHead>
          <TableRow>
            <HeaderCell
              ariaLabel="颜色标记"
              align="center"
              sortActive={isLoggedIn && sort === 'colour'}
              sortDirection={direction}
              sortTooltip="按颜色排序"
              onSort={isLoggedIn ? () => onSortChange('colour') : undefined}
            />
            <HeaderCell label="图片" align="center" />
            <HeaderCell
              label="企业名"
              sortActive={sort === 'name'}
              sortDirection={direction}
              sortTooltip="按企业名排序"
              onSort={() => onSortChange('name')}
            />
            <HeaderCell
              label="番号"
              sortActive={sort === 'number'}
              sortDirection={direction}
              sortTooltip="按番号排序"
              onSort={() => onSortChange('number')}
            />
            <HeaderCell label="出展内容" />
            <HeaderCell label="Memo" />
            <HeaderCell label="官网" />
            <HeaderCell label="⋯" ariaLabel="操作" align="center" />
          </TableRow>
        </TableHead>
      }
    >
      {items.map(booth => (
        <TableRow
          key={booth.id}
          hover
          tabIndex={0}
          aria-label={`查看 ${booth.booth_name} 详情`}
          onContextMenu={event => {
            if (!isLoggedIn) return
            event.preventDefault()
            onOpenContextMenu(booth, event.clientX, event.clientY)
          }}
          onClick={() => onSelectBooth(booth)}
          onKeyDown={event => {
            if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault()
              onSelectBooth(booth)
            }
          }}
          sx={{
            cursor: 'pointer',
            '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
          }}
        >
          {/* 列 1：颜色标记 */}
          <TableCell sx={{ alignItems: 'center' }}>
            {booth.colour && (
              <Box
                role="img"
                aria-label={`颜色标记 ${booth.colour}`}
                sx={{ width: 20, height: 20, borderRadius: '50%', bgcolor: booth.colour }}
              />
            )}
          </TableCell>

          {/* 列 2：企业图片 */}
          <TableCell sx={{ alignItems: 'center', justifyContent: 'center', bgcolor: booth.image ? '#f8fafc' : undefined }}>
            {booth.image ? (
              <Box
                component="img"
                src={`/api/corporate-booths/images/${booth.image}`}
                alt={booth.booth_name}
                loading="lazy"
                sx={{ width: '100%', height: 108, objectFit: 'contain', display: 'block' }}
              />
            ) : (
              <Typography variant="caption" color="text.disabled">无图</Typography>
            )}
          </TableCell>

          {/* 列 3：企业名 / ID */}
          <TableCell>
            <Typography
              sx={{
                fontWeight: 700,
                overflowWrap: 'anywhere',
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {booth.booth_name}
            </Typography>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            >
              ID: {booth.id}
            </Typography>
          </TableCell>

          {/* 列 4：番号 / 展馆区 */}
          <TableCell>
            <Typography sx={{ fontWeight: 600 }}>{booth.booth_number}</Typography>
            <Typography variant="caption" color="text.secondary">{boothZoneLabel(booth.booth_number)}</Typography>
          </TableCell>

          {/* 列 5：出展内容 */}
          <TableCell>
            <Typography
              variant="body2"
              sx={{
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
                display: '-webkit-box',
                WebkitLineClamp: 3,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                color: booth.description?.trim() ? 'text.primary' : 'text.disabled',
              }}
            >
              {booth.description?.trim() ? booth.description : '—'}
            </Typography>
          </TableCell>

          {/* 列 6：Memo 备注 */}
          <TableCell>
            <Typography
              variant="body2"
              sx={{
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
                display: '-webkit-box',
                WebkitLineClamp: 3,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                color: booth.memo.trim() ? 'text.primary' : 'text.disabled',
              }}
            >
              {booth.memo.trim() ? booth.memo : '—'}
            </Typography>
          </TableCell>

          {/* 列 7：公式网站 & 原页面 */}
          <TableCell>
            {booth.official_url ? (
              <Link
                href={booth.official_url}
                target="_blank"
                rel="noopener noreferrer"
                underline="hover"
                variant="body2"
                onClick={event => event.stopPropagation()}
                sx={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                公式网站
              </Link>
            ) : (
              <Typography variant="body2" color="text.disabled">—</Typography>
            )}
            <Link
              href={booth.source_url}
              target="_blank"
              rel="noopener noreferrer"
              underline="hover"
              variant="caption"
              color="text.secondary"
              onClick={event => event.stopPropagation()}
              sx={{ mt: 0.5, display: 'block' }}
            >
              Web Catalog
            </Link>
          </TableCell>

          {/* 列 8：操作菜单 */}
          <TableCell sx={{ alignItems: 'center' }}>
            <Tooltip title={isLoggedIn ? '编辑收藏和备注' : '请先登录'}>
              <span>
                <IconButton
                  size="small"
                  disabled={!isLoggedIn}
                  aria-label={`${booth.booth_name} 操作`}
                  onClick={event => { event.stopPropagation(); onSelectBooth(booth) }}
                  onKeyDown={event => event.stopPropagation()}
                >
                  ⋯
                </IconButton>
              </span>
            </Tooltip>
          </TableCell>
        </TableRow>
      ))}
    </BaseBoothTable>
  )
}
