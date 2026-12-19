import { Box, IconButton, TableCell, TableRow, Tooltip, Typography } from '@mui/material'
import type { BoothListItem } from '../../api'
import { BoothImages, BoothLinks } from '../../BoothMedia'
import BoothTags from '../../BoothTags'
import { hallColor } from '../../../locations/hallColors'
import LocationText from '../../../locations/LocationText'

export interface BoothTableRowProps {
  booth: BoothListItem
  isLoggedIn: boolean
  genreText: (genre: string) => string
  onSelect: (booth: BoothListItem) => void
  onOpenEditor: (booth: BoothListItem, anchor: HTMLElement) => void
  onOpenContextMenu: (booth: BoothListItem, left: number, top: number) => void
}

export default function BoothTableRow({
  booth, isLoggedIn, genreText, onSelect, onOpenEditor, onOpenContextMenu,
}: BoothTableRowProps) {
  const locationColor = hallColor(booth.hall) ?? undefined

  return <TableRow
    hover
    tabIndex={0}
    aria-label={`查看 ${booth.circle_name} 详情`}
    onContextMenu={event => {
      if (!isLoggedIn) return
      event.preventDefault()
      onOpenContextMenu(booth, event.clientX, event.clientY)
    }}
    onClick={() => onSelect(booth)}
    onKeyDown={event => {
      if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault()
        onSelect(booth)
      }
    }}
    sx={{ cursor: 'pointer', '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}
  >
    {/* 列 1：颜色标记 */}
    <TableCell sx={{ alignItems: 'center' }}>
      {booth.colour && <Box
        role="img"
        aria-label={`颜色标记 ${booth.colour}`}
        sx={{ width: 20, height: 20, borderRadius: '50%', bgcolor: booth.colour }}
      />}
    </TableCell>

    {/* 列 2：贴边社团图片 */}
    <TableCell>
      <BoothImages booth={booth} />
    </TableCell>

    {/* 列 3：社团 / 作者 */}
    <TableCell>
      <Typography sx={{
        fontWeight: 700,
        overflowWrap: 'anywhere',
        display: '-webkit-box',
        WebkitLineClamp: 2,
        WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
      }}>
        {booth.circle_name}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{
        display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      }}>
        {booth.author_name || '—'}
      </Typography>
    </TableCell>

    {/* 列 4：位置与参展日期（按馆色着色） */}
    <TableCell>
      <Typography sx={{ fontWeight: 600, color: locationColor }}>
        <LocationText location={booth} />
      </Typography>
      <Typography variant="caption" color="text.secondary">{booth.dayLabel}</Typography>
    </TableCell>

    {/* 列 5：类别与标签 */}
    <TableCell>
      <Typography sx={{
        display: '-webkit-box',
        WebkitLineClamp: 2,
        WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
        overflowWrap: 'anywhere',
      }}>
        {booth.genre ? genreText(booth.genre) : '—'}
      </Typography>
      <BoothTags booth={booth} />
    </TableCell>

    {/* 列 6：Memo 备注 */}
    <TableCell>
      <Typography variant="body2" sx={{
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
        display: '-webkit-box',
        WebkitLineClamp: 3,
        WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
        color: booth.memo?.trim() ? 'text.primary' : 'text.disabled',
      }}>
        {booth.memo?.trim() ? booth.memo : '—'}
      </Typography>
    </TableCell>

    {/* 列 7：社交链接与品书角标 */}
    <TableCell>
      <BoothLinks booth={booth} />
    </TableCell>

    {/* 列 8：操作菜单 */}
    <TableCell sx={{ alignItems: 'center' }}>
      <Tooltip title={isLoggedIn ? '编辑收藏和备注' : '请先登录'}>
        <span>
          <IconButton
            size="small"
            disabled={!isLoggedIn}
            aria-label={`${booth.circle_name} 操作`}
            onClick={event => { event.stopPropagation(); onOpenEditor(booth, event.currentTarget) }}
            onKeyDown={event => event.stopPropagation()}
          >
            ⋯
          </IconButton>
        </span>
      </Tooltip>
    </TableCell>
  </TableRow>
}
