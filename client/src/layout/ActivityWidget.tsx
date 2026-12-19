import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { Fab, Paper, SvgIcon, Tooltip } from '@mui/material'

const Activity = lazy(() => import('../pages/Activity'))

const MARGIN = 8
const DRAG_THRESHOLD = 5

function TerminalIcon() {
  return (
    <SvgIcon sx={{ fontSize: 22 }} viewBox="0 0 24 24">
      <path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 14H4V8h16v10zm-2-1h-6v-2h6v2zM7.5 17l-1.41-1.41L8.67 13l-2.59-2.59L7.5 9l4 4-4 4z" />
    </SvgIcon>
  )
}

function clampPosition(left: number, top: number, width: number, height: number) {
  return {
    left: Math.min(Math.max(MARGIN, left), Math.max(MARGIN, window.innerWidth - width - MARGIN)),
    top: Math.min(Math.max(MARGIN, top), Math.max(MARGIN, window.innerHeight - height - MARGIN)),
  }
}

export default function ActivityWidget() {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const fabRef = useRef<HTMLButtonElement | null>(null)
  const dragState = useRef<{
    pointerId: number
    startX: number
    startY: number
    originLeft: number
    originTop: number
    width: number
    height: number
    moved: boolean
  } | null>(null)
  const suppressClick = useRef(false)

  useEffect(() => {
    if (!pos) return
    function handleResize() {
      const rect = fabRef.current?.getBoundingClientRect()
      const width = rect?.width ?? 48
      const height = rect?.height ?? 48
      setPos(previous => previous ? clampPosition(previous.left, previous.top, width, height) : null)
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [pos])

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const rect = event.currentTarget.getBoundingClientRect()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragState.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originLeft: rect.left,
      originTop: rect.top,
      width: rect.width,
      height: rect.height,
      moved: false,
    }
    suppressClick.current = false
  }

  function handlePointerMove(event: PointerEvent<HTMLButtonElement>) {
    const state = dragState.current
    if (!state || state.pointerId !== event.pointerId) return
    const dx = event.clientX - state.startX
    const dy = event.clientY - state.startY
    if (!state.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
    if (!state.moved) {
      state.moved = true
      setDragging(true)
    }
    setPos(clampPosition(state.originLeft + dx, state.originTop + dy, state.width, state.height))
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    const state = dragState.current
    if (!state || state.pointerId !== event.pointerId) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    if (state.moved) suppressClick.current = true
    dragState.current = null
    setDragging(false)
  }

  return <>
    {open && (
      <Paper
        elevation={6}
        id="activity-log-panel"
        sx={{
          position: 'fixed',
          right: 16,
          bottom: { xs: 'calc(76px + env(safe-area-inset-bottom))', md: 76 },
          width: 'min(720px, calc(100vw - 32px))',
          maxHeight: 'calc(100dvh - 104px)',
          overflow: 'auto',
          borderRadius: 3,
          zIndex: theme => theme.zIndex.drawer + 1,
        }}
      >
        <Suspense fallback={null}>
          <Activity />
        </Suspense>
      </Paper>
    )}

    <Tooltip
      title={open ? '收起日志' : '日志'}
      placement="left"
      disableInteractive
      open={dragging ? false : undefined}
    >
      <Fab
        ref={fabRef}
        size="medium"
        aria-label={open ? '收回日志' : '展开日志'}
        aria-expanded={open}
        aria-controls={open ? 'activity-log-panel' : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={() => {
          if (suppressClick.current) {
            suppressClick.current = false
            return
          }
          setOpen(value => !value)
        }}
        sx={{
          position: 'fixed',
          ...(pos
            ? { left: pos.left, top: pos.top }
            : { right: 16, bottom: { xs: 'calc(72px + env(safe-area-inset-bottom))', md: 16 } }),
          zIndex: theme => theme.zIndex.drawer + 2,
          bgcolor: '#6d28d9',
          color: '#ffffff',
          cursor: dragging ? 'grabbing' : 'grab',
          touchAction: 'none',
          '&:hover': { bgcolor: '#5b21b6' },
        }}
      >
        <TerminalIcon />
      </Fab>
    </Tooltip>
  </>
}
