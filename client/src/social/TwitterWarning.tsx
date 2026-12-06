import { useEffect, useRef, useState } from 'react'
import { Alert, Snackbar } from '@mui/material'
import { adminRequest } from './twitterAccounts'
import type { TwitterAccountStatus } from './twitterAccounts'

export default function TwitterWarning() {
  const [warning, setWarning] = useState(false)
  const latest = useRef(0)
  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function poll() {
      try {
        const accounts = await adminRequest<TwitterAccountStatus[]>('/twitter-accounts', { signal: controller.signal })
        if (controller.signal.aborted) return
        const timestamp = Math.max(0, ...accounts.map(account => account.warningAt ? Date.parse(account.warningAt) : 0))
        if (timestamp > latest.current && timestamp > Date.now() - 30_000) setWarning(true)
        latest.current = Math.max(latest.current, timestamp)
      } catch (error) {
        if (!controller.signal.aborted) console.error('Twitter account status failed:', error)
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => { void poll() }, 3000)
      }
    }
    void poll()
    return () => { controller.abort(); if (timer) clearTimeout(timer) }
  }, [])
  return <Snackbar open={warning} autoHideDuration={10_000} onClose={() => setWarning(false)}
    anchorOrigin={{ vertical: 'top', horizontal: 'right' }}>
    <Alert severity="error" onClose={() => setWarning(false)}>Twitter 请求受到限流，账户已进入冷却</Alert>
  </Snackbar>
}
