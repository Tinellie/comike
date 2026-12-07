import { useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, FormControlLabel, Stack, Switch, Typography } from '@mui/material'

interface Page { enabled: boolean; lines: string[]; start: number; end: number }
const clearedThroughKey = 'comike.activity.clearedThrough'

function readClearedThrough(): number | null {
  try {
    const saved = sessionStorage.getItem(clearedThroughKey)
    if (saved && /^\d{1,15}$/.test(saved)) return Number(saved)
  } catch (reason) { console.error('Activity display position could not be read:', reason) }
  return null
}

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
  const [clearing, setClearing] = useState(false)
  const [initialCursor] = useState(readClearedThrough)
  const cursor = useRef<number | null>(initialCursor)
  const oldest = useRef(initialCursor ?? 0)
  const generation = useRef(0)
  const clearingNow = useRef(false)
  const output = useRef<HTMLDivElement | null>(null)
  const following = useRef(true)

  useEffect(() => {
    if (following.current && output.current) output.current.scrollTop = output.current.scrollHeight
  }, [lines])

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function poll() {
      const currentGeneration = generation.current
      try {
        if (clearingNow.current) return
        const first = cursor.current === null
        const result = await readPage(first ? '' : `?after=${cursor.current}`, controller.signal)
        if (controller.signal.aborted || currentGeneration !== generation.current) return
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
    if (clearingNow.current) return
    setLoadingOlder(true)
    const currentGeneration = generation.current
    try {
      const result = await readPage(`?before=${oldest.current}`)
      if (currentGeneration !== generation.current) return
      oldest.current = result.start
      setHasOlder(result.start > 0)
      setLines(previous => [...result.lines, ...previous])
      setError(null)
    } catch (reason) {
      console.error('Older activity log loading failed:', reason)
      setError(reason instanceof Error ? reason.message : '日志读取失败')
    } finally { setLoadingOlder(false) }
  }

  async function clearDisplay() {
    if (clearingNow.current) return
    clearingNow.current = true
    generation.current++
    setClearing(true)
    try {
      const result = await readPage('')
      cursor.current = result.end
      oldest.current = result.end
      setHasOlder(false)
      setLines([])
      following.current = true
      try {
        sessionStorage.setItem(clearedThroughKey, String(result.end))
        setError(null)
      } catch (reason) {
        console.error('Activity display position could not be saved:', reason)
        setError('清空后的显示位置无法保存到浏览器')
      }
    } catch (reason) {
      console.error('Activity display could not be cleared:', reason)
      setError(reason instanceof Error ? reason.message : '清空显示失败')
    } finally {
      clearingNow.current = false
      setClearing(false)
    }
  }

  return <Stack spacing={2} sx={{ p: 2 }}>
    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
      <Typography variant="h5">Log</Typography>
      <Stack direction="row" sx={{ alignItems: 'center' }}>
        <Button disabled={clearing || loadingOlder} onClick={() => { void clearDisplay() }}>清空显示</Button>
        <FormControlLabel label="记录" control={<Switch checked={enabled} disabled={changing}
          onChange={(_, checked) => { void toggle(checked) }} />} />
      </Stack>
    </Stack>
    {error && <Alert severity="error">{error}</Alert>}
    {hasOlder && <Button disabled={loadingOlder || clearing} onClick={() => { void loadOlder() }}>加载更早记录</Button>}
    <Box ref={output} role="log" aria-live="polite" onScroll={event => {
      const element = event.currentTarget
      following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80
    }} sx={{ p: 2, bgcolor: 'grey.900', color: 'grey.100', overflow: 'auto',
      minHeight: 120, maxHeight: 'min(60dvh, 500px)', fontFamily: 'monospace', fontSize: 13 }}>
      {lines.map((line, index) => <Box key={index} sx={{ whiteSpace: 'pre',
        color: /\[错误详情\]|^\s+\| |HTTP [45]\d\d|全部失败|失败 \d+ 张/.test(line)
          ? 'error.light'
          : /\((?:pixiv|twitter)\)/.test(line) ? 'info.light' : undefined }}>{line}</Box>)}
    </Box>
  </Stack>
}
