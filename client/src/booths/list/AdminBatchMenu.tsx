import { useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, Collapse, Divider, LinearProgress, Menu, MenuItem, Stack, SvgIcon, Typography } from '@mui/material'
import { requestSocial } from '../../social/api'
import type { PixivJobStatus } from '../../social/api'
import { requestShinagaki, useShinagaki } from '../../social/shinagakiContext'
import type { ShinagakiJobStatus } from '../../social/shinagakiContext'

function ChevronDownIcon() {
  return (
    <SvgIcon fontSize="small" viewBox="0 0 24 24">
      <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
    </SvgIcon>
  )
}

function RetryWarning({ message, retry }: { message: string; retry: PixivJobStatus['retry'] }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!retry?.retryAt) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [retry?.retryAt])
  const seconds = retry?.retryAt ? Math.max(0, Math.ceil((retry.retryAt - now) / 1000)) : 0
  return (
    <Alert severity="warning">
      {message}
      {retry && (
        <Typography variant="body2">
          已重试 {retry.attempts} 次；{seconds > 0 ? `${seconds} 秒后进行第 ${retry.attempts + 1} 次重试` : '正在重试…'}
        </Typography>
      )}
    </Alert>
  )
}

export default function AdminBatchMenu() {
  const { refresh, error: indicatorError } = useShinagaki()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [shinagakiJob, setShinagakiJob] = useState<ShinagakiJobStatus | null>(null)
  const [socialJobs, setSocialJobs] = useState<Partial<Record<'twitter' | 'pixiv', PixivJobStatus>>>({})
  const [activeSocial, setActiveSocial] = useState<'twitter' | 'pixiv'>('pixiv')
  const [starting, setStarting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const action = useRef<AbortController | null>(null)
  const progressKey = useRef('')

  useEffect(() => () => action.current?.abort(), [])

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function poll() {
      try {
        const [shinagaki, pixiv, twitter] = await Promise.all([
          requestShinagaki<ShinagakiJobStatus>('/status', controller.signal),
          requestSocial<PixivJobStatus>('pixiv', '/status', controller.signal),
          requestSocial<PixivJobStatus>('twitter', '/status', controller.signal),
        ])
        if (controller.signal.aborted) return
        setShinagakiJob(shinagaki)
        setSocialJobs({ pixiv, twitter })
        setError(null)
        if (twitter.busy) setActiveSocial('twitter')
        else if (pixiv.busy) setActiveSocial('pixiv')

        const key = `${shinagaki.status}:${shinagaki.completed}`
        if (key !== progressKey.current) {
          progressKey.current = key
          void refresh()
        }
        if (shinagaki.busy || pixiv.busy || twitter.busy) {
          timer = setTimeout(() => { void poll() }, 1500)
        }
      } catch (reason) {
        if (!controller.signal.aborted) {
          console.error('Batch crawl status failed:', reason)
          setError(reason instanceof Error ? reason.message : '采集状态读取失败')
        }
      }
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [refresh, revision])

  async function startShinagaki() {
    setAnchor(null)
    setStarting(true)
    setError(null)
    const controller = new AbortController()
    action.current = controller
    try {
      const result = await requestShinagaki<ShinagakiJobStatus>('/start', controller.signal, true)
      if (!controller.signal.aborted) {
        setShinagakiJob(result)
        setRevision(value => value + 1)
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        console.error('Shinagaki batch start failed:', reason)
        setError(reason instanceof Error ? reason.message : '品书爬取启动失败')
      }
    } finally {
      if (!controller.signal.aborted) setStarting(false)
    }
  }

  async function startSocial(target: 'twitter' | 'pixiv', mode: 'refresh' | 'missing') {
    setActiveSocial(target)
    setAnchor(null)
    setStarting(true)
    setError(null)
    const controller = new AbortController()
    action.current = controller
    try {
      const result = await requestSocial<PixivJobStatus>(target, '/start', controller.signal, mode)
      if (!controller.signal.aborted) {
        setSocialJobs(value => ({ ...value, [target]: result }))
        setRevision(value => value + 1)
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        console.error('Social image job start failed:', reason)
        setError(reason instanceof Error ? reason.message : '图片任务启动失败')
      }
    } finally {
      if (!controller.signal.aborted) setStarting(false)
    }
  }

  async function cancelShinagaki() {
    setCancelling(true)
    setError(null)
    const controller = new AbortController()
    action.current = controller
    try {
      const result = await requestShinagaki<ShinagakiJobStatus>('/cancel', controller.signal, true)
      if (!controller.signal.aborted) {
        setShinagakiJob(result)
        setRevision(value => value + 1)
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        console.error('Shinagaki batch cancellation failed:', reason)
        setError(reason instanceof Error ? reason.message : '品书爬取取消失败')
        setRevision(value => value + 1)
      }
    } finally {
      if (!controller.signal.aborted) setCancelling(false)
    }
  }

  const shinagakiBusy = starting || !shinagakiJob || shinagakiJob.busy
  const socialBusy = starting || Boolean(socialJobs.pixiv?.busy) || Boolean(socialJobs.twitter?.busy)
  const socialJob = socialJobs[activeSocial]
  const showStatus = Boolean(
    error || indicatorError
    || (shinagakiJob && shinagakiJob.status !== 'idle') || shinagakiJob?.busy
    || (socialJob && socialJob.status !== 'idle') || socialBusy,
  )

  return (
    <Box>
      <Button
        size="small"
        color="inherit"
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        endIcon={<ChevronDownIcon />}
        onClick={event => setAnchor(event.currentTarget)}
        sx={{ textTransform: 'none', color: 'text.secondary', '& .MuiButton-endIcon': { ml: 0.25 } }}
      >
        采集
      </Button>

      <Menu
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <MenuItem disabled={shinagakiBusy} onClick={() => { void startShinagaki() }}>
          爬取品书
        </MenuItem>
        <Divider sx={{ my: 0.5 }} />
        {(['twitter', 'pixiv'] as const).flatMap(target => [
          <MenuItem key={`${target}-refresh`} disabled={socialBusy || !socialJobs[target]} onClick={() => { void startSocial(target, 'refresh') }}>
            刷新 {target} 图片
          </MenuItem>,
          <MenuItem key={`${target}-missing`} disabled={socialBusy || !socialJobs[target]} onClick={() => { void startSocial(target, 'missing') }}>
            补全 {target} 图片
          </MenuItem>,
        ])}
      </Menu>

      {showStatus && (
        <Stack
          role="status"
          spacing={0.75}
          sx={{
            position: 'fixed',
            bottom: { xs: 'calc(72px + env(safe-area-inset-bottom))', md: 16 },
            left: 16,
            zIndex: theme => theme.zIndex.snackbar,
            maxWidth: 'min(420px, calc(100vw - 32px))',
            bgcolor: 'background.paper',
            boxShadow: 3,
            borderRadius: 1.5,
            p: 1.5,
          }}
        >
          {(error || indicatorError) && (
            <Alert severity="error" action={<Button size="small" onClick={() => { setRevision(v => v + 1); void refresh() }}>重试</Button>}>
              {error || indicatorError}
            </Alert>
          )}
          {socialJob?.warning && <RetryWarning key={socialJob.retry?.retryAt ?? 'retrying'} message={socialJob.warning} retry={socialJob.retry} />}
          {(starting || shinagakiJob?.busy || socialBusy) && <LinearProgress aria-label="后台采集进度" />}
          {shinagakiJob && shinagakiJob.status !== 'idle' && <>
            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
              <Typography variant="body2" sx={{ flex: 1 }}>
                品书{shinagakiJob.status === 'running' ? '爬取中' : shinagakiJob.status === 'failed' ? '爬取失败' : shinagakiJob.status === 'cancelled' ? '已取消' : '爬取完成'}：{shinagakiJob.completed}/{shinagakiJob.total}，跳过 {shinagakiJob.skipped}，失败 {shinagakiJob.failed}
              </Typography>
              <Button size="small" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
                {expanded ? '收起' : '展开'}
              </Button>
              {shinagakiJob.status === 'running' && <Button size="small" disabled={cancelling || shinagakiJob.cancelling} onClick={() => { void cancelShinagaki() }}>
                {cancelling || shinagakiJob.cancelling ? '取消中' : '取消'}
              </Button>}
            </Stack>
            <Collapse in={expanded}>
              <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', maxHeight: 240, overflowY: 'auto' }}>
                {shinagakiJob.items.map(item => (
                  <Box component="li" key={item.boothId}>
                    <Typography variant="body2">
                      {item.username ? `@${item.username} · ` : ''}{item.boothId}：{
                        item.status === 'pending' ? (shinagakiJob.status === 'running' ? '等待中' : '未执行')
                          : item.status === 'running' ? '爬取中'
                            : item.status === 'succeeded' ? '成功'
                              : item.status === 'skipped' ? '跳过'
                                : item.status === 'cancelled' ? '已取消' : '失败'
                      }{item.message ? `（${item.message}）` : ''}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </Collapse>
          </>}
          {shinagakiJob?.message && <Typography variant="body2" color="error">{shinagakiJob.message}</Typography>}
          {socialJob && socialJob.status !== 'idle' && (
            <Typography variant="body2">
              {activeSocial} {socialJob.status === 'running' ? '采集中' : socialJob.status === 'failed' ? '采集失败' : '采集完成'}：{socialJob.completed}/{socialJob.total}，更新 {socialJob.updated}，跳过 {socialJob.skipped}，失败 {socialJob.failed}
            </Typography>
          )}
          {socialJob?.message && <Typography variant="body2" color="error">{socialJob.message}</Typography>}
        </Stack>
      )}
    </Box>
  )
}
