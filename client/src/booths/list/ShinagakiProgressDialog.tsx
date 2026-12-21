import { Alert, Box, Button, Dialog, DialogContent, DialogTitle, IconButton, LinearProgress, Stack, Typography } from '@mui/material'
import type { ShinagakiJobStatus } from '../../social/shinagakiContext'

export default function ShinagakiProgressDialog({ open, onClose, job, cancelling, onCancel, error }: {
  open: boolean
  onClose: () => void
  job: ShinagakiJobStatus
  cancelling: boolean
  onCancel: () => void
  error: string | null
}) {
  return <Dialog fullScreen open={open} onClose={onClose} aria-labelledby="shinagaki-progress-title">
    <DialogTitle id="shinagaki-progress-title">
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography component="span" variant="h6">品书爬取</Typography>
          <Typography variant="body2" color="text.secondary">
            {job.status === 'running' ? '爬取中' : job.status === 'failed' ? '爬取失败' : job.status === 'cancelled' ? '已取消' : '爬取完成'}
            ：{job.completed}/{job.total}，跳过 {job.skipped}，失败 {job.failed}
          </Typography>
        </Box>
        {job.status === 'running' && <Button color="error" disabled={cancelling || job.cancelling} onClick={onCancel}>
          {cancelling || job.cancelling ? '取消中' : '取消爬取'}
        </Button>}
        <Button onClick={onClose}>关闭</Button>
      </Stack>
    </DialogTitle>
    {job.status === 'running' && <LinearProgress aria-label="品书爬取进度" />}
    <DialogContent dividers sx={{ p: 0 }}>
      {error && <Alert severity="error">{error}</Alert>}
      {job.message && <Typography color="error" variant="body2" sx={{ px: 2, py: 1 }}>{job.message}</Typography>}
      <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
        {job.items.map(item => (
          <Box component="li" key={item.boothId} sx={{
            display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1, borderBottom: 1, borderColor: 'divider',
          }}>
            <Box sx={{ width: 52, height: 64, flexShrink: 0, bgcolor: 'action.hover', overflow: 'hidden' }}>
              {item.imageUrl && <Box component="img" src={item.imageUrl} alt="" loading="lazy" decoding="async"
                onError={event => { event.currentTarget.hidden = true }}
                sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
            </Box>
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography variant="body2" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{item.name}</Typography>
              <Typography variant="caption" color={item.status === 'failed' ? 'error' : 'text.secondary'} sx={{ overflowWrap: 'anywhere' }}>
                {item.status === 'pending' ? (job.status === 'running' ? '等待中' : '未执行')
                  : item.status === 'running' ? '爬取中'
                    : item.status === 'succeeded' ? '成功'
                      : item.status === 'skipped' ? '跳过'
                        : item.status === 'cancelled' ? '已取消' : '失败'}
                {item.message ? `：${item.message}` : ''}
              </Typography>
            </Box>
            {item.username && /^[a-zA-Z0-9_]{1,15}$/.test(item.username) && <IconButton
              component="a" href={`https://x.com/${encodeURIComponent(item.username)}/media?filter=photo`}
              target="_blank" rel="noopener noreferrer" aria-label={`${item.name} Twitter / X (@${item.username})`}
              sx={{ width: 32, height: 32, p: 0, flexShrink: 0, borderRadius: 2, overflow: 'hidden', bgcolor: 'action.hover' }}
            >
              <Box component="img" src="/icons/twitter.png" alt="" sx={{ width: '100%', height: '100%' }} />
            </IconButton>}
          </Box>
        ))}
      </Box>
    </DialogContent>
  </Dialog>
}
