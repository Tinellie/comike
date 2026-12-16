import { Alert, Box, LinearProgress, Typography } from '@mui/material'
import type { CrawlerStatus } from './types'

export default function CrawlerProgressSection({ status, active }: { status: CrawlerStatus | null; active: boolean }) {
  const progress = status?.total ? Math.min(100, status.processed / status.total * 100) : 0

  return <>
    <Typography>
      网站会话：{status?.login.authenticated ? '已登录' : '未确认登录'}
      {status?.comiket ? ` · Comiket C${status.comiket}` : ''}
    </Typography>

    {status?.listCache && <Alert severity="info">
      完整列表缓存：{status.listCache.total} 个社团
      {status.listCache.comiket ? ` · C${status.listCache.comiket}` : ''}
      {` · ${new Date(status.listCache.completedAt).toLocaleString()}`}。
      开始或继续采集会复用缓存，并按数据库跳过已保存详情；换届或名单更新时请选择“刷新列表并采集”。
    </Alert>}

    <Box aria-live="polite">
      <Typography sx={{ mb: 1 }}>{status?.action ?? '等待连接服务器'}</Typography>
      <LinearProgress
        variant={status?.listComplete ? 'determinate' : active ? 'indeterminate' : 'determinate'}
        value={progress}
        aria-label="采集进度"
      />
      <Typography sx={{ mt: 1 }}>
        {status?.listComplete
          ? `${status.succeeded}/${status.total} 个已读取社团 · 失败 ${status.failed} 个 · 已处理 ${status.processed}/${status.total}`
          : `爬取列表阶段 · 已发现 ${status?.total ?? 0} 个社团`}
      </Typography>
    </Box>

    {Boolean(status?.errors.length) && <Alert severity="error">
      {status!.errors.map(item => <Typography key={item.id}>{item.id}：{item.message}</Typography>)}
    </Alert>}

    <Typography variant="h6">一条已保存的示例数据</Typography>
    {status?.sample ? (
      <Box component="pre" sx={{ m: 0, p: 2, bgcolor: 'action.hover', overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {JSON.stringify(status.sample, null, 2)}
      </Box>
    ) : <Typography color="text.secondary">首条详情和图片保存成功后显示。</Typography>}
  </>
}
