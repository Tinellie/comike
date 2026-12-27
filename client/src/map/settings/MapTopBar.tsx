import { useState } from 'react'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { Alert, Box, Button, Checkbox, Divider, FormControlLabel, FormGroup, IconButton, LinearProgress, Stack, SvgIcon, Tooltip, Typography } from '@mui/material'
import type { MapBoothData } from '../../booths/api'
import type { MapHall } from '../hall/halls'
import type { OsmMapData } from '../basemap/osm'
import { hallRouteColor } from '../hall/HallMapLayer'
import DaySlider from '../../locations/DaySlider'
import MapResponsiveSheet from '../ui/MapResponsiveSheet'
import MapSwitch from '../ui/MapSwitch'
import { mapAlertSx, mapCheckboxGroupSx, mapPillSx, mapTooltipProps } from '../ui/tokens'
import MapAdminTools from './MapAdminTools'
import GenreSettings from './GenreSettings'
import { recordActivity } from '../../activity'

function LayersIcon() {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      <path d="M11.99 18.54 4.62 12.81 3 14.07l9 7 9-7-1.63-1.27zM12 16l7.36-5.73L21 9l-9-7-9 7 1.63 1.27z" />
    </SvgIcon>
  )
}

function BuildIcon() {
  return (
    <SvgIcon sx={{ fontSize: 17 }} viewBox="0 0 24 24">
      <path d="M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z" />
    </SvgIcon>
  )
}

export interface MapTopBarProps {
  isAdmin: boolean
  days: { weekday: string; label: string }[]
  weekday: string
  onDayChange: (weekday: string) => void
  corporateMode: boolean
  onCorporateModeChange: (enabled: boolean) => void
  halls: MapHall[]
  data: OsmMapData
  boothData: MapBoothData | null
  satelliteControl: ReactNode
  pdfVisible: boolean
  setPdfVisible: Dispatch<SetStateAction<boolean>>
  pdfImages: ReadonlyMap<MapHall, HTMLImageElement>
  pdfError: string | null
  clearPdfError: () => void
  retryPdf: () => void
  boothImagesEnabled: boolean
  setBoothImagesEnabled: Dispatch<SetStateAction<boolean>>
  boothImagesLoading: boolean
  boothImagesError: string | null
  retryBoothImages: () => void
  routesVisible: boolean
  setRoutesVisible: Dispatch<SetStateAction<boolean>>
  selectedGenres: string[] | null
  setSelectedGenres: Dispatch<SetStateAction<string[] | null>>
  onFocusGenre: (key: string | null) => void
  genreFocus: { loading: boolean; error: string | null } | null
  levels: number[]
  setLevels: Dispatch<SetStateAction<number[]>>
  selectedRoutes: ReadonlySet<string>
  setSelectedRoutes: Dispatch<SetStateAction<ReadonlySet<string>>>
  hoverLabel: string
  onRecalculateTransforms?: () => void
  recalculatingHalls?: boolean
  recalculateError?: string | null
}

