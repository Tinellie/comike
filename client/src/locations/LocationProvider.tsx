import { useCallback, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { LocationContext } from './context'

const storageKey = 'comike.islandKanaAnnotation'

function readSetting() {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved === null) return false
    const value: unknown = JSON.parse(saved)
    if (typeof value !== 'boolean') throw new Error('Invalid Island Code annotation setting')
    return value
  } catch (error) { console.error('Island Code annotation setting could not be read:', error) }
  return false
}

export default function LocationProvider({ children }: { children: ReactNode }) {
  const [annotateKana, setAnnotation] = useState(readSetting)
  const [error, setError] = useState<string | null>(null)
  const setAnnotateKana = useCallback((enabled: boolean) => {
    setAnnotation(enabled)
    try {
      localStorage.setItem(storageKey, JSON.stringify(enabled))
      setError(null)
    } catch (reason) {
      console.error('Island Code annotation setting could not be saved:', reason)
      setError('假名注音设置无法保存到浏览器')
    }
  }, [])
  const value = useMemo(() => ({ annotateKana, setAnnotateKana, error }), [annotateKana, setAnnotateKana, error])
  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>
}
