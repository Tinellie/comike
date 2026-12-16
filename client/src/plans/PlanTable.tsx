import { useState } from 'react'
import { Box, Checkbox, IconButton, TableCell, TableHead, TableRow, Tooltip, Typography } from '@mui/material'
import BaseBoothTable from '../booths/list/table/BaseBoothTable'
import { BoothImages, BoothLinks } from '../booths/BoothMedia'
import LocationText from '../locations/LocationText'
import type { PlanBoothItem } from './api'
import { budgetTierColor, formatYen } from './budget'

const PLAN_GRID_COLUMNS = '48px 36px 96px 168px 104px 88px 124px minmax(150px, 1fr) 48px 36px'

export interface PlanTableProps {
  items: PlanBoothItem[]
  canEdit: boolean
  onSelectBooth: (item: PlanBoothItem) => void
  onToggleEnabled: (item: PlanBoothItem, enabled: boolean) => void
  onReorder: (fromIndex: number, toIndex: number) => void
  onOpenEditor: (item: PlanBoothItem, anchor: HTMLElement) => void
}

function PurchaseMarkers({ item }: { item: PlanBoothItem }) {
  const flags = [
    { key: 'new', label: '新', active: item.buy_new, title: '新刊' },
    { key: 'old', label: '既', active: item.buy_old, title: '既刊' },
    { key: 'set', label: 'Set', active: item.buy_set, title: 'Set' },
    { key: 'other', label: '他', active: item.buy_other, title: '其他' },
  ]
  return <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
    {flags.map(flag => (
      <Box
        key={flag.key}
        component="span"
        title={flag.title}
        aria-label={`${flag.title}：${flag.active ? '已选' : '未选'}`}
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          minWidth: 24,
          height: 20,
          px: 0.5,
          borderRadius: 0.75,
          fontSize: '0.72rem',
          fontWeight: flag.active ? 700 : 500,
          lineHeight: 1,
          bgcolor: flag.active ? 'primary.main' : 'action.hover',
          color: flag.active ? 'primary.contrastText' : 'text.disabled',
        }}
      >
        {flag.label}
      </Box>
    ))}
  </Box>
}

