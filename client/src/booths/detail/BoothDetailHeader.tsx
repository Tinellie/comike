import { Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import type { BoothSummary } from '../api'

export interface BoothDetailHeaderProps {
  booth: BoothSummary
  colour: string | null | undefined
  lastCrawledAt: string | undefined
  alternatives?: BoothSummary[] | undefined
  onSelect?: ((booth: BoothSummary) => void) | undefined
  onClose: () => void
}

export default function BoothDetailHeader({
  booth, colour, lastCrawledAt, alternatives, onSelect, onClose,
}: BoothDetailHeaderProps) {
  return <>
    <Stack spacing={1} sx={{ borderLeft: '6px solid', borderColor: colour || 'transparent', pl: 1.5 }}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>{booth.circle_name}</Typography>
        <Button onClick={onClose}>关闭</Button>
      </Stack>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 2, flexWrap: 'wrap' }}>
        <Typography color="text.secondary">{booth.author_name || '未提供作者名'}</Typography>
        {lastCrawledAt && <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto', textAlign: 'right' }}>
          最后采集：{lastCrawledAt}
        </Typography>}
      </Stack>
    </Stack>

    {alternatives && alternatives.length > 1 && onSelect && <TextField
      select
      label="此位置的社团"
      size="small"
      value={booth.id}
      onChange={event => {
        const circle = alternatives.find(item => item.id === event.target.value)
        if (circle) onSelect(circle)
      }}
    >
      {alternatives.map(circle => <MenuItem key={circle.id} value={circle.id}>{circle.circle_name}</MenuItem>)}
    </TextField>}
  </>
}
