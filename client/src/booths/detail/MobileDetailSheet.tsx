import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Box, Drawer } from '@mui/material'

const HALF_OFFSET_RATIO = 0.35
const INTERACTIVE_SELECTOR = 'a, button, input, textarea, select, [role="button"]'
const SNAP_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'

function viewportHeight(): number {
  return typeof window === 'undefined' ? 800 : (window.visualViewport?.height ?? window.innerHeight)
}

function radiusFor(offsetRatio: number): string {
  const t = Math.max(0, Math.min(1, offsetRatio / 0.12))
  const r = Math.round(16 * t)
  return `${r}px ${r}px 0 0`
}

export interface MobileDetailSheetProps {
  open: boolean
  onClose: () => void
  children: ReactNode
}

export default function MobileDetailSheet({ open, onClose, children }: MobileDetailSheetProps) {
  const [snap, setSnap] = useState<'half' | 'full'>('half')
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const [sheetEl, setSheetEl] = useState<HTMLDivElement | null>(null)

  const sheetElRef = useRef<HTMLDivElement | null>(null)
  const backdropElRef = useRef<HTMLDivElement | null>(null)
  const scrollElRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  const offsetRatioRef = useRef(HALF_OFFSET_RATIO)
  const closeTimerRef = useRef<number | null>(null)

  useEffect(() => {
    sheetElRef.current = sheetEl
  }, [sheetEl])

  useEffect(() => {
    scrollElRef.current = scrollEl
  }, [scrollEl])

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    }
  }, [])

  const dragState = useRef<{
    active: boolean
    mode: 'none' | 'sheet' | 'scroll'
    source: 'handle' | 'content'
    startX: number
    startY: number
    startOffset: number
    lastY: number
    lastTime: number
    vy: number
  }>({
    active: false,
    mode: 'none',
    source: 'content',
    startX: 0,
    startY: 0,
    startOffset: HALF_OFFSET_RATIO,
    lastY: 0,
    lastTime: 0,
    vy: 0,
  })

  const applyOffset = useCallback((nextRatio: number, animate: boolean, durationMs = 240) => {
    offsetRatioRef.current = nextRatio
    const el = sheetElRef.current
    if (el) {
      el.style.transition = animate
        ? `transform ${durationMs}ms ${SNAP_EASE}, border-radius ${durationMs}ms ${SNAP_EASE}`
        : 'none'
      el.style.transform = `translate3d(0, ${(nextRatio * 100).toFixed(3)}%, 0)`
      el.style.borderRadius = radiusFor(nextRatio)
    }
    const backdrop = backdropElRef.current
    if (backdrop) {
      const opacity = nextRatio <= HALF_OFFSET_RATIO
        ? 1
        : Math.max(0, 1 - (nextRatio - HALF_OFFSET_RATIO) / (1 - HALF_OFFSET_RATIO))
      backdrop.style.transition = animate ? `opacity ${durationMs}ms ${SNAP_EASE}` : 'none'
      backdrop.style.opacity = opacity.toFixed(3)
    }
  }, [])

  const startGesture = useCallback((source: 'handle' | 'content', clientX: number, clientY: number) => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    const now = performance.now()
    dragState.current = {
      active: true,
      mode: source === 'handle' ? 'sheet' : 'none',
      source,
      startX: clientX,
      startY: clientY,
      startOffset: offsetRatioRef.current,
      lastY: clientY,
      lastTime: now,
      vy: 0,
    }
  }, [])

  const moveDrag = useCallback((clientX: number, clientY: number, cancelEvent?: () => void) => {
    const state = dragState.current
    if (!state.active) return
    const now = performance.now()
    const dt = now - state.lastTime
    if (dt > 0) {
      state.vy = (clientY - state.lastY) / dt
    }
    state.lastY = clientY
    state.lastTime = now

    const dx = clientX - state.startX
    const dy = clientY - state.startY

    if (state.mode === 'none') {
      if (state.source === 'handle') {
        if (Math.abs(dy) < 3) return
        state.mode = 'sheet'
      } else {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
        if (Math.abs(dx) > Math.abs(dy)) {
          state.mode = 'scroll'
          return
        }
        const scrollTop = scrollElRef.current?.scrollTop ?? 0
        const expanding = dy < 0 && state.startOffset > 0.01
        const collapsing = dy > 0 && scrollTop <= 0
        if (expanding || collapsing) {
          state.mode = 'sheet'
        } else {
          state.mode = 'scroll'
          return
        }
      }
    }

    if (state.mode === 'sheet') {
      cancelEvent?.()
      const vh = viewportHeight()
      const next = Math.max(0, Math.min(1, state.startOffset + dy / vh))
      applyOffset(next, false)
    }
  }, [applyOffset])

  const finishDrag = useCallback(() => {
    const state = dragState.current
    if (!state.active) return
    const wasSheet = state.mode === 'sheet'
    const startOffset = state.startOffset
    const vy = state.vy
    state.active = false
    state.mode = 'none'
    if (!wasSheet) return

    const current = offsetRatioRef.current
    // Fast flick up or dragged near full screen
    if (vy < -0.45 || current <= 0.2) {
      applyOffset(0, true, 220)
      setSnap('full')
      return
    }
    // Dismiss: fast flick down from half, or dragged past 62% down
    if ((startOffset >= HALF_OFFSET_RATIO - 0.05 && vy > 0.4) || current >= 0.62) {
      applyOffset(1, true, 150)
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null
        onCloseRef.current()
      }, 150)
      return
    }
    // Snap back to half
    applyOffset(HALF_OFFSET_RATIO, true, 220)
    setSnap('half')
  }, [applyOffset])

  useEffect(() => {
    if (!scrollEl) return

    function onTouchStart(event: TouchEvent) {
      const touch = event.touches[0]
      if (!touch) return
      startGesture('content', touch.clientX, touch.clientY)
    }

    function onTouchMove(event: TouchEvent) {
      const touch = event.touches[0]
      if (!touch) return
      moveDrag(touch.clientX, touch.clientY, () => {
        if (event.cancelable) event.preventDefault()
      })
    }

    function onTouchEnd() {
      finishDrag()
    }

    function onMouseDown(event: MouseEvent) {
      if (event.button !== 0) return
      const target = event.target as HTMLElement | null
      if (target?.closest(INTERACTIVE_SELECTOR)) return
      startGesture('content', event.clientX, event.clientY)
    }

    function onMouseMove(event: MouseEvent) {
      if (!dragState.current.active || dragState.current.source !== 'content') return
      moveDrag(event.clientX, event.clientY, () => event.preventDefault())
    }

    function onMouseUp() {
      if (!dragState.current.active || dragState.current.source !== 'content') return
      finishDrag()
    }

    scrollEl.addEventListener('touchstart', onTouchStart, { passive: true })
    scrollEl.addEventListener('touchmove', onTouchMove, { passive: false })
    scrollEl.addEventListener('touchend', onTouchEnd, { passive: true })
    scrollEl.addEventListener('touchcancel', onTouchEnd, { passive: true })
    scrollEl.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      scrollEl.removeEventListener('touchstart', onTouchStart)
      scrollEl.removeEventListener('touchmove', onTouchMove)
      scrollEl.removeEventListener('touchend', onTouchEnd)
      scrollEl.removeEventListener('touchcancel', onTouchEnd)
      scrollEl.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }
  }, [scrollEl, startGesture, moveDrag, finishDrag])

  return (
    <Drawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      transitionDuration={{ enter: 220, exit: 120 }}
      slotProps={{
        backdrop: {
          ref: (el: HTMLDivElement | null) => { backdropElRef.current = el },
        },
        paper: {
          sx: {
            height: '100dvh',
            maxHeight: '100dvh',
            bgcolor: 'transparent',
            backgroundImage: 'none',
            boxShadow: 'none',
            overflow: 'hidden',
            pointerEvents: 'none',
          },
        },
      }}
    >
      <Box
        ref={setSheetEl}
        sx={{
          height: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          bgcolor: 'background.paper',
          boxShadow: 16,
          overflow: 'hidden',
          pointerEvents: 'auto',
          transform: `translate3d(0, ${HALF_OFFSET_RATIO * 100}%, 0)`,
          borderRadius: '16px 16px 0 0',
          willChange: 'transform',
        }}
      >
        {/* 顶部拖拽手柄 */}
        <Box
          aria-label="拖动调整详情高度"
          onPointerDown={event => {
            event.currentTarget.setPointerCapture(event.pointerId)
            startGesture('handle', event.clientX, event.clientY)
          }}
          onPointerMove={event => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
            moveDrag(event.clientX, event.clientY)
          }}
          onPointerUp={event => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
            event.currentTarget.releasePointerCapture(event.pointerId)
            finishDrag()
          }}
          onPointerCancel={event => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
            event.currentTarget.releasePointerCapture(event.pointerId)
            finishDrag()
          }}
          sx={{
            height: 28,
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            touchAction: 'none',
            cursor: 'ns-resize',
            userSelect: 'none',
          }}
        >
          <Box sx={{ width: 36, height: 4, borderRadius: 2, bgcolor: 'divider' }} />
        </Box>

        {/* 可滚动内容区 */}
        <Box
          ref={setScrollEl}
          sx={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            touchAction: snap === 'full' ? 'auto' : 'pan-x',
            overscrollBehavior: 'contain',
            WebkitOverflowScrolling: 'touch',
            pb: 'env(safe-area-inset-bottom)',
          }}
        >
          {children}
        </Box>
      </Box>
    </Drawer>
  )
}
