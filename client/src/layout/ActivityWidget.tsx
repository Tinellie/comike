import { lazy, Suspense, useState } from 'react'
import { Box, Fab, Paper } from '@mui/material'

const Activity = lazy(() => import('../pages/Activity'))

export default function ActivityWidget() {
  const [open, setOpen] = useState(false)
  return (
    <Box sx={{
      position: 'fixed',
      right: 16,
      bottom: { xs: 'calc(72px + env(safe-area-inset-bottom))', md: 16 },
      zIndex: theme => theme.zIndex.drawer + 1,
    }}>
      {open && (
        <Paper
          elevation={6}
          id="activity-log-panel"
          sx={{
            position: 'absolute',
            right: 0,
            bottom: 64,
            width: 'min(720px, calc(100vw - 32px))',
            maxHeight: 'calc(100dvh - 104px)',
            overflow: 'auto',
          }}
        >
          <Suspense fallback={null}>
            <Activity />
          </Suspense>
        </Paper>
      )}
      <Fab
        variant="extended"
        size="medium"
        color="primary"
        aria-label={open ? '收回日志' : '展开日志'}
        aria-expanded={open}
        aria-controls={open ? 'activity-log-panel' : undefined}
        onClick={() => setOpen(value => !value)}
      >
        Log
      </Fab>
    </Box>
  )
}
