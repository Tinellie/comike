import { useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, LinearProgress, Stack, TextField, Typography } from '@mui/material'
import { remoteApi } from '../../components/remoteApi'

interface TwitterStatus {
  status: 'idle' | 'crawling' | 'saving' | 'succeeded' | 'failed'
  page: number
  following: number
  total: number
  added: number
  message: string | null
}

const BASE_PATH = '/api/import'

export default function TwitterImportSection() {
  const [username, setUsername] = useState('')
  const [status, setStatus] = useState<TwitterStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const requestVersion = useRef(0)

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      const version = requestVersion.current
      try {
        const result = await remoteApi<TwitterStatus>(BASE_PATH, 'twitter/status', undefined, controller.signal)
        if (controller.signal.aborted) return
        if (version === requestVersion.current) {
          if (!result) throw new Error('Twitter 导入状态为空')
          setStatus(result); setError(null)
        }
      } catch (reason) {
        if (controller.signal.aborted) return
        if (version === requestVersion.current) {
          console.error('Twitter import status failed:', reason)
          setError(reason instanceof Error ? reason.message : 'Twitter 导入状态读取失败')
        }
      }
      if (!controller.signal.aborted) timer = setTimeout(() => { void poll() }, 1500)
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [])

  async function importTwitter() {
    const normalized = username.trim().replace(/^@/, '')
    if (!/^[a-zA-Z0-9_]{1,15}$/.test(normalized)) {
      setActionError('Twitter 用户名须为 1–15 个字母、数字或下划线')
      return
    }
    requestVersion.current++
    setBusy(true); setActionError(null)
    try {
      const result = await remoteApi<TwitterStatus>(BASE_PATH, 'twitter/start', { username: normalized })
      if (!result) throw new Error('Twitter 导入状态为空')
      requestVersion.current++
      setStatus(result)
    } catch (reason) {
      console.error('Twitter import start failed:', reason)
      setActionError(reason instanceof Error ? reason.message : 'Twitter 导入启动失败')
    } finally { setBusy(false) }
  }

  const active = status?.status === 'crawling' || status?.status === 'saving'

  return <Stack spacing={2} component="section">
    <Typography variant="h5" component="h2">通过 Twitter 导入</Typography>
    <Box component="form" onSubmit={event => { event.preventDefault(); void importTwitter() }}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <TextField size="small" label="Twitter 用户名" value={username}
          disabled={busy || active} onChange={event => setUsername(event.target.value)} />
        <Button type="submit" variant="contained" disabled={busy || active || !status || Boolean(error)}>
          开始导入 Twitter
        </Button>
      </Stack>
    </Box>
    {error && <Alert severity="error">{error}</Alert>}
    {actionError && <Alert severity="error">{actionError}</Alert>}
    {active && <>
      <LinearProgress aria-label="Twitter 导入进度" />
      <Typography>
        {status?.status === 'saving' ? '正在保存收藏' : `已读取 ${status?.following ?? 0} / ${status?.total ?? 0} 个关注账号`}
      </Typography>
    </>}
    {status?.message && <Alert severity={status.status === 'succeeded' ? 'success' : 'error'}>
      {status.message}
    </Alert>}
  </Stack>
}
