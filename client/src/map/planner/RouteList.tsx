import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { alpha, Alert, Box, IconButton, LinearProgress, Typography, useMediaQuery } from '@mui/material'
import { locationLabel } from '../../booths/api'
import { hallColor } from '../../locations/hallColors'
import LocationText from '../../locations/LocationText'
import type { BoothDetail, MapBoothLocation } from '../../booths/api'
import type { PlanBoothItem, PlanItemPatch } from '../../plans/api'
import InlineBudgetCell from '../../plans/InlineBudgetCell'
import PurchaseMarkers from '../../plans/PurchaseMarkers'
import type { MapBoothHit, RouteListBooth, RouteListStop } from '../ComiketMapLayer'
import { mapAlertSx } from '../ui/tokens'
import { savedStopKey } from './savedRoute'

interface Props {
  stops: RouteListStop[]
  load: (hit: MapBoothHit) => Promise<MapBoothLocation>
  onInspect: (stop: RouteListStop | null) => void
  onFocusStop?: (stop: RouteListStop) => void
  onContextMenu: (event: MouseEvent, stop: RouteListBooth) => void
  onSelect: (stop: RouteListBooth) => void
  onReorder: (from: number, to: number) => void
  onRemoveWaypoint: (index: number) => void
  onRemoveBooth?: (index: number) => void
  planItemByStopKey?: ReadonlyMap<string, PlanBoothItem>
  canEditPlan?: boolean
  onUpdatePlanItem?: (item: PlanBoothItem, patch: PlanItemPatch) => void
  onOpenPlanEditor?: (item: PlanBoothItem, anchor: HTMLElement) => void
  error: string | null
  hoveredStopId?: string
  selectedStopId?: string
}

function findPlanItem(stop: RouteListBooth, map?: ReadonlyMap<string, PlanBoothItem>): PlanBoothItem | null {
  if (!map) return null
  const exact = map.get(savedStopKey({ ...stop.hit, suffix: stop.suffix }))
  if (exact) return exact
  if (stop.suffix === 'ab') {
    const a = map.get(savedStopKey({ ...stop.hit, suffix: 'a' }))
    if (a) return a
    const b = map.get(savedStopKey({ ...stop.hit, suffix: 'b' }))
    if (b) return b
  }
  return null
}

function StopDetails({
  stop,
  load,
  planItem,
  canEditPlan = false,
  onUpdatePlanItem,
  onOpenPlanEditor,
}: Pick<Props, 'load' | 'canEditPlan' | 'onUpdatePlanItem' | 'onOpenPlanEditor'> & {
  stop: RouteListBooth
  planItem: PlanBoothItem | null
}) {
  const [detail, setDetail] = useState<{ circle?: BoothDetail; failed?: boolean } | null>(null)
  useEffect(() => {
    if (planItem) return
    let active = true
    void load(stop.hit).then(({ circles }) => {
      if (active) setDetail({ circle: circles.find(circle => circle.booth_suffix === stop.suffix) ?? circles[0] })
    }).catch((reason: unknown) => {
      if (!active) return
      console.error('Map route stop loading failed:', reason)
      setDetail({ failed: true })
    })
    return () => { active = false }
  }, [stop, load, planItem])
  const circle = planItem ?? detail?.circle
  const { hallGroup, island, number } = stop.hit
  const location = circle ?? { hall: `${hallGroup} `, island_code: island, booth_number: number, booth_suffix: stop.suffix }
  const label = locationLabel(location)
  const locationColor = hallColor(location.hall) ?? undefined
  const isPurchased = Boolean(planItem?.enabled && planItem.purchased)
  const isSkipped = Boolean(planItem && !planItem.enabled)
  const editable = Boolean(planItem && canEditPlan && onUpdatePlanItem)
  return <>
    <Box sx={{
      width: 42, height: 58, flexShrink: 0, borderRadius: 0.75, overflow: 'hidden', bgcolor: 'action.hover',
      '@media (max-width: 430px)': { width: 36, height: 50 },
    }}>
      {circle?.imageUrls[0] && (
        <Box component="img" src={circle.imageUrls[0]} alt="" loading="lazy"
          decoding="async" draggable={false} onError={event => { event.currentTarget.hidden = true }}
          sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      )}
    </Box>
    <Box sx={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 0.2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.375, minWidth: 0 }}>
        <Typography noWrap variant="caption" component="div" title={label}
          sx={{ fontWeight: 600, fontSize: '0.72rem', lineHeight: 1.2, color: locationColor ?? 'text.secondary', overflowX: 'clip', overflowY: 'visible' }}>
          <LocationText location={location} />
        </Typography>
        {planItem && (
          <Box
            onClick={event => event.stopPropagation()}
            onKeyDown={event => event.stopPropagation()}
            sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.125, flexShrink: 0 }}
          >
            <InlineBudgetCell
              budget={planItem.budget}
              canEdit={editable}
              align="right"
              onSave={budget => onUpdatePlanItem?.(planItem, { budget })}
            />
            {editable && onOpenPlanEditor && (
              <IconButton
                size="small"
                aria-label={`编辑 ${planItem.circle_name}`}
                onClick={event => { event.stopPropagation(); onOpenPlanEditor(planItem, event.currentTarget) }}
                sx={{ p: 0.125, lineHeight: 1 }}
              >
                ⋯
              </IconButton>
            )}
          </Box>
        )}
      </Box>
      <Typography component="div" noWrap variant="body2" title={circle?.circle_name}
        sx={{ fontWeight: 700, fontSize: '0.8125rem', lineHeight: 1.25 }}>
        {circle?.circle_name ?? (detail?.failed ? '加载失败' : detail ? '无社团记录' : <LinearProgress aria-label="加载社团" />)}
        {circle?.author_name && (
          <Typography component="span" variant="caption" color="text.secondary"
            sx={{ fontWeight: 400, ml: 0.5, fontSize: '0.7rem' }}>
            {circle.author_name}
          </Typography>
        )}
      </Typography>
      {planItem ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
          <PurchaseMarkers
            item={planItem}
            interactive={editable}
            onToggle={field => onUpdatePlanItem?.(planItem, { [field]: !planItem[field] })}
          />
          {(isPurchased || isSkipped) && (
            <Box
              component="span"
              sx={{
                ml: 'auto',
                px: 0.4,
                py: 0.1,
                borderRadius: 0.5,
                fontSize: '0.625rem',
                fontWeight: 700,
                lineHeight: 1.2,
                flexShrink: 0,
                bgcolor: isPurchased ? 'success.main' : 'action.selected',
                color: isPurchased ? 'success.contrastText' : 'text.secondary',
              }}
            >
              {isPurchased ? '已购' : '跳过'}
            </Box>
          )}
        </Box>
      ) : (
        <Typography noWrap variant="caption" component="div" color="text.secondary" title={circle?.author_name ?? undefined}>
          {circle?.author_name || '—'}
        </Typography>
      )}
    </Box>
  </>
}

