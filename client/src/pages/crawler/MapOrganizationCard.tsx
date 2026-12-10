import { Alert, Box, Button, LinearProgress, Stack, Typography } from '@mui/material'
import type { OrganizationStatus } from './types'

export default function MapOrganizationCard({ organization, error, disabled, onOrganize }: {
  organization: OrganizationStatus | null
  error: string | null
  disabled: boolean
  onOrganize: (kind: 'vacancies' | 'genres') => void
}) {
  return <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 2 }}>
    <Typography variant="h6" sx={{ mb: 1 }}>地图数据整理</Typography>
    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
      {organization?.event ? `C${organization.event.comiket} · vacancies ${organization.vacancies} 个半格` : '暂无可整理活动'}
    </Typography>
    {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
    <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
      <Button
        variant={organization && !organization.vacancyReady ? 'contained' : 'outlined'}
        disabled={disabled || !organization?.event || Boolean(error)}
        onClick={() => onOrganize('vacancies')}
      >
        整理 vacancies 数据
      </Button>
      <Button
        variant={organization && !organization.genreReady ? 'contained' : 'outlined'}
        disabled={disabled || !organization?.event || Boolean(error)}
        onClick={() => onOrganize('genres')}
      >
        整理 genre 数据
      </Button>
    </Stack>
    {organization?.organizing && <LinearProgress aria-label="整理地图数据" sx={{ mt: 1 }} />}
  </Box>
}
