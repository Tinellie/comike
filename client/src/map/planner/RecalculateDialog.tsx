import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'
import { mapAlertSx } from '../ui/tokens'

interface Props {
  open: boolean
  disabled: boolean
  onClose: () => void
  onConfirm: () => void
}

export default function RecalculateDialog({ open, disabled, onClose, onConfirm }: Props) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      aria-labelledby="recalculate-route-title"
      aria-describedby="recalculate-route-warning"
      slotProps={{ paper: { sx: { borderRadius: 3 } } }}
    >
      <DialogTitle id="recalculate-route-title" sx={{ pb: 1, fontSize: '1rem', fontWeight: 600 }}>
        重新生成路线
      </DialogTitle>
      <DialogContent sx={{ pb: 1.5 }}>
        <Alert severity="warning" id="recalculate-route-warning" sx={mapAlertSx}>
          重新生成将覆盖当前路线，包括途经点和调整后的顺序。
        </Alert>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button autoFocus size="small" onClick={onClose}>取消</Button>
        <Button size="small" color="error" variant="contained" disabled={disabled} onClick={onConfirm}>
          确认重新生成
        </Button>
      </DialogActions>
    </Dialog>
  )
}
