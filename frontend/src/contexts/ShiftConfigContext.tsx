import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { getShiftConfigs, setShiftConfigs, subscribeShiftConfigs } from '../data/shiftConfigStore'
import { describeApiError } from '../lib/api'
import { listShiftConfigs } from '../lib/masterApi'
import type { ShiftConfig } from '../types'
import { useAuth } from './AuthContext'

interface ShiftConfigContextValue {
  shifts: ShiftConfig[]
  loading: boolean
  error: string
  reload: () => Promise<void>
}

const ShiftConfigContext = createContext<ShiftConfigContextValue | null>(null)

export function ShiftConfigProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const shifts = useSyncExternalStore(subscribeShiftConfigs, getShiftConfigs)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    if (!user) return
    setLoading(true)
    try {
      setShiftConfigs(await listShiftConfigs())
      setError('')
    } catch (loadError) {
      setError(describeApiError(loadError, 'Data shift gagal dimuat.'))
    } finally {
      setLoading(false)
    }
  }, [user?.id])

  useEffect(() => {
    void reload()
  }, [reload])

  const value = useMemo(
    () => ({ shifts, loading, error, reload }),
    [shifts, loading, error, reload],
  )

  return <ShiftConfigContext.Provider value={value}>{children}</ShiftConfigContext.Provider>
}

export function useShiftConfig(): ShiftConfigContextValue {
  const value = useContext(ShiftConfigContext)
  if (!value) throw new Error('useShiftConfig must be used inside ShiftConfigProvider')
  return value
}
