import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Stack, TextField } from '@mui/material'

export default function CrawlerResetDialog({ open, confirmation, busy, active, error, onChangeConfirmation, onConfirm, onClose }: {
  open: boolean
  confirmation: string
  busy: boolean
  active: boolean
  error: string | null
  onChangeConfirmation: (value: string) => void
  onConfirm: () => void
  onClose: () => void
}) {
  return <Dialog open={open} onClose={() => { if (!busy) onClose() }} maxWidth="sm" fullWidth>
    <DialogTitle>清空 booth 数据和图片</DialogTitle>
    <DialogContent>
      <Stack spacing={2} sx={{ pt: 1 }}>
        <Alert severity="warning">
          此操作不可撤销：删除全部 booth 数据、地图未匹配位置、采集任务记录和 storage 中 booths 目录下的爬虫图片。
          保留数据库表结构、完整 ID 列表缓存、登录会话及其他资源，不会自动重新采集。
        </Alert>
        <TextField
          autoFocus
          fullWidth
          label="输入“清空”以确认"
          value={confirmation}
          disabled={busy}
          onChange={event => onChangeConfirmation(event.target.value)}
        />
        {error && <Alert severity="error">{error}</Alert>}
        {busy && <LinearProgress aria-label="清空数据中" />}
      </Stack>
    </DialogContent>
    <DialogActions>
      <Button disabled={busy} onClick={onClose}>取消</Button>
      <Button color="error" variant="contained" disabled={busy || active || confirmation !== '清空'} onClick={onConfirm}>
        {busy ? '正在清空…' : '确认清空'}
      </Button>
    </DialogActions>
  </Dialog>
}
