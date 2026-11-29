import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material'

interface Props {
  open: boolean
  disabled: boolean
  onClose: () => void
  onConfirm: () => void
}

export default function RecalculateDialog({ open, disabled, onClose, onConfirm }: Props) {
  return <Dialog open={open} onClose={onClose} aria-labelledby="recalculate-route-title"
    aria-describedby="recalculate-route-warning">
    <DialogTitle id="recalculate-route-title">重新规划路线</DialogTitle>
    <DialogContent>
      <Alert severity="warning" id="recalculate-route-warning">重新规划将覆盖当前路线，包括途经点和调整后的顺序。</Alert>
    </DialogContent>
    <DialogActions>
      <Button autoFocus onClick={onClose}>取消</Button>
      <Button color="error" variant="contained" disabled={disabled} onClick={onConfirm}>确认重新规划</Button>
    </DialogActions>
  </Dialog>
}
