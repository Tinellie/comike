import type { Dispatch, SetStateAction } from 'react'
import { Checkbox, FormControlLabel, FormGroup, Typography } from '@mui/material'
import type { OsmMapData } from '../basemap/osm'
import { hallRouteColor } from '../hall/HallMapLayer'
import MapAccordion from '../ui/MapAccordion'
import { recordActivity } from '../../activity'

interface Props {
  namedRoutes: OsmMapData['namedRoutes']
  levels: number[]
  setLevels: Dispatch<SetStateAction<number[]>>
  selectedRoutes: ReadonlySet<string>
  setSelectedRoutes: Dispatch<SetStateAction<ReadonlySet<string>>>
  hoverLabel: string
}

export default function MapFilters({ namedRoutes, levels, setLevels, selectedRoutes, setSelectedRoutes, hoverLabel }: Props) {
  return <>
    <MapAccordion id="map-level-label" controlsId="map-level-options" label="level" detailsSx={{ p: 0 }}>
      <FormGroup row aria-labelledby="map-level-label" sx={{ '& .MuiFormControlLabel-root': { m: 0, minHeight: 28 },
        '& .MuiCheckbox-root': { p: 0.5 }, '& .MuiFormControlLabel-label': { fontSize: 13 } }}>
        {[1, 2, 3, 4].map(level => (
          <FormControlLabel key={level} label={String(level)}
            control={<Checkbox size="small" checked={levels.includes(level)} onChange={(_, checked) => {
              setLevels(previous => checked ? [...previous, level] : previous.filter(value => value !== level))
              recordActivity('地图设置', `level ${level} ${checked ? '显示' : '隐藏'}`)
            }} />} />
        ))}
      </FormGroup>
    </MapAccordion>
    {!!namedRoutes?.length && (
      <MapAccordion id="map-routes-label" controlsId="map-route-options" label="routes" detailsSx={{ p: 0 }}>
        <FormGroup aria-labelledby="map-routes-label" sx={{ '& .MuiFormControlLabel-root': { m: 0, minHeight: 28 },
          '& .MuiCheckbox-root': { p: 0.5 }, '& .MuiFormControlLabel-label': { fontSize: 12 } }}>
          {namedRoutes.map(({ id, name, hall }) => (
            <FormControlLabel key={id} label={name}
              control={<Checkbox size="small" checked={selectedRoutes.has(id)}
                sx={{ '&.Mui-checked': { color: hallRouteColor(hall) } }}
                onChange={(_, checked) => {
                  setSelectedRoutes(previous => {
                    const next = new Set(previous)
                    if (checked) next.add(id)
                    else next.delete(id)
                    return next
                  })
                  recordActivity('地图设置', `路线 ${name} ${checked ? '显示' : '隐藏'}`)
                }} />} />
          ))}
        </FormGroup>
      </MapAccordion>
    )}
    <Typography variant="caption" component="div" sx={{
      color: 'text.secondary', overflowWrap: 'anywhere', minHeight: '1.5em',
    }}>
      {hoverLabel || '—'}
    </Typography>
  </>
}
