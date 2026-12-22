import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useAuth } from './AuthContext'
import { usePreferences } from './PreferencesContext'
import { describeApiError } from '../lib/api'
import {
  loadProductionState,
  reorderProductionQueue,
  scanProductionKanban,
  updateQueuePriority,
} from '../lib/productionApi'
import { openScanStream } from '../lib/scanStream'
import { canShowScanNotification } from '../lib/scanNotifications'
import {
  hideActiveScheduledQueueItems,
  isCurrentQueueRefreshRequest,
  nextJakartaShiftBoundary,
} from '../lib/queueScheduleRefresh'
import type {
  CompletedBox,
  ProductionRequest,
  QueueAuditEntry,
  QueueItem,
  QueuePriority,
  QueueType,
  Role,
  ScannedKanban,
  ShiftNumber,
} from '../types'

interface QueueState {
  items: QueueItem[]
  requests: ProductionRequest[]
  completed: CompletedBox[]
  audit: QueueAuditEntry[]
  loading: boolean
  error: string
}

interface QueueContextValue extends QueueState {
  addFromScan: (scan: ScannedKanban) => Promise<{
    ok: boolean
    request?: ProductionRequest
    error?: string
  }>
  moveItem: (
    id: string,
    direction: 'up' | 'down',
    role: Role,
    shift: ShiftNumber,
    line: string,
    process?: string,
  ) => Promise<void>
  cyclePriority: (id: string, role: Role, shift: ShiftNumber, line: string) => Promise<void>
  refresh: () => Promise<void>
}

const initialState: QueueState = {
  items: [],
  requests: [],
  completed: [],
  audit: [],
  loading: false,
  error: '',
}

function canOperateQueue(role: Role): boolean {
  return (
    role === 'operator_assy' ||
    role === 'operator_sub_assy' ||
    role === 'operator_both' ||
    role === 'leader'
  )
}

function canOperateType(role: Role, type: QueueType): boolean {
  return (
    role === 'leader' ||
    role === 'operator_both' ||
    (role === 'operator_assy' && type === 'Assy') ||
    (role === 'operator_sub_assy' && type === 'Sub Assy')
  )
}

const QueueContext = createContext<QueueContextValue | null>(null)

