import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { Checkbox, FormControlLabel, FormGroup, Stack } from '@mui/material'
import type { MapBoothData } from '../../booths/api'
import type { MapHall } from '../hall/halls'
import type { OsmMapData } from '../basemap/osm'
import { hallRouteColor } from '../hall/HallMapLayer'
import MapAccordion from '../ui/MapAccordion'
import MapPanel from '../ui/MapPanel'
import MapPanelHeader from '../ui/MapPanelHeader'
import MapSection from '../ui/MapSection'
import { PanelCollapseButton } from '../ui/PanelCollapseButton'
import { MAP_PANEL_PADDING, mapCheckboxGroupSx } from '../ui/tokens'
import DaySettings from './DaySettings'
import MapDisplaySettings from './MapDisplaySettings'
import MapAdminTools from './MapAdminTools'
import GenreSettings from './GenreSettings'
import { recordActivity } from '../../activity'

interface Props {
  isAdmin: boolean
  days: { weekday: string; label: string }[]
  weekday: string
  onDayChange: (weekday: string) => void
  halls: MapHall[]
  data: OsmMapData
  boothData: MapBoothData | null
  quickTools: ReactNode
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
  genreEnabled: boolean
  setGenreEnabled: Dispatch<SetStateAction<boolean>>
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
  onCollapse?: () => void
}

export default function MapSettings({
  isAdmin,
  days,
  weekday,
  onDayChange,
  halls,
  data,
  boothData,
  quickTools,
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
  genreEnabled,
  setGenreEnabled,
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
  onCollapse,
}: Props) {
  return (
    <MapPanel sx={{
      width: '100%',
      maxHeight: '100%',
      p: MAP_PANEL_PADDING,
      display: 'flex',
      flexDirection: 'column',
      pointerEvents: 'auto',
      '& > *': { flexShrink: 0 },
    }}>
      {onCollapse && (
        <MapPanelHeader
          title="地图设置"
          desktopOnly
          sx={{ mb: 0.5 }}
          action={
            <PanelCollapseButton
              side="right"
              label="地图设置"
              controlsId="map-settings-panel"
              onClick={onCollapse}
            />
          }
        />
      )}

      <MapSection>
        <DaySettings days={days} weekday={weekday} onDayChange={onDayChange} />
      </MapSection>

      <MapSection separated>
        {quickTools}
      </MapSection>

      <MapSection separated>
        <MapAccordion
          id="map-layers-label"
          controlsId="map-layers"
          label="图层"
          defaultExpanded={false}
          detailsSx={{ py: 0.25, pr: 0 }}
        >
          <Stack spacing={0.5}>
            <MapDisplaySettings
              boothImagesEnabled={boothImagesEnabled}
              onBoothImagesChange={checked => {
                setBoothImagesEnabled(checked)
                recordActivity('地图设置', `显示图片 ${checked ? '开启' : '关闭'}`)
              }}
              boothImagesLoading={boothImagesLoading}
              boothImagesError={boothImagesError}
              retryBoothImages={retryBoothImages}
            />
            {satelliteControl}
          </Stack>
        </MapAccordion>

        <GenreSettings
          boothData={boothData}
          enabled={genreEnabled}
          onEnabledChange={checked => {
            setGenreEnabled(checked)
            recordActivity('地图设置', `genre 上色 ${checked ? '开启' : '关闭'}`)
          }}
          selected={selectedGenres}
          setSelected={setSelectedGenres}
          onFocusGenre={onFocusGenre}
          focus={genreFocus}
        />

        {!!data.namedRoutes?.length && (
          <MapAccordion
            id="map-routes-label"
            controlsId="map-route-options"
            label="联络通路"
            defaultExpanded={false}
            detailsSx={{ py: 0.25, pr: 0 }}
          >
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
          </MapAccordion>
        )}
      </MapSection>

      {isAdmin && (
        <MapSection separated>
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
        </MapSection>
      )}
    </MapPanel>
  )
}