export default function RouteList({
  stops, load, onInspect, onFocusStop, onContextMenu, onSelect, onReorder, onRemoveWaypoint, onRemoveBooth,
  planItemByStopKey, canEditPlan, onUpdatePlanItem, onOpenPlanEditor, error, hoveredStopId, selectedStopId,
}: Props) {
  const mobile = useMediaQuery('(max-width: 700px)')
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const panel = useRef<HTMLElement>(null)
  const inspectTimer = useRef<number | undefined>(undefined)
  const longPressTimer = useRef<number | undefined>(undefined)
  const longPressStart = useRef<{ x: number; y: number } | null>(null)
  const longPressed = useRef(false)
  useEffect(() => () => {
    window.clearTimeout(inspectTimer.current)
    window.clearTimeout(longPressTimer.current)
  }, [stops])

  useEffect(() => {
    const container = panel.current
    const row = container?.querySelector('[data-map-hovered]')
    if (!container || !row || !hoveredStopId || dragging !== null) return
    const bounds = container.getBoundingClientRect()
    const item = row.getBoundingClientRect()
    const top = bounds.top + container.clientTop
    const bottom = top + container.clientHeight
    if (item.top < top) container.scrollTop += item.top - top
    else if (item.bottom > bottom) container.scrollTop += item.bottom - bottom
  }, [hoveredStopId, dragging, stops])

  function cancelInspect() {
    window.clearTimeout(inspectTimer.current)
    onInspect(null)
  }

  function cancelLongPress() {
    window.clearTimeout(longPressTimer.current)
    longPressStart.current = null
  }

  function endDrag() {
    setDragging(null)
    setOver(null)
  }

  return (
    <Box component="section" ref={panel} aria-label="路径列表" sx={{
      minWidth: 0,
      mr: -1,
      pr: 0.25,
      maxHeight: 'calc(100dvh - 220px)',
      overflow: 'auto',
      '@supports not selector(::-webkit-scrollbar)': {
        scrollbarWidth: 'thin',
        scrollbarColor: 'rgba(0, 0, 0, 0.14) transparent',
      },
      '&::-webkit-scrollbar': { width: 3, height: 3 },
      '&::-webkit-scrollbar-button': { display: 'none', width: 0, height: 0 },
      '&::-webkit-scrollbar-track': { background: 'transparent' },
      '&::-webkit-scrollbar-thumb': { backgroundColor: 'rgba(0, 0, 0, 0.12)', borderRadius: 2 },
      '&:hover::-webkit-scrollbar-thumb': { backgroundColor: 'rgba(0, 0, 0, 0.26)' },
      '@media (max-width: 700px)': { maxHeight: '100%', mr: 0, pr: 0 },
    }}>
      {error && <Alert severity="warning" sx={mapAlertSx}>{error}</Alert>}
      <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
        {stops.map((stop, index) => {
          const planItem = stop.kind === 'booth' ? findPlanItem(stop, planItemByStopKey) : null
          const isPurchased = Boolean(planItem?.enabled && planItem.purchased)
          const isSkipped = Boolean(planItem && !planItem.enabled)
          return (
          <Box
            component="li"
            key={stop.id}
            draggable={!mobile}
            tabIndex={stop.kind === 'waypoint' ? 0 : -1}
            data-map-hovered={hoveredStopId === stop.id ? '' : undefined}
            onPointerDown={event => {
              if ((!mobile && event.pointerType !== 'touch') || stop.kind !== 'booth') return
              longPressed.current = false
              longPressStart.current = { x: event.clientX, y: event.clientY }
              window.clearTimeout(longPressTimer.current)
              longPressTimer.current = window.setTimeout(() => {
                longPressed.current = true
                navigator.vibrate?.(15)
                onFocusStop?.(stop)
              }, 450)
            }}
            onPointerMove={event => {
              const start = longPressStart.current
              if (!start) return
              if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) {
                cancelLongPress()
              }
            }}
            onPointerUp={cancelLongPress}
            onPointerCancel={cancelLongPress}
            onClick={() => {
              if (longPressed.current) {
                longPressed.current = false
                return
              }
              if (stop.kind === 'booth') { cancelInspect(); onSelect(stop) }
            }}
            onMouseEnter={() => {
              if (mobile) return
              window.clearTimeout(inspectTimer.current)
              if (dragging !== null) return
              if (stop.kind === 'waypoint') onInspect(stop)
              else inspectTimer.current = window.setTimeout(() => onInspect(stop), 100)
            }}
            onMouseLeave={() => { if (!mobile) cancelInspect() }}
            onFocus={event => { if (event.target instanceof HTMLElement && event.target.matches(':focus-visible')) onInspect(stop) }}
            onBlur={cancelInspect}
            onContextMenu={event => {
              if (mobile) {
                event.preventDefault()
                return
              }
              cancelInspect()
              if (stop.kind === 'booth') onContextMenu(event, stop)
            }}
            onDragStart={event => {
              event.dataTransfer.setData('text/plain', stop.id)
              event.dataTransfer.effectAllowed = 'move'
              cancelInspect()
              setDragging(index)
            }}
            onDragEnd={endDrag}
            onDragOver={event => {
              if (dragging === null) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              setOver(index)
            }}
            onDrop={event => {
              if (dragging === null) return
              event.preventDefault()
              if (dragging !== index) onReorder(dragging, index)
              endDrag()
            }}
            onKeyDown={event => {
              if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
              const to = index + (event.key === 'ArrowUp' ? -1 : 1)
              event.preventDefault()
              if (to >= 0 && to < stops.length) onReorder(index, to)
            }}
            sx={theme => ({
              position: 'relative', display: 'flex', alignItems: 'center', gap: 0.5, cursor: 'grab',
              pr: 0.25, py: 0,
              borderRadius: 1,
              opacity: dragging === index ? 0.45 : (isPurchased || isSkipped ? 0.55 : 1),
              transition: 'background-color 120ms ease, opacity 120ms ease',
              ...(isPurchased && {
                bgcolor: alpha(planItem?.purchasedByMe ? theme.palette.success.main : theme.palette.info.main, 0.16),
              }),
              '&:hover, &:focus-visible, &:has(:focus-visible)': { bgcolor: 'action.hover' },
              ...((hoveredStopId === stop.id || selectedStopId === stop.id) && { bgcolor: 'action.selected' }),
              ...(over === index && dragging !== null && dragging !== index && {
                '&::after': {
                  content: '""', position: 'absolute', insetInline: 0, height: 2, borderRadius: 1,
                  bgcolor: 'primary.main',
                  ...(dragging < index ? { bottom: -1 } : { top: -1 }),
                },
              }),
            })}
          >
            <Box
              aria-hidden="true"
              sx={{
                width: 5,
                alignSelf: 'stretch',
                flexShrink: 0,
                bgcolor: stop.kind === 'booth' ? stop.colour : 'primary.main',
              }}
            />
            {stop.kind === 'booth' ? (
              <>
                <Box
                  sx={{
                    display: 'flex', alignItems: 'center', gap: 0.5, flex: 1, minWidth: 0, p: 0, py: 0.3,
                    textAlign: 'left', cursor: 'pointer',
                  }}>
                  <StopDetails
                    stop={stop}
                    load={load}
                    planItem={planItem}
                    canEditPlan={canEditPlan}
                    onUpdatePlanItem={onUpdatePlanItem}
                    onOpenPlanEditor={onOpenPlanEditor}
                  />
                </Box>
                {onRemoveBooth && (
                  <IconButton
                    size="small"
                    aria-label="从当前路线移除"
                    title="从当前路线移除"
                    onClick={event => {
                      event.stopPropagation()
                      cancelInspect()
                      onRemoveBooth(index)
                    }}
                    onKeyDown={event => event.stopPropagation()}
                    sx={{
                      flexShrink: 0,
                      p: 0.25,
                      fontSize: '0.95rem',
                      opacity: 0.45,
                      '&:hover, &:focus-visible': { opacity: 1 },
                    }}
                  >
                    ×
                  </IconButton>
                )}
              </>
            ) : (
              <IconButton size="small" aria-label="删除途经点" sx={{ ml: 'auto' }}
                onClick={() => { cancelInspect(); onRemoveWaypoint(index) }}>
                ×
              </IconButton>
            )}
          </Box>
          )
        })}
      </Box>
    </Box>
  )
}
