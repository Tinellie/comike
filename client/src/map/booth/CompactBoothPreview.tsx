import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import type { Ref } from 'react'
import { alpha, Box, Paper, Typography } from '@mui/material'
import type { MapBoothLocation } from '../../booths/api'
import LocationText from '../../locations/LocationText'
import type { PlanBoothItem } from '../../plans/api'
import { budgetTierColor, formatYen } from '../../plans/budget'
import type { MapBoothHit, RouteListBooth } from '../ComiketMapLayer'
import { mapSurfaceSx } from '../ui/tokens'
import type { BoothHoverHandle } from './BoothHoverPreview'

interface Props {
  stop: RouteListBooth
  planItem: PlanBoothItem | null
  initialPosition: { x: number; y: number }
  zIndexOffset: number
  load: (hit: MapBoothHit) => Promise<MapBoothLocation>
  onSelect: (hit: MapBoothHit, suffix?: RouteListBooth['suffix']) => void
  ref?: Ref<BoothHoverHandle>
}

export default function CompactBoothPreview({
  stop,
  planItem,
  initialPosition,
  zIndexOffset,
  load,
  onSelect,
  ref,
}: Props) {
  const pointer = useRef(initialPosition)
  const boxRef = useRef<HTMLDivElement | null>(null)
  const [fallback, setFallback] = useState<{ name: string | null; imageUrl: string | null }>({
    name: null,
    imageUrl: null,
  })

  const reposition = useCallback(() => {
    const box = boxRef.current
    if (!box) return
    const { x, y } = pointer.current
    box.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y - 10)}px, 0) translate(-50%, -100%)`
  }, [])

  useImperativeHandle(ref, () => ({
    move(x, y) {
      pointer.current = { x, y }
      reposition()
    },
  }), [reposition])

  useLayoutEffect(() => {
    reposition()
  }, [initialPosition, reposition])

  useEffect(() => {
    if (planItem) return
    let active = true
    void load(stop.hit).then(data => {
      if (!active) return
      const circle = data.circles.find(c => c.booth_suffix === stop.suffix) ?? data.circles[0]
      setFallback({
        name: circle?.circle_name ?? null,
        imageUrl: circle?.imageUrls[0] ?? null,
      })
    }).catch(() => {
      if (active) setFallback({ name: null, imageUrl: null })
    })
    return () => { active = false }
  }, [planItem, stop, load])

  const circleName = planItem?.circle_name ?? fallback.name
  const imageUrl = planItem?.imageUrls[0] ?? fallback.imageUrl
  const location = planItem ?? {
    hall: `${stop.hit.hallGroup} `,
    island_code: stop.hit.island,
    booth_number: stop.hit.number,
    booth_suffix: stop.suffix,
  }

  const tags: string[] = []
  if (planItem) {
    if (planItem.buy_new) tags.push('新')
    if (planItem.buy_old) tags.push(planItem.buy_old_count > 1 ? `既×${planItem.buy_old_count}` : '既')
    if (planItem.buy_set) tags.push('Set')
    if (planItem.buy_other) tags.push(planItem.buy_other_text.trim() ? `他:${planItem.buy_other_text.trim()}` : '他')
  }
  const hasBudget = Boolean(planItem?.budget && planItem.budget > 0)
  const isPurchased = Boolean(planItem?.enabled && planItem?.purchased)
  const isSkipped = Boolean(planItem && !planItem.enabled)

  return (
    <Box
      ref={boxRef}
      role="button"
      tabIndex={0}
      aria-label={`查看 ${circleName ?? stop.hit.number} 详情`}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation()
        onSelect(stop.hit, stop.suffix)
      }}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          event.stopPropagation()
          onSelect(stop.hit, stop.suffix)
        }
      }}
      sx={{
        position: 'absolute',
        top: 0,
        left: 0,
        zIndex: zIndexOffset,
        pointerEvents: 'auto',
        cursor: 'pointer',
        willChange: 'transform',
        opacity: isPurchased || isSkipped ? 0.65 : 1,
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', borderRadius: 1.5 },
      }}
    >
      <Paper
        elevation={0}
        sx={theme => ({
          ...mapSurfaceSx(theme),
          position: 'relative',
          minWidth: 100,
          maxWidth: 184,
          boxSizing: 'border-box',
          px: 0.75,
          py: 0.45,
          borderRadius: 1.5,
          textAlign: 'left',
          borderTop: `2.5px solid ${stop.colour}`,
          ...(isPurchased && {
            bgcolor: alpha(planItem?.purchasedByMe ? theme.palette.success.main : theme.palette.info.main, 0.16),
          }),
          '&:hover': {
            filter: 'brightness(0.97)',
          },
          '&::after': {
            content: '""',
            position: 'absolute',
            bottom: -5,
            left: '50%',
            ml: '-5px',
            width: 10,
            height: 10,
            bgcolor: 'background.paper',
            borderRight: '1px solid',
            borderBottom: '1px solid',
            borderColor: 'divider',
            transform: 'rotate(45deg)',
          },
        })}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          {imageUrl && (
            <Box
              component="img"
              src={imageUrl}
              alt=""
              loading="lazy"
              decoding="async"
              onError={event => {
                event.currentTarget.hidden = true
              }}
              sx={{
                width: 34,
                height: 46,
                borderRadius: 0.75,
                objectFit: 'cover',
                flexShrink: 0,
                display: 'block',
                bgcolor: 'action.hover',
              }}
            />
          )}
          <Box sx={{ flex: 1, minWidth: 0 }}>
            {/* Row 1: location + status */}
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.5, lineHeight: 1.15 }}>
              <Typography variant="caption" color="text.secondary" noWrap sx={{ fontSize: '0.625rem', lineHeight: 1.15 }}>
                <LocationText location={location} />
              </Typography>
              {(isPurchased || isSkipped) && (
                <Box
                  component="span"
                  sx={{
                    fontSize: '0.5625rem',
                    fontWeight: 700,
                    lineHeight: 1.1,
                    px: 0.35,
                    py: 0.1,
                    borderRadius: 0.5,
                    flexShrink: 0,
                    bgcolor: isPurchased ? 'success.main' : 'action.selected',
                    color: isPurchased ? 'success.contrastText' : 'text.secondary',
                  }}
                >
                  {isPurchased ? '已购' : '跳过'}
                </Box>
              )}
            </Box>

            {/* Row 2: circle name */}
            <Typography
              variant="body2"
              noWrap
              sx={{ fontWeight: 700, fontSize: '0.72rem', lineHeight: 1.25 }}
            >
              {circleName ?? '…'}
            </Typography>

            {/* Row 3: purchase tags & budget */}
            {(tags.length > 0 || hasBudget) && (
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.5, mt: 0.2 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flexWrap: 'nowrap', overflow: 'hidden', minWidth: 0 }}>
                  {tags.map(tag => (
                    <Box
                      key={tag}
                      component="span"
                      sx={{
                        fontSize: '0.5625rem',
                        fontWeight: 700,
                        lineHeight: 1.1,
                        px: 0.3,
                        py: 0.1,
                        borderRadius: 0.5,
                        bgcolor: 'primary.main',
                        color: 'primary.contrastText',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {tag}
                    </Box>
                  ))}
                </Box>
                {hasBudget && planItem && (
                  <Typography
                    component="span"
                    sx={{
                      fontSize: '0.625rem',
                      fontWeight: 700,
                      lineHeight: 1.1,
                      fontVariantNumeric: 'tabular-nums',
                      color: budgetTierColor(planItem.budget),
                      flexShrink: 0,
                      ml: 'auto',
                    }}
                  >
                    {formatYen(planItem.budget)}
                  </Typography>
                )}
              </Box>
            )}
          </Box>
        </Box>
      </Paper>
    </Box>
  )
}
