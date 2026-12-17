import {
  Box, Divider, IconButton, List, ListItemButton, ListItemText, ListSubheader, SvgIcon, SwipeableDrawer, Typography,
} from '@mui/material'
import { NavLink, useLocation } from 'react-router-dom'
import type { AuthUser } from '../auth/context'
import { isNavItemActive } from './navItems'
import type { NavItem } from './navItems'

function CloseIcon() {
  return (
    <SvgIcon fontSize="small" viewBox="0 0 24 24">
      <path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
    </SvgIcon>
  )
}

export interface MobileNavDrawerProps {
  open: boolean
  user: AuthUser | null
  mainItems: readonly NavItem[]
  adminItems: readonly NavItem[]
  loggingOut: boolean
  onOpen: () => void
  onClose: () => void
  onSignOut: () => void
}

export default function MobileNavDrawer({
  open,
  user,
  mainItems,
  adminItems,
  loggingOut,
  onOpen,
  onClose,
  onSignOut,
}: MobileNavDrawerProps) {
  const { pathname } = useLocation()

  function renderNavList(items: readonly NavItem[]) {
    return items.map(item => {
      const active = isNavItemActive(item, pathname)
      return (
        <ListItemButton
          key={item.to}
          component={NavLink}
          to={item.to}
          end={item.end}
          selected={active}
          aria-current={active ? 'page' : undefined}
          onClick={onClose}
          sx={{
            mx: 1,
            my: 0.25,
            borderRadius: 1.5,
            minHeight: 44,
            '&.Mui-selected': {
              bgcolor: 'action.selected',
              '& .MuiListItemText-primary': { fontWeight: 700, color: 'primary.main' },
            },
          }}
        >
          <ListItemText primary={item.label} slotProps={{ primary: { variant: 'body2' } }} />
        </ListItemButton>
      )
    })
  }

  return (
    <SwipeableDrawer
      id="mobile-nav-drawer"
      anchor="left"
      open={open}
      onOpen={onOpen}
      onClose={onClose}
      disableDiscovery
      slotProps={{
        paper: {
          sx: {
            width: 'min(264px, 80vw)',
            display: 'flex',
            flexDirection: 'column',
          },
        },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, py: 1.25 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
            Comike
          </Typography>
          {user && (
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
              {user.username}{user.isAdmin ? ' · 管理员' : ''}
            </Typography>
          )}
        </Box>
        <IconButton size="small" aria-label="关闭菜单" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </Box>

      <Divider />

      <Box component="nav" aria-label="移动端导航" sx={{ flex: 1, overflowY: 'auto', py: 0.5 }}>
        <List dense disablePadding>
          {renderNavList(mainItems)}
        </List>

        {adminItems.length > 0 && (
          <>
            <Divider sx={{ my: 1 }} />
            <List
              dense
              disablePadding
              subheader={
                <ListSubheader component="div" sx={{ lineHeight: '28px', bgcolor: 'transparent' }}>
                  管理
                </ListSubheader>
              }
            >
              {renderNavList(adminItems)}
            </List>
          </>
        )}
      </Box>

      <Divider />

      <List dense disablePadding sx={{ py: 0.5 }}>
        {user ? (
          <ListItemButton
            disabled={loggingOut}
            onClick={() => {
              onClose()
              onSignOut()
            }}
            sx={{ mx: 1, borderRadius: 1.5, minHeight: 44 }}
          >
            <ListItemText
              primary={loggingOut ? '正在退出…' : '退出登录'}
              slotProps={{ primary: { variant: 'body2', color: 'text.secondary' } }}
            />
          </ListItemButton>
        ) : (
          <ListItemButton
            component={NavLink}
            to="/login"
            onClick={onClose}
            sx={{ mx: 1, borderRadius: 1.5, minHeight: 44 }}
          >
            <ListItemText primary="登录" slotProps={{ primary: { variant: 'body2' } }} />
          </ListItemButton>
        )}
      </List>
    </SwipeableDrawer>
  )
}
