import { lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import AppLayout from './layout/AppLayout'
import AdminRoute from './auth/AdminRoute'

const Home = lazy(() => import('./pages/Home'))
const Map = lazy(() => import('./pages/Map'))
const Plan = lazy(() => import('./pages/Plan'))
const Hub = lazy(() => import('./pages/Hub'))
const Preview = lazy(() => import('./pages/Preview'))
const CorporatePreview = lazy(() => import('./pages/CorporatePreview'))
const Crawler = lazy(() => import('./pages/Crawler'))
const Login = lazy(() => import('./pages/Login'))
const Import = lazy(() => import('./pages/Import'))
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
          <Route path="corporate-preview" element={<CorporatePreview />} />
          <Route path="crawler" element={<Crawler />} />
          <Route path="dashboard" element={<Dashboard />} />
        </Route>
        <Route path="activity" element={<Navigate to="/" replace />} />
        <Route path="login" element={<Login />} />
        <Route path="*" element={null} />
      </Route>
    </Routes>
  )
}
