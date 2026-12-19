import { Alert, Box, Button, LinearProgress, Stack } from '@mui/material'

export interface MapStatusAlert {
  id: string
  severity: 'error' | 'warning'
  message: string
  retryLabel?: string
  onRetry?: () => void
  onClose?: () => void
}

export interface MapStatusOverlayProps {
  loadingLabel: string | null
  alerts: readonly MapStatusAlert[]
}

export default function MapStatusOverlay({ loadingLabel, alerts }: MapStatusOverlayProps) {
  return <>
    {loadingLabel && (
      <Box sx={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 3, pointerEvents: 'none' }}>
        <LinearProgress aria-label={loadingLabel} sx={{ height: 2 }} />
      </Box>
    )}

    {alerts.length > 0 && (
      <Stack
        spacing={0.75}
        sx={{
          position: 'absolute',
          left: '50%',
          bottom: { xs: 84, md: 36 },
          transform: 'translateX(-50%)',
          zIndex: 3,
          width: 'min(420px, calc(100% - 32px))',
          pointerEvents: 'none',
          '& > *': { pointerEvents: 'auto' },
        }}
      >
        {alerts.map(alert => (
          <Alert
            key={alert.id}
            severity={alert.severity}
            onClose={alert.onClose}
            sx={{ py: 0.25, borderRadius: 2, boxShadow: 3 }}
            action={alert.onRetry ? (
              <Button size="small" color="inherit" onClick={alert.onRetry}>
                {alert.retryLabel ?? '重试'}
              </Button>
            ) : undefined}
          >
            {alert.message}
          </Alert>
        ))}
      </Stack>
    )}
  </>
}
