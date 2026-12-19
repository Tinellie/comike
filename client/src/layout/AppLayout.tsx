import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Box, Button, LinearProgress } from '@mui/material'
import { Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { useGenreSettings } from '../genres/context'
import { recordActivity } from '../activity'
import ActivityWidget from './ActivityWidget'
import MobileBottomNav from './MobileBottomNav'
import { visibleNavItems } from './navItems'
import ScrollToTopButton from './ScrollToTopButton'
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
  const [scrollState, setScrollState] = useState<{ pathname: string; navHidden: boolean; showTop: boolean }>({
    pathname,
    navHidden: false,
    showTop: false,
  })

  const { primary, tools, admin } = useMemo(() => visibleNavItems(user), [user])
  const isMapPage = pathname === '/map'
  const chromeHidden = isMapPage && mapChromeHidden
  const scrollNavHidden = !isMapPage && scrollState.pathname === pathname && scrollState.navHidden
  const showScrollTop = !isMapPage && scrollState.pathname === pathname && scrollState.showTop
  const hideChrome = useCallback(() => setMapChromeHidden(true), [])
  const showChrome = useCallback(() => setMapChromeHidden(false), [])
  const outletContext = useMemo<AppLayoutOutletContext>(
    () => ({ chromeHidden, hideChrome, showChrome }),
    [chromeHidden, hideChrome, showChrome],
  )

  useEffect(() => {
    if (isMapPage) return
    let lastY = window.scrollY
    function onScroll() {
      const y = window.scrollY
      const showTop = y > 280
      const delta = y - lastY
      setScrollState(previous => {
        let navHidden = previous.pathname === pathname ? previous.navHidden : false
        if (y <= 56) {
          navHidden = false
        } else if (delta > 10 && y > 80) {
          navHidden = true
        } else if (delta < -10) {
          navHidden = false
        }
        if (previous.pathname === pathname && previous.navHidden === navHidden && previous.showTop === showTop) {
          return previous
        }
        return { pathname, navHidden, showTop }
      })
      if (Math.abs(delta) > 10 || y <= 56) {
        lastY = y
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [isMapPage, pathname])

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
        hidden={isMapPage ? chromeHidden : scrollNavHidden}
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
        <Suspense fallback={<LinearProgress aria-label="加载页面" sx={{ height: 2 }} />}>
          <Outlet context={outletContext} />
        </Suspense>
      </Box>

      <MobileBottomNav items={primary} hidden={chromeHidden} />
      <ScrollToTopButton visible={showScrollTop} />

      {user?.isAdmin && (
        <Suspense fallback={null}>
          <TwitterWarning key={user.id} />
        </Suspense>
      )}
      {user?.isAdmin && pathname !== '/dashboard' && <ActivityWidget key={user.id} />}
    </Box>
  )
}
