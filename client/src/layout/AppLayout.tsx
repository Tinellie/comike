import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Box, Button } from '@mui/material'
import { Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { useGenreSettings } from '../genres/context'
import { recordActivity } from '../activity'
import ActivityWidget from './ActivityWidget'
import MobileBottomNav from './MobileBottomNav'
import { visibleNavItems } from './navItems'
import TopNavBar from './TopNavBar'

const TwitterWarning = lazy(() => import('../social/TwitterWarning'))

export interface AppLayoutOutletContext {
  chromeHidden: boolean
  hideChrome: () => void
  showChrome: () => void
}

export default function AppLayout() {
  const { user, loading, error, logout, refresh } = useAuth()
  const genres = useGenreSettings()
  const { pathname } = useLocation()
  const previous = useRef<string | null>(null)
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const [loggingOut, setLoggingOut] = useState(false)
  const [mapChromeHidden, setMapChromeHidden] = useState(false)

  const { primary, tools, admin } = useMemo(() => visibleNavItems(user), [user])
  const isMapPage = pathname === '/map'
  const chromeHidden = isMapPage && mapChromeHidden
  const hideChrome = useCallback(() => setMapChromeHidden(true), [])
  const showChrome = useCallback(() => setMapChromeHidden(false), [])
  const outletContext = useMemo<AppLayoutOutletContext>(
    () => ({ chromeHidden, hideChrome, showChrome }),
    [chromeHidden, hideChrome, showChrome],
  )

  useEffect(() => {
    if (loading || previous.current === pathname) return
    recordActivity(previous.current === null ? '访问网站' : '切换页面', pathname)
    previous.current = pathname
  }, [loading, pathname])

  async function signOut() {
    setLoggingOut(true)
    setLogoutError(null)
    try {
      await logout()
    } catch (reason) {
      console.error('Logout failed:', reason)
      setLogoutError(reason instanceof Error ? reason.message : '退出失败，请重试')
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <Box sx={{ minHeight: '100dvh' }}>
      <TopNavBar
        user={user}
        authLoading={loading}
        loggingOut={loggingOut}
        primaryItems={primary}
        toolItems={tools}
        adminItems={admin}
        onSignOut={() => { void signOut() }}
        floating={isMapPage}
        hidden={chromeHidden}
      />

      {error && (
        <Alert severity="error" action={<Button onClick={() => { void refresh() }}>重试</Button>}>
          {error}
        </Alert>
      )}
      {logoutError && (
        <Alert severity="error" onClose={() => setLogoutError(null)}>
          {logoutError}
        </Alert>
      )}
      {genres.enabled && genres.error && (
        <Alert severity="warning" action={<Button onClick={genres.retry}>重试</Button>}>
          {genres.error}
        </Alert>
      )}

      <Box
        component="main"
        sx={{
          pb: isMapPage ? 0 : { xs: 'calc(56px + env(safe-area-inset-bottom))', md: 0 },
        }}
      >
        <Outlet context={outletContext} />
      </Box>

      <MobileBottomNav items={primary} hidden={chromeHidden} />

      {user?.isAdmin && (
        <Suspense fallback={null}>
          <TwitterWarning key={user.id} />
        </Suspense>
      )}
      {user?.isAdmin && pathname !== '/dashboard' && <ActivityWidget key={user.id} />}
    </Box>
  )
}
