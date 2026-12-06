import { useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, FormControlLabel, Stack, Switch, Typography } from '@mui/material'

interface Page { enabled: boolean; lines: string[]; start: number; end: number }

async function readPage(query: string, signal?: AbortSignal): Promise<Page> {
  const response = await fetch(`/api/activity${query}`, { cache: 'no-store', signal })
  if (!response.ok) throw new Error(`日志读取失败（HTTP ${response.status}）`)
  return response.json()
}

export default function Activity() {
  const [lines, setLines] = useState<string[]>([])
  const [enabled, setEnabled] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [hasOlder, setHasOlder] = useState(false)
  const cursor = useRef<number | null>(null)
  const oldest = useRef(0)
  const output = useRef<HTMLDivElement | null>(null)
  const following = useRef(true)

  useEffect(() => {
    if (following.current && output.current) output.current.scrollTop = output.current.scrollHeight
  }, [lines])

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function poll() {
      try {
        const first = cursor.current === null
        const result = await readPage(first ? '' : `?after=${cursor.current}`, controller.signal)
        if (controller.signal.aborted) return
        if (first) {
          oldest.current = result.start
          setHasOlder(result.start > 0)
          setLines(result.lines)
        } else if (result.lines.length) setLines(previous => [...previous, ...result.lines])
        cursor.current = result.end
        setEnabled(result.enabled)
        setError(null)
      } catch (reason) {
        if (!controller.signal.aborted) {
          console.error('Activity log loading failed:', reason)
          setError(reason instanceof Error ? reason.message : '日志读取失败')
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => { void poll() }, 2000)
      }
    }
    void poll()
    return () => { controller.abort(); if (timer) clearTimeout(timer) }
  }, [])

  async function toggle(value: boolean) {
    setChanging(true)
    try {
      const response = await fetch('/api/activity', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: value }),
      })
      if (!response.ok) throw new Error(`日志开关保存失败（HTTP ${response.status}）`)
      const result: { enabled: boolean } = await response.json()
      setEnabled(result.enabled); setError(null)
    } catch (reason) {
      console.error('Activity log setting failed:', reason)
      setError(reason instanceof Error ? reason.message : '日志开关保存失败')
    } finally { setChanging(false) }
  }

  async function loadOlder() {
    setLoadingOlder(true)
    try {
      const result = await readPage(`?before=${oldest.current}`)
      oldest.current = result.start
      setHasOlder(result.start > 0)
      setLines(previous => [...result.lines, ...previous])
      setError(null)
    } catch (reason) {
      console.error('Older activity log loading failed:', reason)
      setError(reason instanceof Error ? reason.message : '日志读取失败')
    } finally { setLoadingOlder(false) }
  }

  return <Stack spacing={2} sx={{ p: 2 }}>
    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
      <Typography variant="h5">Log</Typography>
      <FormControlLabel label="记录" control={<Switch checked={enabled} disabled={changing}
        onChange={(_, checked) => { void toggle(checked) }} />} />
    </Stack>
    {error && <Alert severity="error">{error}</Alert>}
    {hasOlder && <Button disabled={loadingOlder} onClick={() => { void loadOlder() }}>加载更早记录</Button>}
    <Box ref={output} role="log" aria-live="polite" onScroll={event => {
      const element = event.currentTarget
      following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80
    }} sx={{ p: 2, bgcolor: 'grey.900', color: 'grey.100', overflow: 'auto',
      minHeight: 200, maxHeight: '75vh', fontFamily: 'monospace', fontSize: 13 }}>
      {lines.map((line, index) => <Box key={index} sx={{ whiteSpace: 'pre',
        color: /\((?:pixiv|twitter)\)/.test(line) ? 'info.light' : undefined }}>{line}</Box>)}
    </Box>
  </Stack>
}