export default function PlanTable({
  items,
  canEdit,
  onSelectBooth,
  onToggleEnabled,
  onReorder,
  onOpenEditor,
}: PlanTableProps) {
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)

  function endDrag() {
    setDragging(null)
    setOver(null)
  }

  return <BaseBoothTable
    ariaLabel="Plan 路线清单"
    gridColumns={PLAN_GRID_COLUMNS}
    minWidth={900}
    minRowHeight={68}
    compact
    empty={!items.length}
    emptyMessage="Plan 暂无摊位"
    tableSx={{
      '& td:nth-of-type(1)': { p: 0, flexDirection: 'row', alignItems: 'stretch', justifyContent: 'flex-start' },
      '& td:nth-of-type(3)': { py: 0, px: 0.5 },
    }}
    head={<TableHead>
      <TableRow>
        <TableCell aria-label="排序与启用" />
        <TableCell align="center">#</TableCell>
        <TableCell align="center">图片</TableCell>
        <TableCell>社团 / 作者</TableCell>
        <TableCell>位置</TableCell>
        <TableCell align="right">金额</TableCell>
        <TableCell>购买项</TableCell>
        <TableCell>Memo</TableCell>
        <TableCell align="center">X</TableCell>
        <TableCell><span aria-label="操作">⋯</span></TableCell>
      </TableRow>
    </TableHead>}
  >
    {items.map((item, index) => (
      <TableRow
        key={item.id}
        hover
        tabIndex={0}
        aria-label={`查看 ${item.circle_name} 详情`}
        onClick={() => onSelectBooth(item)}
        onKeyDown={event => {
          if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault()
            onSelectBooth(item)
          }
        }}
        onDragOver={event => {
          if (!canEdit || dragging === null) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setOver(index)
        }}
        onDrop={event => {
          if (!canEdit || dragging === null) return
          event.preventDefault()
          if (dragging !== index) onReorder(dragging, index)
          endDrag()
        }}
        sx={{
          position: 'relative',
          cursor: 'pointer',
          opacity: dragging === index ? 0.35 : item.enabled ? 1 : 0.45,
          transition: 'opacity 120ms ease',
          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
          ...(over === index && dragging !== null && dragging !== index && {
            '&::after': {
              content: '""',
              position: 'absolute',
              insetInline: 0,
              height: 2,
              bgcolor: 'primary.main',
              pointerEvents: 'none',
              ...(dragging < index ? { bottom: 0 } : { top: 0 }),
            },
          }),
        }}
      >
        {/* 列 1：窄竖线颜色拖动手柄 + 启用勾选框 */}
        <TableCell onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
          <Tooltip title={canEdit ? '拖动调整路径顺序（或 Alt+上下键）' : ''}>
            <Box
              component="div"
              role={canEdit ? 'button' : undefined}
              tabIndex={canEdit ? 0 : -1}
              aria-label={canEdit ? `拖动调整 ${item.circle_name} 顺序` : undefined}
              draggable={canEdit}
              onDragStart={event => {
                if (!canEdit) return
                event.dataTransfer.setData('text/plain', item.id)
                event.dataTransfer.effectAllowed = 'move'
                setDragging(index)
              }}
              onDragEnd={endDrag}
              onKeyDown={event => {
                if (!canEdit || !event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
                const target = index + (event.key === 'ArrowUp' ? -1 : 1)
                event.preventDefault()
                if (target >= 0 && target < items.length) onReorder(index, target)
              }}
              sx={{
                width: 10,
                flexShrink: 0,
                bgcolor: item.colour || 'divider',
                cursor: canEdit ? 'grab' : 'default',
                touchAction: canEdit ? 'none' : 'auto',
                WebkitUserSelect: 'none',
                userSelect: 'none',
                '&:active': { cursor: canEdit ? 'grabbing' : 'default' },
              }}
            />
          </Tooltip>
          <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Checkbox
              size="small"
              checked={item.enabled}
              disabled={!canEdit}
              aria-label={`在路线中${item.enabled ? '隐藏' : '显示'} ${item.circle_name}`}
              onChange={(_, checked) => onToggleEnabled(item, checked)}
              sx={{ p: 0.5 }}
            />
          </Box>
        </TableCell>

        {/* 列 2：游览顺序 */}
        <TableCell sx={{ alignItems: 'center' }}>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
            {index + 1}
          </Typography>
        </TableCell>

        {/* 列 3：紧凑社团图 */}
        <TableCell>
          <BoothImages booth={item} compact />
        </TableCell>

        {/* 列 4：社团 / 作者 */}
        <TableCell>
          <Typography variant="body2" sx={{
            fontWeight: 700, overflowWrap: 'anywhere',
            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
          }}>
            {item.circle_name}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap>
            {item.author_name || '—'}
          </Typography>
        </TableCell>

        {/* 列 5：位置 */}
        <TableCell>
          <Typography variant="body2"><LocationText location={item} /></Typography>
        </TableCell>

        {/* 列 6：消费金额（按档位着色） */}
        <TableCell sx={{ alignItems: 'flex-end' }}>
          <Typography
            variant="body2"
            sx={{
              fontWeight: item.budget ? 700 : 400,
              fontVariantNumeric: 'tabular-nums',
              color: budgetTierColor(item.budget),
            }}
          >
            {formatYen(item.budget)}
          </Typography>
        </TableCell>

        {/* 列 7：四种购买物品紧凑标记 */}
        <TableCell>
          <PurchaseMarkers item={item} />
        </TableCell>

        {/* 列 8：Memo */}
        <TableCell>
          <Typography variant="body2" sx={{
            whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
          }}>
            {item.memo?.trim() ? item.memo : '—'}
          </Typography>
        </TableCell>

        {/* 列 9：仅保留 Twitter 链接 */}
        <TableCell sx={{ alignItems: 'center' }}>
          <BoothLinks booth={item} only={['twitter']} size={32} />
        </TableCell>

        {/* 列 10：编辑按钮 */}
        <TableCell sx={{ alignItems: 'center' }}>
          {canEdit && (
            <Tooltip title="编辑计划与备注">
              <IconButton
                size="small"
                aria-label={`编辑 ${item.circle_name}`}
                onClick={event => { event.stopPropagation(); onOpenEditor(item, event.currentTarget) }}
                onKeyDown={event => event.stopPropagation()}
              >
                ⋯
              </IconButton>
            </Tooltip>
          )}
        </TableCell>
      </TableRow>
    ))}
  </BaseBoothTable>
}