export function QueueProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const { t } = usePreferences()
  const [state, setState] = useState<QueueState>(initialState)
  const itemsRef = useRef<QueueItem[]>([])
  const refreshRequestRef = useRef(0)

  useEffect(() => {
    itemsRef.current = state.items
  }, [state.items])

  const refresh = useCallback(async () => {
    const requestId = ++refreshRequestRef.current
    if (!user) {
      setState(initialState)
      return
    }
    setState((current) => ({ ...current, loading: true }))
    try {
      const next = await loadProductionState()
      if (!isCurrentQueueRefreshRequest(requestId, refreshRequestRef.current)) return
      setState({ ...next, loading: false, error: '' })
    } catch (error) {
      if (!isCurrentQueueRefreshRequest(requestId, refreshRequestRef.current)) return
      setState((current) => ({
        ...current,
        loading: false,
        error: describeApiError(error, t('Data produksi gagal dimuat.', 'Production data failed to load.')),
      }))
    }
  }, [user, t])

  // Queue events arrive after the write commits. Reloading keeps ids and order
  // from the backend, so reconnect produces no duplicate rows.
  const refreshQuietly = useCallback(async () => {
    const requestId = ++refreshRequestRef.current
    if (!user) return
    try {
      const next = await loadProductionState()
      if (!isCurrentQueueRefreshRequest(requestId, refreshRequestRef.current)) return
      setState({ ...next, loading: false, error: '' })
    } catch {
      // Keep the last good snapshot; the next event or poll retries.
    }
  }, [user])

  useEffect(() => {
    const needsProduction = ['operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin', 'management']
    if (!user || !needsProduction.includes(user.role)) {
      setState(initialState)
      itemsRef.current = []
      return
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 30_000)
    const isOperator = ['operator_assy', 'operator_sub_assy', 'operator_both'].includes(user.role)
    let boundaryTimer: number | undefined
    let boundaryAt: Date | undefined
    const hideActiveScheduleItems = () => {
      refreshRequestRef.current++
      setState((current) => {
        const items = hideActiveScheduledQueueItems(current.items)
        itemsRef.current = items
        return { ...current, items, loading: false }
      })
    }
    const scheduleBoundaryRefresh = () => {
      if (!isOperator) return
      window.clearTimeout(boundaryTimer)
      boundaryAt = nextJakartaShiftBoundary(new Date())
      boundaryTimer = window.setTimeout(() => {
        hideActiveScheduleItems()
        void refreshQuietly()
        scheduleBoundaryRefresh()
      }, Math.max(0, boundaryAt.getTime() - Date.now()))
    }
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return
      if (boundaryAt && Date.now() >= boundaryAt.getTime()) hideActiveScheduleItems()
      void refreshQuietly()
      scheduleBoundaryRefresh()
    }
    if (isOperator) {
      scheduleBoundaryRefresh()
      document.addEventListener('visibilitychange', onVisibilityChange)
    }
    return () => {
      refreshRequestRef.current++
      window.clearInterval(timer)
      window.clearTimeout(boundaryTimer)
      if (isOperator) document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [user, refresh, refreshQuietly])

  useEffect(() => {
    const needsProduction = ['operator_assy', 'operator_sub_assy', 'operator_both', 'leader', 'admin', 'management']
    if (!user || !needsProduction.includes(user.role)) return
    return openScanStream({
      onFrame(frame) {
        // 'ready' follows every (re)connect, so missed events trigger one refetch.
        if (frame.name === 'queue' || frame.name === 'ready') void refreshQuietly()
        if (frame.name === 'scan' && canShowScanNotification(user.role)) {
          window.dispatchEvent(new CustomEvent('wpc:scan-notification', { detail: frame.data }))
        }
      },
      onUnauthorized: () => {},
      onError: () => {},
    })
  }, [user, refreshQuietly])

  const addFromScan = useCallback(
    async (scan: ScannedKanban) => {
      try {
        const request = await scanProductionKanban({
          ...scan,
          model: scan.model.replace(/^Model\s+/i, '').split('/')[0].trim(),
        })
        await refresh()
        return { ok: true, request }
      } catch (error) {
        return {
          ok: false,
          error: describeApiError(error, t('Kanban gagal masuk antrian.', 'Kanban failed to enter the queue.')),
        }
      }
    },
    [refresh, t],
  )

  const moveItem = useCallback(
    async (
      id: string,
      direction: 'up' | 'down',
      role: Role,
      shift: ShiftNumber,
      line: string,
      process?: string,
    ) => {
      if (!canOperateQueue(role)) return
      const items = itemsRef.current
      const item = items.find((entry) => entry.id === id)
      if (!item || !canOperateType(role, item.type) || item.line !== line || item.targetShift !== shift) {
        return
      }
      const group = items.filter(
        (entry) =>
          entry.type === item.type &&
          entry.line === line &&
          entry.targetShift === shift &&
          (process === undefined || entry.process === process),
      )
      const groupIndex = group.findIndex((entry) => entry.id === id)
      const target = direction === 'up' ? groupIndex - 1 : groupIndex + 1
      if (target < 0 || target >= group.length) return
      const other = group[target]
      const from = items.findIndex((entry) => entry.id === id)
      const to = items.findIndex((entry) => entry.id === other.id)
      const ordered = [...items]
      ;[ordered[from], ordered[to]] = [ordered[to], ordered[from]]

      try {
        await reorderProductionQueue(ordered.map((entry) => entry.id))
        await refresh()
      } catch {
        // Refresh keeps the UI in sync if the backend rejects the new order.
        await refresh()
      }
    },
    [refresh],
  )

  const cyclePriority = useCallback(
    async (id: string, role: Role, shift: ShiftNumber, line: string) => {
      if (!canOperateQueue(role)) return
      const item = itemsRef.current.find((entry) => entry.id === id)
      if (
        !item ||
        !canOperateType(role, item.type) ||
        item.line !== line ||
        item.targetShift !== shift
      ) {
        return
      }
      const next: Record<QueuePriority, QueuePriority> = {
        urgent: 'normal',
        normal: 'low',
        low: 'urgent',
      }
      try {
        await updateQueuePriority(id, next[item.priority])
        await refresh()
      } catch {
        await refresh()
      }
    },
    [refresh],
  )

  const value = useMemo(
    () => ({
      ...state,
      addFromScan,
      moveItem,
      cyclePriority,
      refresh,
    }),
    [state, addFromScan, moveItem, cyclePriority, refresh],
  )

  return <QueueContext.Provider value={value}>{children}</QueueContext.Provider>
}

export function useQueue(): QueueContextValue {
  const context = useContext(QueueContext)
  if (!context) throw new Error('useQueue must be used inside QueueProvider')
  return context
}

