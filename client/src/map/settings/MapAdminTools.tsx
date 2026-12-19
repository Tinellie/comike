import type { Dispatch, SetStateAction } from 'react'
import { Alert, Button, Checkbox, FormControlLabel, FormGroup, LinearProgress, Stack, Typography } from '@mui/material'
import type { MapHall } from '../hall/halls'
import MapAccordion from '../ui/MapAccordion'
import MapSwitch from '../ui/MapSwitch'
import { mapAlertSx, mapCheckboxGroupSx } from '../ui/tokens'
import { recordActivity } from '../../activity'

export interface MapAdminToolsProps {
  halls: MapHall[]
  pdfVisible: boolean
  onPdfChange: (visible: boolean) => void
  pdfImages: ReadonlyMap<MapHall, HTMLImageElement>
  pdfError: string | null
  retryPdf: () => void
  routesVisible: boolean
  onRoutesChange: (visible: boolean) => void
  levels: number[]
  setLevels: Dispatch<SetStateAction<number[]>>
  hoverLabel: string
  onRecalculateTransforms?: () => void
  recalculatingHalls?: boolean
  recalculateError?: string | null
}

export default function MapAdminTools({
  halls,
  pdfVisible,
  onPdfChange,
  pdfImages,
  pdfError,
  retryPdf,
  routesVisible,
  onRoutesChange,
  levels,
  setLevels,
  hoverLabel,
  onRecalculateTransforms,
  recalculatingHalls,
  recalculateError,
}: MapAdminToolsProps) {
  return (
    <MapAccordion
      id="map-admin-tools-label"
      controlsId="map-admin-tools"
      label="调试工具"
      defaultExpanded={false}
      detailsSx={{ pt: 0.5, pb: 0, pr: 0 }}
    >
      <Stack spacing={0.75}>
        <MapSwitch label="PDF 原图" checked={pdfVisible} onChange={onPdfChange} />
        {pdfVisible && !pdfError && halls.some(hall => !pdfImages.has(hall)) && (
          <LinearProgress aria-label="加载 PDF 原图" />
        )}
        {pdfVisible && pdfError && (
          <Alert severity="warning" sx={mapAlertSx} action={
            <Button size="small" onClick={retryPdf}>重试</Button>
          }>
            {pdfError}
          </Alert>
        )}

        <MapSwitch
          label="路径图"
          checked={routesVisible}
          disabled={!halls.some(hall => hall.pathGraph?.edges.length)}
          onChange={onRoutesChange}
        />

        <Stack spacing={0.25} sx={{ pt: 0.25 }}>
          <Typography variant="caption" color="text.secondary">楼层</Typography>
          <FormGroup row aria-label="楼层" sx={[mapCheckboxGroupSx, { '& .MuiFormControlLabel-root': { mr: 0.75 } }]}>
            {[1, 2, 3, 4].map(level => (
              <FormControlLabel
                key={level}
                label={String(level)}
                control={
                  <Checkbox
                    size="small"
                    checked={levels.includes(level)}
                    onChange={(_, checked) => {
                      setLevels(previous => checked ? [...previous, level] : previous.filter(value => value !== level))
                      recordActivity('地图设置', `level ${level} ${checked ? '显示' : '隐藏'}`)
                    }}
                  />
                }
              />
            ))}
          </FormGroup>
        </Stack>

        <Typography
          variant="caption"
          component="div"
          sx={{ color: 'text.secondary', overflowWrap: 'anywhere', minHeight: '1.5em' }}
        >
          悬停：{hoverLabel || '—'}
        </Typography>

        {onRecalculateTransforms && (
          <Button
            size="small"
            variant="outlined"
            color={recalculateError ? 'error' : 'primary'}
            disabled={recalculatingHalls}
            aria-busy={recalculatingHalls}
            title={recalculateError ?? undefined}
            onClick={onRecalculateTransforms}
            sx={{ mt: 0.25 }}
          >
            {recalculatingHalls ? '计算中…' : recalculateError ? '重算 Hall（重试）' : '重新计算全部 Hall'}
          </Button>
        )}
      </Stack>
    </MapAccordion>
  )
}
