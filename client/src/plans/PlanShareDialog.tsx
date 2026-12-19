import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Alert, Box, Button, ButtonBase, Dialog, DialogActions, DialogContent,
  DialogTitle, Drawer, Stack, TextField, Typography, useMediaQuery, useTheme,
} from '@mui/material'
import { createPlanShare, SHARE_PERMISSION_OPTIONS } from '../hub/api'
import type { PlanSharePermission, SentShareSummary } from '../hub/api'

export interface PlanShareDialogProps {
  open: boolean
  planId: string
  defaultName: string
  onClose: () => void
}

export default function PlanShareDialog({ open, planId, defaultName, onClose }: PlanShareDialogProps) {
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'))
  const [name, setName] = useState(defaultName)
  const [permission, setPermission] = useState<PlanSharePermission>('read')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<SentShareSummary | null>(null)
  const [copied, setCopied] = useState(false)

  const shareUrl = created ? `${window.location.origin}/plan/share/${created.token}` : ''

  async function handleCopy(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setError(`请手动复制：${url}`)
    }
  }

  async function handleCreate() {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('请填写分享名称')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const share = await createPlanShare(planId, trimmed, permission)
      setCreated(share)
      const url = `${window.location.origin}/plan/share/${share.token}`
      try {
        await navigator.clipboard.writeText(url)
        setCopied(true)
      } catch {
        // User can still copy manually from the dialog.
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '创建分享失败')
    } finally {
      setSubmitting(false)
    }
  }

  const body = created ? (
    <Stack spacing={1.5}>
      <Alert severity="success">
        {copied ? '已生成并复制链接' : '已生成分享链接'}
      </Alert>
      <TextField
        size="small"
        label="分享链接"
        value={shareUrl}
        slotProps={{ input: { readOnly: true } }}
        onFocus={event => event.target.select()}
      />
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Button component={Link} to="/hub" size="small" onClick={onClose}>
          前往 Hub 管理
        </Button>
        <Button size="small" variant="contained" onClick={() => { void handleCopy(shareUrl) }}>
          {copied ? '已复制' : '复制链接'}
        </Button>
      </Stack>
    </Stack>
  ) : (
    <Stack spacing={1.5}>
      <TextField
        label="分享名称"
        size="small"
        fullWidth
        value={name}
        onChange={event => setName(event.target.value)}
        slotProps={{ htmlInput: { maxLength: 80 } }}
      />

      <Stack spacing={0.75}>
        <Typography variant="caption" color="text.secondary">访问权限</Typography>
        <Stack spacing={0.75}>
          {SHARE_PERMISSION_OPTIONS.map(option => {
            const active = permission === option.value
            return (
              <ButtonBase
                key={option.value}
                onClick={() => setPermission(option.value)}
                aria-pressed={active}
                sx={{
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  px: 1.5,
                  py: 1,
                  borderRadius: 1.5,
                  border: '1px solid',
                  borderColor: active ? 'primary.main' : 'divider',
                  bgcolor: active ? 'action.selected' : 'transparent',
                  textAlign: 'left',
                  transition: 'border-color 120ms ease, background-color 120ms ease',
                }}
              >
                <Typography variant="body2" sx={{ fontWeight: active ? 700 : 500, color: active ? 'primary.main' : 'text.primary' }}>
                  {option.label}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {option.hint}
                </Typography>
              </ButtonBase>
            )
          })}
        </Stack>
      </Stack>

      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  )

  if (isMobile) {
    return (
      <Drawer
        anchor="bottom"
        open={open}
        onClose={onClose}
        slotProps={{ paper: { sx: { borderRadius: '16px 16px 0 0' } } }}
      >
        <Box sx={{ display: 'flex', justifyContent: 'center', pt: 1 }}>
          <Box sx={{ width: 36, height: 4, borderRadius: 2, bgcolor: 'divider' }} />
        </Box>
        <Stack spacing={1.5} sx={{ p: 2, pb: 'calc(16px + env(safe-area-inset-bottom))' }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>分享 Plan</Typography>
          {body}
          {!created && (
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', pt: 0.5 }}>
              <Button onClick={onClose} size="small">取消</Button>
              <Button variant="contained" size="small" disabled={submitting} onClick={() => { void handleCreate() }}>
                {submitting ? '生成中…' : '生成链接'}
              </Button>
            </Stack>
          )}
        </Stack>
      </Drawer>
    )
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ pb: 1, fontWeight: 700 }}>分享 Plan</DialogTitle>
      <DialogContent sx={{ pt: '8px !important' }}>
        {body}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} size="small">{created ? '关闭' : '取消'}</Button>
        {!created && (
          <Button variant="contained" size="small" disabled={submitting} onClick={() => { void handleCreate() }}>
            {submitting ? '生成中…' : '生成链接'}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  )
}
