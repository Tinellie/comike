import type { Dispatch, ReactNode, SetStateAction } from 'react'
import type { MapBoothData } from '../../booths/api'
import type { MapHall } from '../hall/halls'
import type { OsmMapData } from '../basemap/osm'
import MapPanel from '../ui/MapPanel'
import MapSection from '../ui/MapSection'
import DaySettings from './DaySettings'
import MapLayersSettings from './MapLayersSettings'
import GenreSettings from './GenreSettings'
import MapFilters from './MapFilters'

interface Props {
  days: { weekday: string; label: string }[]
  weekday: string
  onDayChange: (weekday: string) => void
  halls: MapHall[]
  data: OsmMapData
  boothData: MapBoothData | null
  controls: ReactNode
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
}

export default function MapSettings({ days, weekday, onDayChange, halls, data, boothData, controls,
  pdfVisible, setPdfVisible, pdfImages, pdfError, clearPdfError, retryPdf, routesVisible, setRoutesVisible,
  boothImagesEnabled, setBoothImagesEnabled, boothImagesLoading, boothImagesError, retryBoothImages,
  genreEnabled, setGenreEnabled, selectedGenres, setSelectedGenres, levels, setLevels,
  selectedRoutes, setSelectedRoutes, hoverLabel, onFocusGenre, genreFocus }: Props) {
  return (
    <MapPanel sx={{
      position: 'absolute', right: 16, top: 58, pt: 2.5, px: 2, pb: 2,
      maxHeight: 'calc(100% - 94px)',
      display: 'flex', flexDirection: 'column',
      '& > *': { flexShrink: 0 },
    }}>
      <MapSection><DaySettings days={days} weekday={weekday} onDayChange={onDayChange} /></MapSection>
      <MapSection separated>
        <MapLayersSettings halls={halls} pdfVisible={pdfVisible}
          onPdfChange={checked => { setPdfVisible(checked); clearPdfError() }}
          pdfImages={pdfImages} pdfError={pdfError} retryPdf={retryPdf}
          boothImagesEnabled={boothImagesEnabled} onBoothImagesChange={setBoothImagesEnabled}
          boothImagesLoading={boothImagesLoading} boothImagesError={boothImagesError} retryBoothImages={retryBoothImages}
          routesVisible={routesVisible} onRoutesChange={setRoutesVisible} />
      </MapSection>
      <MapSection separated>{controls}</MapSection>
      <MapSection separated>
        <GenreSettings boothData={boothData} enabled={genreEnabled} onEnabledChange={setGenreEnabled}
          selected={selectedGenres} setSelected={setSelectedGenres} onFocusGenre={onFocusGenre} focus={genreFocus} />
        <MapFilters namedRoutes={data.namedRoutes} levels={levels} setLevels={setLevels}
          selectedRoutes={selectedRoutes} setSelectedRoutes={setSelectedRoutes} hoverLabel={hoverLabel} />
      </MapSection>
    </MapPanel>
  )
}
