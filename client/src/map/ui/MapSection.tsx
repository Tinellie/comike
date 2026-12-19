import type { ReactNode } from 'react'
import { Box, Divider } from '@mui/material'

export default function MapSection({ children, separated = false }: { children: ReactNode; separated?: boolean }) {
  return <>
    {separated && <Divider sx={{ my: 1.25 }} />}
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>{children}</Box>
  </>
}
