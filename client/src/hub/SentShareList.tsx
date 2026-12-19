import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Box, IconButton, MenuItem, Stack, SvgIcon, Switch,
  TextField, Tooltip, Typography,
} from '@mui/material'
import { SHARE_PERMISSION_OPTIONS } from './api'
import type { PlanSharePermission, SentShareSummary } from './api'

function CopyIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2m0 16H8V7h11z" />
    </SvgIcon>
  )
}

function CheckIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
    </SvgIcon>
  )
}

function OpenIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M19 19H5V5h7V3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2v-7h-2zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3z" />
    </SvgIcon>
  )
}

function DeleteIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z" />
    </SvgIcon>
  )
}

export interface SentShareListProps {
  items: SentShareSummary[]
  onUpdate: (shareId: string, patch: { name?: string; permission?: PlanSharePermission; active?: boolean }) => void
  onDelete: (shareId: string) => void
  onCopyError: (message: string) => void
}

function SentShareRow({
  item,
  onUpdate,
  onDelete,
  onCopyError,
}: {
  item: SentShareSummary
  onUpdate: SentShareListProps['onUpdate']
  onDelete: SentShareListProps['onDelete']
  onCopyError: SentShareListProps['onCopyError']
}) {
  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState(item.name)
  const [copied, setCopied] = useState(false)

  function commitName() {
    setEditingName(false)
    const trimmed = draftName.trim()
    if (!trimmed) {
      setDraftName(item.name)
      return
    }
    if (trimmed !== item.name) {
      onUpdate(item.id, { name: trimmed })
    }
  }

  async function handleCopy() {
    const url = `${window.location.origin}/plan/share/${item.token}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      onCopyError(`请手动复制：${url}`)
    }
  }

  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1}
      sx={{
        alignItems: { xs: 'stretch', sm: 'center' },
        px: 1.5,
        py: 1,
        borderBottom: '1px solid',
        borderColor: 'divider',
        opacity: item.active ? 1 : 0.6,
        '&:last-of-type': { borderBottom: 'none' },
      }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        {editingName ? (
          <TextField
            size="small"
            autoFocus
            fullWidth
            value={draftName}
            onChange={event => setDraftName(event.target.value)}
            onBlur={commitName}
            onKeyDown={event => {
              if (event.key === 'Enter') commitName()
              if (event.key === 'Escape') {
                setDraftName(item.name)
                setEditingName(false)
              }
            }}
            slotProps={{ htmlInput: { maxLength: 80 } }}
            sx={{ maxWidth: 260, '& .MuiInputBase-input': { py: 0.5, fontSize: '0.875rem' } }}
          />
        ) : (
          <Tooltip title="点击修改名称">
            <Typography
              variant="body2"
              onClick={() => { setDraftName(item.name); setEditingName(true) }}
              sx={{
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-block',
                maxWidth: '100%',
                '&:hover': { color: 'primary.main' },
              }}
              noWrap
            >
              {item.name}
            </Typography>
          </Tooltip>
        )}
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
          {item.eventLabel}
        </Typography>
      </Box>

      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <TextField
          select
          size="small"
          aria-label={`${item.name} 权限`}
          value={item.permission}
          onChange={event => onUpdate(item.id, { permission: event.target.value as PlanSharePermission })}
          sx={{ minWidth: 108, '& .MuiInputBase-input': { py: 0.5, fontSize: '0.8125rem' } }}
        >
          {SHARE_PERMISSION_OPTIONS.map(option => (
            <MenuItem key={option.value} value={option.value}>
              {option.label}
            </MenuItem>
          ))}
        </TextField>

        <Tooltip title={item.active ? '停用链接' : '启用链接'}>
          <Switch
            size="small"
            checked={item.active}
            slotProps={{ input: { 'aria-label': item.active ? `停用 ${item.name}` : `启用 ${item.name}` } }}
            onChange={(_, checked) => onUpdate(item.id, { active: checked })}
          />
        </Tooltip>

        <Tooltip title={copied ? '已复制' : '复制链接'}>
          <IconButton
            size="small"
            aria-label={`复制 ${item.name} 链接`}
            color={copied ? 'success' : 'default'}
            onClick={() => { void handleCopy() }}
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </IconButton>
        </Tooltip>

        <Tooltip title="打开链接">
          <IconButton
            size="small"
            component={Link}
            to={`/plan/share/${item.token}`}
            aria-label={`打开 ${item.name}`}
          >
            <OpenIcon />
          </IconButton>
        </Tooltip>

        <Tooltip title="删除分享">
          <IconButton
            size="small"
            aria-label={`删除 ${item.name}`}
            onClick={() => onDelete(item.id)}
            sx={{ color: 'text.secondary', '&:hover': { color: 'error.main' } }}
          >
            <DeleteIcon />
          </IconButton>
        </Tooltip>
      </Stack>
    </Stack>
  )
}

export default function SentShareList({ items, onUpdate, onDelete, onCopyError }: SentShareListProps) {
  if (!items.length) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 3 }}>
        暂无记录
      </Typography>
    )
  }

  return (
    <Box
      sx={{
        borderRadius: 2,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
        overflow: 'hidden',
      }}
    >
      {items.map(item => (
        <SentShareRow
          key={item.id}
          item={item}
          onUpdate={onUpdate}
          onDelete={onDelete}
          onCopyError={onCopyError}
        />
      ))}
    </Box>
  )
}
