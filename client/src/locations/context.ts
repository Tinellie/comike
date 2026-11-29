import { createContext, useContext } from 'react'

export interface LocationSettings {
  annotateKana: boolean
  setAnnotateKana: (enabled: boolean) => void
  error: string | null
}

export const LocationContext = createContext<LocationSettings | null>(null)

export function useLocationSettings() {
  const value = useContext(LocationContext)
  if (!value) throw new Error('LocationProvider is missing')
  return value
}
