import { AppBar, Box, Button, Divider, IconButton, SvgIcon, Toolbar, Typography } from '@mui/material'
import { NavLink, useLocation } from 'react-router-dom'
import type { AuthUser } from '../auth/context'
import GenreMenu from '../genres/GenreMenu'
import { pageTitleFor } from './navItems'
import type { NavItem } from './navItems'
import UserAccountMenu from './UserAccountMenu'

function MenuIcon() {
  return (
    <SvgIcon fontSize="medium" viewBox="0 0 24 24">
      <path d="M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z" />
    </SvgIcon>
  )
}

export interface TopNavBarProps {
  user: AuthUser | null
  authLoading: boolean
  loggingOut: boolean
  mainItems: readonly NavItem[]
  adminItems: readonly NavItem[]
  drawerOpen: boolean
  onOpenDrawer: () => void
  onSignOut: () => void
}

const navButtonSx = {
  flexShrink: 0,
  minHeight: 36,
  px: 1.5,
  borderRadius: 1.5,
  textTransform: 'none',
  fontWeight: 500,
  '&.active': {
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    fontWeight: 700,
  },
} as const

export default function TopNavBar({
  user,
  authLoading,
  loggingOut,
  mainItems,
  adminItems,
  drawerOpen,
  onOpenDrawer,
  onSignOut,
}: TopNavBarProps) {
  const { pathname } = useLocation()
  const currentTitle = pageTitleFor(pathname)

  return (
    <AppBar position="static" elevation={0} component="header">
      <Toolbar variant="dense" sx={{ minHeight: { xs: 52, md: 56 }, gap: { xs: 0.5, md: 2 }, px: { xs: 1, sm: 2 } }}>
        <IconButton
          color="inherit"
          edge="start"
          aria-label="打开导航菜单"
          aria-expanded={drawerOpen}
          aria-controls="mobile-nav-drawer"
          onClick={onOpenDrawer}
          sx={{ display: { xs: 'inline-flex', md: 'none' }, width: 44, height: 44 }}
        >
          <MenuIcon />
        </IconButton>

        <Typography
          variant="h6"
          component={NavLink}
          to="/"
          sx={{
            flexShrink: 0,
            color: 'inherit',
            textDecoration: 'none',
            fontWeight: 700,
            letterSpacing: '0.01em',
          }}
        >
          Comike
        </Typography>

        {currentTitle && (
          <Typography
            variant="body2"
            noWrap
            sx={{
              display: { xs: 'inline', md: 'none' },
              opacity: 0.85,
              ml: 0.25,
              minWidth: 0,
            }}
          >
            · {currentTitle}
          </Typography>
        )}

        <Box
          component="nav"
          aria-label="主导航"
          sx={{
            display: { xs: 'none', md: 'flex' },
            alignItems: 'center',
            gap: 0.5,
            minWidth: 0,
          }}
        >
          {mainItems.map(item => (
            <Button
              key={item.to}
              component={NavLink}
              to={item.to}
              end={item.end}
              color="inherit"
              size="small"
              sx={navButtonSx}
            >
              {item.label}
            </Button>
          ))}

          {adminItems.length > 0 && (
            <>
              <Divider orientation="vertical" flexItem sx={{ borderColor: 'rgba(255,255,255,0.4)', my: 1, mx: 0.75 }} />
              {adminItems.map(item => (
                <Button
                  key={item.to}
                  component={NavLink}
                  to={item.to}
                  end={item.end}
                  color="inherit"
                  size="small"
                  sx={navButtonSx}
                >
                  {item.label}
                </Button>
              ))}
            </>
          )}
        </Box>

        <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0 }}>
          <UserAccountMenu
            user={user}
            loading={authLoading}
            loggingOut={loggingOut}
            onSignOut={onSignOut}
          />
          <GenreMenu />
        </Box>
      </Toolbar>
    </AppBar>
  )
}
