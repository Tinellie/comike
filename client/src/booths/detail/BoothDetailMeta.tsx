import { Box, Button, Divider } from '@mui/material'
import type { BoothDetail as Detail } from '../api'
import LocationText from '../../locations/LocationText'

export interface BoothDetailMetaProps {
  detail: Detail
  memo: string | null | undefined
  genreText: (genre: string) => string
  appealText: string | null
  tagsText: string | null
}

export default function BoothDetailMeta({ detail, memo, genreText, appealText, tagsText }: BoothDetailMetaProps) {
  const inlineFields: [string, string | null | undefined][] = [
    ['参展记录 ID', detail.id],
    ['日期', `${detail.dayLabel}（${detail.weekday}）`],
    ['社团名读音', detail.circle_name_reading],
    ['ジャンル', `${detail.genre ? genreText(detail.genre) : '—'}${detail.genre_code ? ` (${detail.genre_code})` : ''}`],
    ['Twitter ID', detail.twitter_id],
  ]

  const blockFields: [string, string | null | undefined][] = [
    ['補足説明', appealText],
    ['タグ', tagsText],
    ['Memo', memo],
  ]

  return <>
    <Divider />
    <Box component="dl" sx={{
      m: 0, display: 'grid',
      gridTemplateColumns: { xs: '100px minmax(0, 1fr)', sm: 'repeat(2, 100px minmax(0, 1fr))' },
      rowGap: 0.75, columnGap: 1.5, typography: 'body2',
      '& dt': { color: 'text.secondary' }, '& dd': { m: 0, overflowWrap: 'anywhere' },
    }}>
      <Box sx={{ display: 'contents' }}>
        <Box component="dt">位置</Box>
        <Box component="dd"><LocationText location={detail} /></Box>
      </Box>
      {inlineFields.map(([label, value]) => <Box key={label} sx={{ display: 'contents' }}>
        <Box component="dt">{label}</Box>
        <Box component="dd">{value || '—'}</Box>
      </Box>)}
      {blockFields.map(([label, value]) => <Box key={label} sx={{
        gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: '100px minmax(0, 1fr)', columnGap: 1.5,
        mt: label === '補足説明' ? 2 : 0,
      }}>
        <Box component="dt">{label}</Box>
        <Box component="dd" sx={{ whiteSpace: 'pre-wrap', color: label === 'Memo' ? 'text.primary' : 'text.secondary' }}>
          {value || '—'}
        </Box>
      </Box>)}
    </Box>
    <Button component="a" href={detail.source_url} target="_blank" rel="noopener noreferrer">
      查看 Web Catalog 原页面
    </Button>
  </>
}
