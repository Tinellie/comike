import { useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import type { Ref } from 'react'
import { Box, Paper, Popper, Typography } from '@mui/material'
import type { Instance } from '@popperjs/core'
import type { CorporateBoothSummary } from '../../booths/corporateApi'
import type { MapCorporateBoothHit } from '../ComiketMapLayer'
import type { BoothHoverHandle } from './BoothHoverPreview'
import { mapSurfaceSx } from '../ui/tokens'

interface Props {
  hit: MapCorporateBoothHit | null
  booth: CorporateBoothSummary | null
  colour?: string
  ref: Ref<BoothHoverHandle>
}

export default function CorporateBoothHoverPreview({ hit, booth, colour, ref }: Props) {
  const pointer = useRef({ x: 0, y: 0 })
  const popper = useRef<Instance | null>(null)
  const anchor = useMemo(() => ({
    getBoundingClientRect: () => new DOMRect(pointer.current.x, pointer.current.y, 0, 0),
  }), [])

  useImperativeHandle(ref, () => ({
    move(x, y) {
      pointer.current = { x, y }
      void popper.current?.update()
    },
  }), [])

  useEffect(() => {
    void popper.current?.update()
  }, [hit, booth, colour])

  return (
    <Popper
      open={hit !== null}
      anchorEl={anchor}
      placement="top"
      popperRef={popper}
      aria-label="企业摊位预览"
      modifiers={[
        { name: 'offset', options: { offset: [0, 18] } },
        { name: 'flip', enabled: false },
        { name: 'preventOverflow', enabled: false },
      ]}
      sx={{ zIndex: theme => theme.zIndex.tooltip, pointerEvents: 'none' }}
    >
      <Paper
        elevation={0}
        sx={theme => ({
          ...mapSurfaceSx(theme),
          position: 'relative',
          width: 176,
          maxWidth: 'calc(100vw - 16px)',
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
        {hit && (
          <Box sx={{ maxHeight: 'min(320px, 45vh)', overflow: 'clip', borderRadius: 'inherit' }}>
            <Typography variant="caption" color="text.secondary">
              企業 · {booth?.booth_number ?? hit.label}
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 700, overflowWrap: 'anywhere', mb: booth?.image ? 0.5 : 0 }}>
              {booth?.booth_name ?? `企業ブース ${hit.label}`}
            </Typography>
            {booth?.image && (
              <Box
                component="img"
                src={`/api/corporate-booths/images/${booth.image}`}
                alt={booth.booth_name}
                sx={{
                  maxWidth: '100%',
                  maxHeight: 160,
                  objectFit: 'contain',
                  display: 'block',
                  mx: 'auto',
                }}
              />
            )}
          </Box>
        )}
      </Paper>
    </Popper>
  )
}
