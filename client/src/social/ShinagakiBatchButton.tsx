import { useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, LinearProgress, Stack, Typography } from '@mui/material'
import { requestShinagaki, useShinagaki } from './shinagakiContext'
import type { ShinagakiJobStatus } from './shinagakiContext'

export default function ShinagakiBatchButton() {
  const { refresh, error: indicatorError } = useShinagaki()
  const [job, setJob] = useState<ShinagakiJobStatus | null>(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const action = useRef<AbortController | null>(null)
  const progress = useRef('')
  useEffect(() => () => action.current?.abort(), [])
  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      try {
        const status = await requestShinagaki<ShinagakiJobStatus>('/status', controller.signal)
        if (controller.signal.aborted) return
        setJob(status); setError(null)
        const key = `${status.status}:${status.completed}`
        if (key !== progress.current) { progress.current = key; void refresh() }
        if (status.busy) timer = setTimeout(() => { void poll() }, 1500)
      } catch (reason) {
        if (controller.signal.aborted) return
        console.error('Shinagaki batch status failed:', reason)
        setError(reason instanceof Error ? reason.message : '品书检测状态读取失败')
      }
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [refresh, revision])

  const start = async () => {
    const controller = new AbortController()
    action.current = controller
    setStarting(true); setError(null)
    try {
      const result = await requestShinagaki<ShinagakiJobStatus>('/start', controller.signal, true)
      if (!controller.signal.aborted) { setJob(result); setRevision(value => value + 1) }
    } catch (reason) {
      if (controller.signal.aborted) return
      console.error('Shinagaki batch start failed:', reason)
      setError(reason instanceof Error ? reason.message : '品书检测启动失败')
    } finally { if (!controller.signal.aborted) setStarting(false) }
  }
  return <Box>
    <Button size="small" variant="outlined" disabled={starting || !job || job.busy} onClick={() => { void start() }}>检测收藏品书</Button>
    {(error || indicatorError || (job && job.status !== 'idle') || job?.busy) && <Stack role="status" spacing={0.75}
      sx={{ position: 'fixed', bottom: 16, left: 16, zIndex: theme => theme.zIndex.snackbar, maxWidth: 'min(420px, calc(100vw - 32px))', bgcolor: 'background.paper', boxShadow: 3, borderRadius: 1, p: 1.5 }}>
      {(error || indicatorError) && <Alert severity="error" action={<Button onClick={() => { void refresh(); setRevision(value => value + 1) }}>重试</Button>}>{error || indicatorError}</Alert>}
      {(starting || job?.busy) && <LinearProgress aria-label="品书检测进度" />}
      {job && job.status !== 'idle' && <Typography variant="body2">
        品书{job.status === 'running' ? '检测中' : job.status === 'failed' ? '检测失败' : '检测完成'}：{job.completed}/{job.total}，跳过 {job.skipped}，失败 {job.failed}
      </Typography>}
      {job?.status === 'idle' && job.busy && <Typography variant="body2">品书检测正在执行</Typography>}
      {job?.message && <Typography variant="body2" color="error">{job.message}</Typography>}
    </Stack>}
  </Box>
}
