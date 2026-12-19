import { AppBar, Box, Button, Toolbar, Typography } from '@mui/material'
import { NavLink } from 'react-router-dom'
import type { AuthUser } from '../auth/context'
import GenreMenu from '../genres/GenreMenu'
import type { NavItem } from './navItems'
import UserAccountMenu from './UserAccountMenu'

export interface TopNavBarProps {
  user: AuthUser | null
  authLoading: boolean
  loggingOut: boolean
  primaryItems: readonly NavItem[]
  toolItems: readonly NavItem[]
  adminItems: readonly NavItem[]
  onSignOut: () => void
  floating?: boolean
  hidden?: boolean
}

const navButtonSx = {
  flexShrink: 0,
  minHeight: 36,
  px: 1.75,
  borderRadius: 99,
  textTransform: 'none',
  fontWeight: 500,
  '&.active': {
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    fontWeight: 700,
  },
} as const

export default function TopNavBar({
  user,
  authLoading,
  loggingOut,
  primaryItems,
  toolItems,
  adminItems,
  onSignOut,
  floating = false,
  hidden = false,
}: TopNavBarProps) {
  return (
    <AppBar
      position={floating ? 'fixed' : 'static'}
      elevation={0}
      component="header"
      sx={floating ? {
        top: 0,
        left: 0,
        right: 0,
        transform: hidden ? 'translateY(-100%)' : 'translateY(0)',
        transition: 'transform 220ms cubic-bezier(0.4, 0, 0.2, 1)',
        pointerEvents: hidden ? 'none' : 'auto',
      } : undefined}
    >
      <Toolbar variant="dense" sx={{ minHeight: { xs: 52, md: 56 }, gap: { xs: 1, md: 2.5 }, px: { xs: 1.5, sm: 2.5 } }}>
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

        <Box
          component="nav"
          aria-label="主导航"
          sx={{
            display: { xs: 'none', md: 'flex' },
            alignItems: 'center',
            gap: 0.75,
            minWidth: 0,
          }}
        >
          {primaryItems.map(item => (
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
        </Box>

        <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
          <GenreMenu />
          <UserAccountMenu
            user={user}
            loading={authLoading}
            loggingOut={loggingOut}
            toolItems={toolItems}
            adminItems={adminItems}
            onSignOut={onSignOut}
          />
        </Box>
      </Toolbar>
    </AppBar>
  )
}
