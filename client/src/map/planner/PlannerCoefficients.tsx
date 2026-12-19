import { useState } from 'react'
import { Alert, Box, Button, LinearProgress, TextField } from '@mui/material'
import { invalidCoefficient } from './usePlannerColours'
import type { usePlannerColours } from './usePlannerColours'
import MapAccordion from '../ui/MapAccordion'
import { mapAlertSx } from '../ui/tokens'

interface Props {
  userId?: string
  colours: ReturnType<typeof usePlannerColours>
}

export default function PlannerCoefficients({ userId, colours }: Props) {
  const [open, setOpen] = useState(false)
  const { colourConfig, drafts, saveErrors, setDraft, persistCoefficient, retry } = colours
  if (!userId) return null
  return (
    <MapAccordion id="map-planner-coefficients-label" controlsId="map-planner-coefficients" label="颜色系数"
      expanded={open} onChange={setOpen} detailsSx={{ py: 0.5, pr: 0.25, display: 'grid', gap: 0.5 }}>
      {!colourConfig && <LinearProgress aria-label="加载颜色系数" />}
      {colourConfig?.error && (
        <Alert severity="warning" sx={mapAlertSx} action={<Button size="small" onClick={retry}>重试</Button>}>
          {colourConfig.error}
        </Alert>
      )}
      {colourConfig?.colours.map(({ colour, coefficient }) => {
        const value = drafts?.get(colour) ?? String(coefficient)
        const saveError = saveErrors?.userId === userId ? saveErrors?.values.get(colour) : undefined
        return (
          <Box key={colour}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
              <Box
                title={colour}
                sx={{
                  width: 16,
                  height: 16,
                  flexShrink: 0,
                  borderRadius: '50%',
                  border: '1px solid rgba(0, 0, 0, 0.14)',
                  bgcolor: colour,
                }}
              />
              <TextField
                size="small"
                type="number"
                value={value}
                error={invalidCoefficient(value)}
                sx={{ width: 76 }}
                slotProps={{ htmlInput: { 'aria-label': `${colour} 系数`, min: 0, max: 1000, step: 'any' } }}
                onChange={event => {
                  const nextValue = event.target.value
                  setDraft(previous => ({
                    userId, values: new Map([...(previous?.userId === userId ? previous.values : []), [colour, nextValue]]),
                  }))
                  if (!invalidCoefficient(nextValue)) persistCoefficient(userId, colour, Number(nextValue))
                }}
              />
            </Box>
            {saveError && (
              <Alert severity="warning" sx={mapAlertSx} action={
                <Button size="small" disabled={invalidCoefficient(value)}
                  onClick={() => persistCoefficient(userId, colour, Number(value))}>
                  重试
                </Button>
              }>
                {saveError}
              </Alert>
            )}
          </Box>
        )
      })}
    </MapAccordion>
  )
}
