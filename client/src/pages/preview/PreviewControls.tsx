import { Box, Checkbox, FormControlLabel, MenuItem, Stack, TextField } from '@mui/material'
import { statusColors } from '../../preview/data'
import type { PreviewPage } from '../../preview/data'
import type { PreviewOptions } from '../../preview/layers'
import LocationText from '../../locations/LocationText'

type LayerKey = Exclude<keyof PreviewOptions, 'selectedIsland'>

export default function PreviewControls({ pages, page, zoom, options, onPageChange, onZoomChange, onOptionsChange }: {
  pages: PreviewPage[]
  page: PreviewPage
  zoom: number | 'fit'
  options: PreviewOptions
  onPageChange: (pageNumber: number) => void
  onZoomChange: (zoom: number | 'fit') => void
  onOptionsChange: (updater: (previous: PreviewOptions) => PreviewOptions) => void
}) {
  const layerControls: [LayerKey, string][] = [
    ['background', 'PDF 背景'],
    ['preprocessPdf', '彩色转白'],
    ['boxes', page.blocks === null ? '图格边框' : 'Block 边框'],
    ['numbers', '识别编号'],
    ['blockFrames', 'Block 外扩框'],
    ['islands', 'Island 标记'],
    ['groups', '分组着色'],
    ['gaps', '缺号断点'],
    ['halfBooths', 'Half-booth a/b'],
    ['hallOutline', 'Hall 边框'],
    ['hallLabels', '场馆标签'],
    ['pathGraph', '路径图'],
    ['boothFacing', '摊位朝向'],
  ]

  const isDisabled = (key: LayerKey) =>
    (key === 'islands' && page.islandMarkers === null)
    || (key === 'blockFrames' && page.blocks === null)
    || (key === 'halfBooths' && page.halfBooths === null)
    || (key === 'hallOutline' && !page.hallOutline)
    || (key === 'hallLabels' && !page.hallLabels?.length)
    || (key === 'pathGraph' && !page.pdfPreview)
    || (key === 'boothFacing' && (!page.pdfPreview || page.halfBooths === null))
    || (key === 'preprocessPdf' && (!options.background || !page.pdfPreview))
    || ((key === 'groups' || key === 'gaps') && page.islandAssignment === null)

  return <>
    <Stack direction="row" useFlexGap spacing={2} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
      <TextField select label="页数" value={page.page} size="small" sx={{ minWidth: 180 }}
        onChange={event => onPageChange(Number(event.target.value))}>
        {pages.map(item => <MenuItem key={item.page} value={item.page}>
          第 {item.page} 页{item.venue?.label ? ` · ${item.venue.label}` : ''}
        </MenuItem>)}
      </TextField>

      {page.islandAssignment && <TextField
        select label="Island 分组" value={options.selectedIsland ?? 'all'} size="small" sx={{ minWidth: 180 }}
        onChange={event => onOptionsChange(previous => ({
          ...previous, selectedIsland: event.target.value === 'all' ? null : event.target.value,
        }))}
      >
        <MenuItem value="all">全部 Island</MenuItem>
        {page.islandAssignment.islands.map(island => <MenuItem key={island.id} value={island.id}>
          {island.label != null
            ? <LocationText location={{ hall: '', island_code: island.label, booth_number: '', booth_suffix: null }} />
            : '编号待确认'} · {island.boothIds.length} 个 Booth
        </MenuItem>)}
      </TextField>}

      <TextField select label="缩放" value={zoom} size="small" sx={{ minWidth: 150 }}
        onChange={event => onZoomChange(event.target.value === 'fit' ? 'fit' : Number(event.target.value))}>
        <MenuItem value="fit">适应宽度</MenuItem>
        {[0.5, 1, 1.5, 2].map(value => <MenuItem key={value} value={value}>{value * 100}%</MenuItem>)}
      </TextField>

      {layerControls.map(([key, label]) => <FormControlLabel
        key={key}
        label={label}
        control={<Checkbox
          checked={options[key]}
          disabled={isDisabled(key)}
          onChange={(_, checked) => onOptionsChange(previous => ({ ...previous, [key]: checked }))}
        />}
      />)}
    </Stack>

    <Stack direction="row" spacing={2} useFlexGap sx={{ flexWrap: 'wrap' }}>
      {([
        ['recognized', '已识别'], ['needs_review', '待复核'],
        ['unrecognized', '未识别'], ['not_run', '未执行 OCR'],
      ] as const).map(([status, label]) => <Box key={status} component="span" sx={{ color: statusColors[status], fontSize: 13 }}>
        {label}
      </Box>)}
    </Stack>
  </>
}
