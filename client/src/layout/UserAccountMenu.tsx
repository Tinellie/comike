import { useState } from 'react'
import { Avatar, Button, Divider, ListItemText, ListSubheader, Menu, MenuItem, Tooltip } from '@mui/material'
import { NavLink, useLocation } from 'react-router-dom'
import type { AuthUser } from '../auth/context'
import { isNavItemActive } from './navItems'
import type { NavItem } from './navItems'

export interface UserAccountMenuProps {
  user: AuthUser | null
  loading: boolean
  loggingOut: boolean
  toolItems: readonly NavItem[]
  adminItems: readonly NavItem[]
  onSignOut: () => void
}

export default function UserAccountMenu({
  user,
  loading,
  loggingOut,
  toolItems,
  adminItems,
  onSignOut,
}: UserAccountMenuProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const { pathname } = useLocation()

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
          borderRadius: 1.5,
          px: 1.25,
          '&.active': { backgroundColor: 'rgba(255, 255, 255, 0.2)' },
        }}
      >
        Login
      </Button>
    )
  }

  const initial = user.username.trim().slice(0, 1).toUpperCase() || '?'

  function renderNavItems(items: readonly NavItem[]) {
    return items.map(item => {
      const active = isNavItemActive(item, pathname)
      return (
        <MenuItem
          key={item.to}
          component={NavLink}
          to={item.to}
          selected={active}
          onClick={() => setAnchor(null)}
          sx={{ minHeight: 38, fontSize: '0.875rem', fontWeight: active ? 700 : 400 }}
        >
          {item.label}
        </MenuItem>
      )
    })
  }

  return (
    <>
      <Tooltip title="账号与更多">
        <Button
          color="inherit"
          size="small"
          aria-label="账号与更多"
          aria-haspopup="menu"
          aria-expanded={Boolean(anchor)}
          onClick={event => setAnchor(event.currentTarget)}
          sx={{
            flexShrink: 0,
            textTransform: 'none',
            minWidth: 40,
            height: 40,
            px: { xs: 0.75, sm: 1 },
            gap: 0.75,
            borderRadius: 99,
          }}
        >
          <Avatar
            sx={{
              width: 28,
              height: 28,
              fontSize: '0.8rem',
              fontWeight: 700,
              bgcolor: 'rgba(255, 255, 255, 0.22)',
              color: 'inherit',
            }}
          >
            {initial}
          </Avatar>
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              maxWidth: 120,
            }}
          >
            {user.username}
          </span>
        </Button>
      </Tooltip>

      <Menu
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { minWidth: 196 } } }}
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

        {toolItems.length > 0 && [
          <Divider key="tools-divider" sx={{ my: 0.5 }} />,
          <ListSubheader key="tools-header" component="div" sx={{ lineHeight: '26px', fontSize: '0.75rem' }}>
            工具
          </ListSubheader>,
          ...renderNavItems(toolItems),
        ]}

        {adminItems.length > 0 && [
          <Divider key="admin-divider" sx={{ my: 0.5 }} />,
          <ListSubheader key="admin-header" component="div" sx={{ lineHeight: '26px', fontSize: '0.75rem' }}>
            管理后台
          </ListSubheader>,
          ...renderNavItems(adminItems),
        ]}

        <Divider sx={{ my: 0.5 }} />
        <MenuItem
          disabled={loggingOut}
          onClick={() => {
            setAnchor(null)
            onSignOut()
          }}
          sx={{ minHeight: 38, fontSize: '0.875rem', color: 'text.secondary' }}
        >
          {loggingOut ? '正在退出…' : '退出登录'}
        </MenuItem>
      </Menu>
    </>
  )
}
