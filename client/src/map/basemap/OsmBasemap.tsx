import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { MouseEventHandler, ReactNode } from 'react'
import { Box, Typography } from '@mui/material'
import { dragRotation, projectCoordinate } from './viewport'
import type { Point } from './viewport'
import { worldImageryService } from './satelliteImagery'
import { BasemapRenderer } from './BasemapRenderer'
import type { BasemapData, BasemapLayer, BasemapStyle, MapPointer } from './BasemapRenderer'
import { mapRotationFromOrientation, smoothMapRotation } from './deviceHeading'
import MapNavControls, { BasemapSatelliteControl } from './MapNavControls'
import { recordActivity } from '../../activity'

const defaultRotation = 34

export interface OsmBasemapRenderArgs {
  navControls: ReactNode
  satelliteControl: ReactNode
  controls: ReactNode
}

interface Props {
  data: BasemapData
  mapStyle?: BasemapStyle
  attachLayer?: (map: BasemapRenderer) => BasemapLayer
  onError?: (message: string) => void
  onContextMenu?: MouseEventHandler<HTMLCanvasElement>
  chromeHidden?: boolean
  onDoubleClick?: () => void
  children?: (controls: ReactNode, parts: OsmBasemapRenderArgs) => ReactNode
}

export default function OsmBasemap({ data, mapStyle, attachLayer, onError, onContextMenu, chromeHidden = false, onDoubleClick, children }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const mapRef = useRef<BasemapRenderer | null>(null)
  const [rotation, setRotation] = useState(defaultRotation)
  const [directionState, setDirectionState] = useState<'off' | 'requesting' | 'active'>('off')
  const [directionError, setDirectionError] = useState<string | null>(null)
  const directionRequest = useRef(0)
  const [satelliteVisible, setSatelliteVisible] = useState(false)
  const [satelliteError, setSatelliteError] = useState(false)
  const [locationEnabled, setLocationEnabled] = useState(false)
  const [locationAttempt, setLocationAttempt] = useState(0)
  const [locationPoint, setLocationPoint] = useState<Point | null>(null)
  const [locationError, setLocationError] = useState<string | null>(null)
  const locationUnavailable = !window.isSecureContext ? '定位需要 HTTPS 或 localhost'
    : !navigator.geolocation ? '当前浏览器不支持定位' : null
  const locationWarning = locationUnavailable ?? locationError
  const initialize = useEffectEvent((map: BasemapRenderer) => {
    map.setSatelliteVisible(satelliteVisible, setSatelliteError)
    map.setRotation(rotation)
    map.fitInitial()
    map.setUserLocation(locationPoint)
  })
  const reportError = useEffectEvent((message: string) => onError?.(message))
  const isChromeHidden = useEffectEvent(() => chromeHidden)
  const handleDoubleClick = useEffectEvent(() => onDoubleClick?.())
  const directionFollowing = useEffectEvent(() => directionState !== 'off')
  const stopDirectionFollowing = useEffectEvent(() => { void changeDirection(false) })

  useEffect(() => () => { directionRequest.current++ }, [])

  async function changeDirection(checked: boolean) {
    const request = ++directionRequest.current
    setDirectionError(null)
    if (!checked) {
      setDirectionState('off')
      return
    }
    if (!window.isSecureContext || typeof DeviceOrientationEvent === 'undefined') {
      setDirectionError(!window.isSecureContext ? '方向对齐需要 HTTPS 或 localhost' : '当前浏览器不支持设备方向')
      return
    }
    setDirectionState('requesting')
    try {
      const orientation = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
        requestPermission?: (absolute?: boolean) => Promise<PermissionState>
      }
      if (orientation.requestPermission && await orientation.requestPermission(true) !== 'granted') {
        if (request === directionRequest.current) {
          setDirectionState('off')
          setDirectionError('设备方向权限被拒绝，请在浏览器中允许访问')
        }
        return
      }
      if (request === directionRequest.current) setDirectionState('active')
    } catch (reason) {
      if (request !== directionRequest.current) return
      console.error('Device orientation permission failed:', reason)
      setDirectionState('off')
      setDirectionError('无法请求设备方向权限，请检查浏览器设置')
    }
  }

  useEffect(() => {
    if (directionState !== 'active') return
    const request = directionRequest.current
    let lastReading: DeviceOrientationEvent | null = null
    let target: number | null = null
    let frame: number | null = null
    let previousTime = 0
    let current = mapRef.current?.view?.rotation ?? defaultRotation
    const animate = (time: number) => {
      frame = null
      if (target === null || request !== directionRequest.current) return
      const next = smoothMapRotation(current, target, time - previousTime)
      previousTime = time
      current = mapRef.current?.setRotation(next) ?? next
      setRotation(current)
      const remaining = ((target - next + 180) % 360 + 360) % 360 - 180
      if (Math.abs(remaining) > 0.000001) {
        frame = window.requestAnimationFrame(animate)
      }
    }
    const update = (reading: DeviceOrientationEvent | null) => {
      if (!reading || request !== directionRequest.current) return
      const screenAngle = window.screen.orientation?.angle
        ?? (typeof window.orientation === 'number' ? window.orientation : 0)
      const angle = mapRotationFromOrientation(reading, screenAngle)
      if (angle === null) return
      lastReading = reading
      window.clearTimeout(timeout)
      target = angle
      if (frame === null) {
        previousTime = performance.now()
        frame = window.requestAnimationFrame(animate)
      }
    }
    const receive = (event: DeviceOrientationEvent) => update(event)
    const screenChanged = () => update(lastReading)
    const timeout = window.setTimeout(() => {
      if (request !== directionRequest.current) return
      setDirectionState('off')
      setDirectionError('未能获取设备的指南针方向，请检查传感器和浏览器权限')
    }, 8000)
    window.addEventListener('deviceorientation', receive)
    window.addEventListener('deviceorientationabsolute', receive)
    window.screen.orientation?.addEventListener('change', screenChanged)
    return () => {
      window.clearTimeout(timeout)
      if (frame !== null) window.cancelAnimationFrame(frame)
      window.removeEventListener('deviceorientation', receive)
      window.removeEventListener('deviceorientationabsolute', receive)
      window.screen.orientation?.removeEventListener('change', screenChanged)
    }
  }, [directionState])

  useEffect(() => {
    mapRef.current?.setSatelliteVisible(satelliteVisible, setSatelliteError)
  }, [satelliteVisible])

  useEffect(() => {
    mapRef.current?.setUserLocation(locationPoint)
  }, [locationPoint])

  useEffect(() => {
    if (!locationEnabled || locationUnavailable) return
    let active = true
    let watchId: number | undefined
    let receivedFix = false
    const geolocation = navigator.geolocation
    const stop = () => {
      if (watchId !== undefined) geolocation.clearWatch(watchId)
      watchId = undefined
    }
    const request = (enableHighAccuracy: boolean) => {
      const id = geolocation.watchPosition(({ coords }) => {
        if (!active || watchId !== id) return
        try {
          const point = projectCoordinate(coords.latitude, coords.longitude)
          receivedFix = true
          setLocationPoint(point)
          setLocationError(null)
        } catch {
          setLocationError('浏览器返回的定位坐标无效')
        }
      }, ({ code }) => {
        if (!active || watchId !== id) return
        if (!receivedFix && enableHighAccuracy && (code === 2 || code === 3)) {
          stop()
          request(false)
          return
        }
        if (code === 1) {
          stop()
          setLocationPoint(null)
        }
        setLocationError(code === 1 ? '定位权限被拒绝，请在浏览器中允许定位'
          : code === 3 ? '定位超时，请重试' : '定位服务未能提供位置，请检查设备的定位设置')
      }, { enableHighAccuracy, timeout: enableHighAccuracy ? 8_000 : 7_000 })
      watchId = id
    }
    request(true)
    return () => { active = false; stop() }
  }, [locationEnabled, locationAttempt, locationUnavailable])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let map: BasemapRenderer
    let layer: BasemapLayer | undefined
    try {
      map = new BasemapRenderer(canvas, data, mapStyle)
      layer = attachLayer?.(map)
      map.setLayer(layer)
    } catch (reason) {
      console.error('OSM rendering failed:', reason)
      reportError(reason instanceof Error ? reason.message : 'OSM 地图绘制失败')
      return
    }
    mapRef.current = map
    let drag: { id: number; type: string; x: number; y: number; startX: number; startY: number; moved: boolean } | null = null
    let secondTouch: (Point & { id: number }) | null = null
    let lastTap: { time: number; x: number; y: number } | null = null
    let touchRotation = 0
    let touchRotating = false
    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect()
      map.resize(width, height, window.devicePixelRatio || 1)
    }
    const pointer = (event: MouseEvent): MapPointer => {
      const bounds = canvas.getBoundingClientRect()
      return {
        screen: { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
        client: { x: event.clientX, y: event.clientY },
        dragging: Boolean(drag),
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
      }
    }
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return
      if (drag) {
        if (drag.type !== 'touch' || event.pointerType !== 'touch' || secondTouch) return
        event.preventDefault()
        canvas.setPointerCapture(event.pointerId)
        secondTouch = { id: event.pointerId, x: event.clientX, y: event.clientY }
        lastTap = null
        touchRotation = 0
        touchRotating = false
        drag.moved = true
        layer?.pointer?.(null)
        return
      }
      event.preventDefault()
      canvas.focus({ preventScroll: true })
      canvas.setPointerCapture(event.pointerId)
      drag = { id: event.pointerId, type: event.pointerType, x: event.clientX, y: event.clientY, startX: event.clientX,
        startY: event.clientY, moved: false }
      canvas.style.cursor = event.altKey ? 'crosshair' : 'grabbing'
      layer?.pointer?.(pointer(event))
    }
    const move = (event: PointerEvent) => {
      if (drag && secondTouch) {
        const touch = event.pointerId === drag.id ? drag : event.pointerId === secondTouch.id ? secondTouch : null
        if (!touch) return
        const previous = { x: secondTouch.x - drag.x, y: secondTouch.y - drag.y }
        const previousDistance = Math.max(1, Math.hypot(drag.x - secondTouch.x, drag.y - secondTouch.y))
        map.pan((event.clientX - touch.x) / 2, (event.clientY - touch.y) / 2)
        touch.x = event.clientX
        touch.y = event.clientY
        const distance = Math.max(1, Math.hypot(drag.x - secondTouch.x, drag.y - secondTouch.y))
        const { left, top } = canvas.getBoundingClientRect()
        const anchor = {
          x: (drag.x + secondTouch.x) / 2 - left,
          y: (drag.y + secondTouch.y) / 2 - top,
        }
        map.zoom(distance / previousDistance, anchor)
        const delta = dragRotation(previous, { x: secondTouch.x - drag.x, y: secondTouch.y - drag.y },
          { x: 0, y: 0 })
        const following = directionFollowing() && !touchRotating
        touchRotation = following ? touchRotation + delta : delta
        // Avoid cancelling compass alignment for slight pinch/pan angle jitter.
        if (touchRotation !== 0 && (!following || Math.abs(touchRotation) >= 2)) {
          if (following) {
            stopDirectionFollowing()
            touchRotating = true
          }
          setRotation(map.setRotation((map.view?.rotation ?? defaultRotation) + touchRotation, anchor))
          touchRotation = 0
        }
        return
      }
      if (drag && drag.id !== event.pointerId) return
      layer?.pointer?.(pointer(event))
      if (!drag) return
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4) drag.moved = true
      if (event.altKey) {
        if (!directionFollowing()) {
          const bounds = canvas.getBoundingClientRect()
          const delta = dragRotation({ x: drag.x, y: drag.y }, { x: event.clientX, y: event.clientY },
            { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 })
          setRotation(map.setRotation((map.view?.rotation ?? 0) + delta))
        }
      } else {
        map.pan(event.clientX - drag.x, event.clientY - drag.y)
      }
      canvas.style.cursor = event.altKey ? 'crosshair' : 'grabbing'
      drag.x = event.clientX
      drag.y = event.clientY
    }
    const end = (event: PointerEvent) => {
      if (drag && secondTouch) {
        if (event.pointerId === drag.id) {
          drag = { ...secondTouch, type: 'touch', startX: secondTouch.x, startY: secondTouch.y, moved: true }
        } else if (event.pointerId !== secondTouch.id) return
        secondTouch = null
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
        return
      }
      if (!drag || drag.id !== event.pointerId) return
      const clicked = event.type === 'pointerup' && !drag.moved
      if (drag.moved) lastTap = null
      drag = null
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
      canvas.style.cursor = 'grab'
      const point = event.type === 'pointerup' ? pointer(event) : null
      layer?.pointer?.(point)
      if (point && clicked) {
        if (isChromeHidden()) {
          const now = Date.now()
          if (lastTap && now - lastTap.time < 320
            && Math.hypot(point.client.x - lastTap.x, point.client.y - lastTap.y) < 28) {
            lastTap = null
            handleDoubleClick()
          } else {
            lastTap = { time: now, x: point.client.x, y: point.client.y }
            layer?.click?.(point)
          }
        } else {
          lastTap = null
          layer?.click?.(point)
        }
      }
    }
    const leave = () => {
      if (!drag) canvas.style.cursor = 'grab'
      layer?.pointer?.(null)
    }
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? map.size.height : 1
      const delta = Math.max(-1000, Math.min(1000, event.deltaY * unit))
      map.zoom(Math.exp(-delta * 0.0015), pointer(event).screen)
    }
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === '+' || event.key === '=') map.zoom(1.4)
      else if (event.key === '-') map.zoom(1 / 1.4)
      else if (event.key === 'Home') map.fit()
      else if (event.key === 'ArrowLeft') map.pan(60, 0)
      else if (event.key === 'ArrowRight') map.pan(-60, 0)
      else if (event.key === 'ArrowUp') map.pan(0, 60)
      else if (event.key === 'ArrowDown') map.pan(0, -60)
      else return
      event.preventDefault()
    }
    const layerKeyDown = (event: KeyboardEvent) => { if (!drag) layer?.keyDown?.(event) }
    resize()
    initialize(map)
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    window.addEventListener('resize', resize)
    window.addEventListener('keydown', layerKeyDown)
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerleave', leave)
    canvas.addEventListener('pointerup', end)
    canvas.addEventListener('pointercancel', end)
    canvas.addEventListener('lostpointercapture', end)
    canvas.addEventListener('wheel', wheel, { passive: false })
    canvas.addEventListener('keydown', keyDown)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
      window.removeEventListener('keydown', layerKeyDown)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerleave', leave)
      canvas.removeEventListener('pointerup', end)
      canvas.removeEventListener('pointercancel', end)
      canvas.removeEventListener('lostpointercapture', end)
      canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('keydown', keyDown)
      if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id)
      if (secondTouch && canvas.hasPointerCapture(secondTouch.id)) canvas.releasePointerCapture(secondTouch.id)
      canvas.style.cursor = 'grab'
      map.dispose()
      mapRef.current = null
    }
  }, [data, mapStyle, attachLayer])

  const satelliteControl = (
    <BasemapSatelliteControl
      satelliteVisible={satelliteVisible}
      satelliteError={satelliteError}
      onSatelliteChange={checked => {
        setSatelliteVisible(checked)
        setSatelliteError(false)
        recordActivity('地图设置', `卫星底图 ${checked ? '开启' : '关闭'}`)
      }}
      onRetrySatellite={() => mapRef.current?.retrySatellite()}
    />
  )

  const navControls = (
    <MapNavControls
      locationEnabled={locationEnabled}
      locationLoading={locationEnabled && !locationPoint && !locationWarning}
      locationWarning={locationWarning}
      canRetryLocation={!locationUnavailable}
      onLocationChange={checked => {
        setLocationPoint(null)
        setLocationError(null)
        setLocationEnabled(checked)
        recordActivity('地图设置', `定位 ${checked ? '开启' : '关闭'}`)
      }}
      onRetryLocation={() => {
        setLocationError(null)
        setLocationAttempt(value => value + 1)
      }}
      rotation={rotation}
      directionActive={directionState !== 'off'}
      directionError={directionError}
      onDirectionChange={checked => {
        void changeDirection(checked)
        recordActivity('地图设置', `对齐设备方向 ${checked ? '开启' : '关闭'}`)
      }}
      onRotationChange={value => {
        setRotation(mapRef.current?.setRotation(value) ?? value)
      }}
      onRotationCommit={value => {
        recordActivity('地图设置', `旋转 ${value} 度`)
      }}
      onResetRotation={() => {
        void changeDirection(false)
        setRotation(mapRef.current?.setRotation(defaultRotation) ?? defaultRotation)
        recordActivity('地图设置', '重置旋转')
      }}
      onZoomIn={() => mapRef.current?.zoom(1.4)}
      onZoomOut={() => mapRef.current?.zoom(1 / 1.4)}
      onFit={() => mapRef.current?.fit()}
    />
  )

  const controls = <>{satelliteControl}{navControls}</>

  return <Box sx={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden' }}>
    <canvas ref={canvasRef} tabIndex={0} onContextMenu={onContextMenu}
      aria-label="OSM 地图，可拖动、滚轮或双指缩放、Alt 拖动或双指旋转，也可用方向键和加减键操作"
      style={{ display: 'block', width: '100%', height: '100%', cursor: 'grab', touchAction: 'none' }} />
    {children ? children(controls, { navControls, satelliteControl, controls }) : <Box sx={{
      position: 'absolute', right: 16, top: 16, bgcolor: 'background.paper', width: 180, p: 1.5,
    }}>{controls}</Box>}
    <Box sx={{
      position: 'absolute',
      left: 12,
      bottom: 6,
      textShadow: '0 0 3px rgba(255, 255, 255, 0.9), 0 1px 2px rgba(255, 255, 255, 0.8)',
      transition: 'bottom 220ms cubic-bezier(0.4, 0, 0.2, 1)',
      '& a': { color: 'inherit', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } },
      '@media (max-width: 700px)': {
        left: 8,
        bottom: chromeHidden ? 4 : 'calc(60px + env(safe-area-inset-bottom))',
        maxWidth: 'calc(100vw - 16px)',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      },
    }}>
      <Typography variant="caption" sx={{
        fontSize: '0.7rem',
        color: 'text.secondary',
        '@media (max-width: 700px)': { fontSize: '0.625rem' },
      }}>
        © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
        {satelliteVisible && <> · 影像：<a href={worldImageryService} target="_blank" rel="noreferrer">
          Esri</a>、Vantor、Earthstar Geographics、GIS User Community</>}
      </Typography>
    </Box>
  </Box>
}
