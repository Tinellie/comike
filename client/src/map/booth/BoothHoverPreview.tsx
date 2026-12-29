import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import type { Ref } from 'react'
import { Box, Paper, Typography } from '@mui/material'
import { BoothImages } from '../../booths/BoothMedia'
import LocationText from '../../locations/LocationText'
import { useLocationSettings } from '../../locations/context'
import type { MapBoothLocation } from '../../booths/api'
import type { MapBoothHit } from '../ComiketMapLayer'
import { mapSurfaceSx } from '../ui/tokens'

export interface BoothHoverHandle {
  move: (x: number, y: number) => void
}

interface Props {
  hit: MapBoothHit | null
  colour?: string
  initialPosition?: { x: number; y: number }
  zIndexOffset?: number
  load: (hit: MapBoothHit) => Promise<MapBoothLocation>
  ref?: Ref<BoothHoverHandle>
}

export default function BoothHoverPreview({ hit, colour, initialPosition, zIndexOffset = 0, load, ref }: Props) {
  const { annotateKana } = useLocationSettings()
  const pointer = useRef(initialPosition ?? { x: 0, y: 0 })
  const boxRef = useRef<HTMLDivElement | null>(null)
  const [result, setResult] = useState<{
    hit: MapBoothHit; load: Props['load']; data?: MapBoothLocation; error?: string
  } | null>(null)
  const current = result?.hit === hit && result?.load === load ? result : null
  const open = hit !== null && current !== null

  const reposition = useCallback(() => {
    const box = boxRef.current
    if (!box) return
    const { x, y } = pointer.current
    // Anchor bottom-center strictly above the booth; allowed to clip at map edges.
    box.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y - 14)}px, 0) translate(-50%, -100%)`
  }, [])

  useImperativeHandle(ref, () => ({
    move(x, y) {
      pointer.current = { x, y }
      reposition()
    },
  }), [reposition])

  useEffect(() => {
    if (!hit) return
    let active = true
    void load(hit).then(data => {
      if (active) setResult({ hit, load, data })
    }).catch((reason: unknown) => {
      if (!active) return
      console.error('Map hover preview failed:', reason)
      setResult({ hit, load, error: reason instanceof Error ? reason.message : '社团预览加载失败' })
    })
    return () => { active = false }
  }, [hit, load])

  useLayoutEffect(() => {
    if (open) {
      if (initialPosition && pointer.current.x === 0 && pointer.current.y === 0) {
        pointer.current = initialPosition
      }
      reposition()
    }
  }, [open, current, initialPosition, reposition])

  if (!open) return null

  return (
    <Box
      ref={boxRef}
      role="tooltip"
      aria-label="社团预览"
      sx={{
        position: 'absolute',
        top: 0,
        left: 0,
        zIndex: zIndexOffset,
        pointerEvents: 'none',
        willChange: 'transform',
      }}
    >
      <Paper
        elevation={0}
        sx={theme => ({
          ...mapSurfaceSx(theme),
          position: 'relative',
          width: 176,
          boxSizing: 'border-box',
          p: 1,
          borderRadius: 2.5,
          textAlign: 'center',
          ...(colour && { borderTop: `3px solid ${colour}` }),
          '&::after': {
            content: '""',
            position: 'absolute',
            bottom: -6,
            left: '50%',
            ml: '-6px',
            width: 12,
            height: 12,
            bgcolor: 'background.paper',
            borderRight: '1px solid',
            borderBottom: '1px solid',
            borderColor: 'divider',
            transform: 'rotate(45deg)',
          },
        })}
      >
        {current?.error && (
          <>
            <Typography variant="body2" color="error">{current.error}</Typography>
            <Typography variant="caption" color="text.secondary">移开鼠标后重新悬浮可重试</Typography>
          </>
        )}
        {current?.data && (
          <Box sx={{
            maxHeight: 'min(320px, 45vh)',
            overflow: 'clip',
            overflowClipMargin: annotateKana ? '0.55em' : '0px',
            borderRadius: 'inherit',
          }}>
            {current.data.circles.length ? current.data.circles.map(circle => (
              <Box key={circle.id} sx={{ '& + &': { mt: 1 } }}>
                <Typography variant="caption" color="text.secondary"><LocationText location={circle} /></Typography>
                <Typography variant="body2" sx={{ fontWeight: 700, overflowWrap: 'anywhere', mb: 0.5 }}>{circle.circle_name}</Typography>
                <Box sx={{ '& > div': { minHeight: 0 } }}>
                  <BoothImages booth={circle} />
                </Box>
              </Box>
            )) : <Typography variant="body2">此位置暂无社团记录</Typography>}
          </Box>
        )}
      </Paper>
    </Box>
  )
}