export default function MapTopBar({
  isAdmin,
  days,
  weekday,
  onDayChange,
  corporateMode,
  onCorporateModeChange,
  halls,
  data,
  boothData,
  satelliteControl,
  pdfVisible,
  setPdfVisible,
  pdfImages,
  pdfError,
  clearPdfError,
  retryPdf,
  routesVisible,
  setRoutesVisible,
  boothImagesEnabled,
  setBoothImagesEnabled,
  boothImagesLoading,
  boothImagesError,
  retryBoothImages,
  selectedGenres,
  setSelectedGenres,
  levels,
  setLevels,
  selectedRoutes,
  setSelectedRoutes,
  hoverLabel,
  onFocusGenre,
  genreFocus,
  onRecalculateTransforms,
  recalculatingHalls,
  recalculateError,
}: MapTopBarProps) {
  const [layersAnchor, setLayersAnchor] = useState<HTMLElement | null>(null)
  const [adminAnchor, setAdminAnchor] = useState<HTMLElement | null>(null)
  const layersOpen = Boolean(layersAnchor)
  const adminOpen = Boolean(adminAnchor)

  return <>
    <Box
      role="toolbar"
      aria-label="地图控制栏"
      sx={theme => ({
        ...mapPillSx(theme),
        borderRadius: 999,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.5,
        pl: 1.5,
        pr: 0.75,
        py: 0.375,
        pointerEvents: 'auto',
        maxWidth: 'calc(100vw - 24px)',
      })}
    >
      <DaySlider
        compact
        days={days}
        value={weekday || null}
        onChange={next => {
          if (next) onDayChange(next)
        }}
      />

      <Button
        size="small"
        variant={corporateMode ? 'contained' : 'text'}
        color={corporateMode ? 'primary' : 'inherit'}
        aria-pressed={corporateMode}
        onClick={() => onCorporateModeChange(!corporateMode)}
        sx={{
          minWidth: 'auto',
          px: 1.25,
          py: 0.25,
          borderRadius: 999,
          fontSize: '0.8125rem',
          fontWeight: 600,
          lineHeight: 1.4,
          whiteSpace: 'nowrap',
        }}
      >
        企业
      </Button>

      <Divider orientation="vertical" flexItem sx={{ mx: 0.25, my: 0.5 }} />

      <Tooltip title="图层" {...mapTooltipProps('bottom')}>
        <IconButton
          size="small"
          color={layersOpen || selectedRoutes.size > 0 ? 'primary' : 'default'}
          aria-label="图层"
          aria-haspopup="dialog"
          aria-expanded={layersOpen}
          onClick={event => setLayersAnchor(layersOpen ? null : event.currentTarget)}
          sx={{
            bgcolor: layersOpen || selectedRoutes.size > 0 ? 'action.selected' : 'transparent',
            '&:hover': { bgcolor: layersOpen || selectedRoutes.size > 0 ? 'action.selected' : 'action.hover' },
          }}
        >
          <LayersIcon />
        </IconButton>
      </Tooltip>

      <GenreSettings
        boothData={boothData}
        selected={selectedGenres}
        setSelected={setSelectedGenres}
        onFocusGenre={onFocusGenre}
        focus={genreFocus}
      />

      {isAdmin && (
        <Tooltip title="调试工具" {...mapTooltipProps('bottom')}>
          <IconButton
            size="small"
            color={adminOpen ? 'primary' : 'default'}
            aria-label="调试工具"
            aria-haspopup="dialog"
            aria-expanded={adminOpen}
            onClick={event => setAdminAnchor(adminOpen ? null : event.currentTarget)}
            sx={{
              bgcolor: adminOpen ? 'action.selected' : 'transparent',
              '&:hover': { bgcolor: adminOpen ? 'action.selected' : 'action.hover' },
            }}
          >
            <BuildIcon />
          </IconButton>
        </Tooltip>
      )}
    </Box>

    <MapResponsiveSheet
      open={layersOpen}
      anchorEl={layersAnchor}
      onClose={() => setLayersAnchor(null)}
      title="图层"
      desktopWidth={224}
    >
      <Stack spacing={0.5}>
        <MapSwitch
          label="摊位图片"
          checked={boothImagesEnabled}
          onChange={checked => {
            setBoothImagesEnabled(checked)
            recordActivity('地图设置', `显示图片 ${checked ? '开启' : '关闭'}`)
          }}
        />
        {boothImagesEnabled && boothImagesLoading && <LinearProgress aria-label="加载摊位图片信息" />}
        {boothImagesEnabled && boothImagesError && (
          <Alert severity="warning" sx={mapAlertSx} action={
            <Button size="small" onClick={retryBoothImages}>重试</Button>
          }>
            {boothImagesError}
          </Alert>
        )}
        {satelliteControl}
      </Stack>

      {!!data.namedRoutes?.length && <>
        <Divider sx={{ my: 0.75 }} />
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 0.5, mb: 0.25 }}>
          联络通路
        </Typography>
        <FormGroup aria-label="联络通路" sx={mapCheckboxGroupSx}>
          {data.namedRoutes.map(({ id, name, hall }) => (
            <FormControlLabel
              key={id}
              label={name}
              control={
                <Checkbox
                  size="small"
                  checked={selectedRoutes.has(id)}
                  sx={{ '&.Mui-checked': { color: hallRouteColor(hall) } }}
                  onChange={(_, checked) => {
                    setSelectedRoutes(previous => {
                      const next = new Set(previous)
                      if (checked) next.add(id)
                      else next.delete(id)
                      return next
                    })
                    recordActivity('地图设置', `路线 ${name} ${checked ? '显示' : '隐藏'}`)
                  }}
                />
              }
            />
          ))}
        </FormGroup>
      </>}
    </MapResponsiveSheet>

    {isAdmin && (
      <MapResponsiveSheet
        open={adminOpen}
        anchorEl={adminAnchor}
        onClose={() => setAdminAnchor(null)}
        title="调试工具"
        desktopWidth={228}
      >
        <MapAdminTools
          halls={halls}
          pdfVisible={pdfVisible}
          onPdfChange={checked => {
            setPdfVisible(checked)
            clearPdfError()
            recordActivity('地图设置', `PDF 原图 ${checked ? '开启' : '关闭'}`)
          }}
          pdfImages={pdfImages}
          pdfError={pdfError}
          retryPdf={retryPdf}
          routesVisible={routesVisible}
          onRoutesChange={checked => {
            setRoutesVisible(checked)
            recordActivity('地图设置', `路径图 ${checked ? '开启' : '关闭'}`)
          }}
          levels={levels}
          setLevels={setLevels}
          hoverLabel={hoverLabel}
          onRecalculateTransforms={onRecalculateTransforms}
          recalculatingHalls={recalculatingHalls}
          recalculateError={recalculateError}
        />
      </MapResponsiveSheet>
    )}
  </>
}
