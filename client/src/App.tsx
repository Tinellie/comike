import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import AppLayout from './layout/AppLayout'
import Home from './pages/Home'
import Hub from './pages/Hub'
import Map from './pages/Map'
import Plan from './pages/Plan'
import Preview from './pages/Preview'
import Crawler from './pages/Crawler'
import Login from './pages/Login'
import AdminRoute from './auth/AdminRoute'
import Import from './pages/Import'
const Dashboard = lazy(() => import('./pages/Dashboard'))

export default function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Home />} />
        <Route path="map" element={<Map />} />
        <Route path="plan" element={<Plan />} />
        <Route path="plan/share/:shareToken" element={<Plan />} />
        <Route path="plan/user/:username" element={<Plan />} />
        <Route path="hub" element={<Hub />} />
        <Route element={<AdminRoute adminOnly={false} />}>
          <Route path="import" element={<Import />} />
        </Route>
        <Route element={<AdminRoute />}>
          <Route path="preview" element={<Preview />} />
          <Route path="crawler" element={<Crawler />} />
          <Route path="dashboard" element={<Suspense fallback={null}><Dashboard /></Suspense>} />
        </Route>
        <Route path="activity" element={<Navigate to="/" replace />} />
        <Route path="login" element={<Login />} />
        <Route path="*" element={null} />
      </Route>
    </Routes>
  )
}
