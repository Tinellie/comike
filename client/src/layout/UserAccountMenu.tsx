import { useState } from 'react'
import { Button, Divider, ListItemText, Menu, MenuItem, SvgIcon } from '@mui/material'
import { NavLink } from 'react-router-dom'
import type { AuthUser } from '../auth/context'

function ChevronDownIcon() {
  return (
    <SvgIcon fontSize="small" viewBox="0 0 24 24">
      <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
    </SvgIcon>
  )
}

export interface UserAccountMenuProps {
  user: AuthUser | null
  loading: boolean
  loggingOut: boolean
  onSignOut: () => void
}

export default function UserAccountMenu({ user, loading, loggingOut, onSignOut }: UserAccountMenuProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)

  if (!user) {
    return (
      <Button
        component={NavLink}
        to="/login"
        color="inherit"
        size="small"
        disabled={loading}
        sx={{
          flexShrink: 0,
          textTransform: 'none',
          '&.active': { backgroundColor: 'rgba(255, 255, 255, 0.18)' },
        }}
      >
        Login
      </Button>
    )
  }

  return (
    <>
      <Button
        color="inherit"
        size="small"
        aria-label="账号菜单"
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        endIcon={<ChevronDownIcon />}
        onClick={event => setAnchor(event.currentTarget)}
        sx={{
          flexShrink: 0,
          textTransform: 'none',
          maxWidth: { xs: 128, sm: 180 },
          minWidth: 0,
          px: 1,
          '& .MuiButton-endIcon': { ml: 0.25 },
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {user.username}
        </span>
      </Button>

      <Menu
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { minWidth: 168 } } }}
      >
        <MenuItem disabled sx={{ opacity: '1 !important', py: 0.75 }}>
          <ListItemText
            primary={user.username}
            secondary={user.isAdmin ? '管理员' : '普通用户'}
            slotProps={{
              primary: { variant: 'body2', sx: { fontWeight: 600 } },
              secondary: { variant: 'caption' },
            }}
          />
        </MenuItem>
        <Divider sx={{ my: 0.5 }} />
        <MenuItem
          disabled={loggingOut}
          onClick={() => {
            setAnchor(null)
            onSignOut()
          }}
        >
          {loggingOut ? '正在退出…' : '退出登录'}
        </MenuItem>
      </Menu>
    </>
  )
}
