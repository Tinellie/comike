import { Box, Divider, Stack } from '@mui/material'
import CircleMsImportSection from './import/CircleMsImportSection'
import TwitterImportSection from './import/TwitterImportSection'

export default function Import() {
  return <Box sx={{ maxWidth: 800, mx: 'auto', p: 3 }}>
    <Stack spacing={4} divider={<Divider />}>
      <CircleMsImportSection />
      <TwitterImportSection />
    </Stack>
  </Box>
}
