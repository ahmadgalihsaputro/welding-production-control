import { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { usePreferences } from '../../contexts/PreferencesContext'
import { useGlobalScanReceiver } from '../../hooks/useGlobalScanReceiver'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { Callout } from '../ui/Callout'
import { useToast } from '../ui/Toast'
import {
  describeScanNotification,
  mergeScanNotifications,
  scanNotificationId,
  type ScanNotificationDetail,
} from '../../lib/scanNotifications'
import { ModuleTabs } from './ModuleTabs'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'

const SIDEBAR_KEY = 'wpc.sidebar'

export function AppShell() {
  const isMobile = useMediaQuery('(max-width: 1180px)')
  const location = useLocation()
  const { preferences } = usePreferences()
  const [collapsed, setCollapsed] = useState(() => {
    const stored = localStorage.getItem(SIDEBAR_KEY)
    if (stored) return stored === 'collapsed'
    return !preferences.sidebarDefault
  })
  const [mobileOpen, setMobileOpen] = useState(false)
  const { feedback, clearFeedback } = useGlobalScanReceiver()
  const { addToast } = useToast()

  useEffect(() => {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'expanded')
  }, [collapsed])

  useEffect(() => {
    setMobileOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [location.pathname])

  useEffect(() => {
    if (!isMobile) setMobileOpen(false)
  }, [isMobile])

  useEffect(() => {
    if (!feedback || feedback.tone !== 'success') return
    addToast({
      message: feedback.message,
      tone: 'success',
      duration: 2500,
    })
    clearFeedback()
  }, [feedback, addToast, clearFeedback])

  const notifiedScans = useRef<Set<string>>(new Set())
  const pendingScanNotifications = useRef<string[]>([])
  const scanNotificationTimer = useRef<number | null>(null)
  useEffect(() => {
    const flush = () => {
      scanNotificationTimer.current = null
      const merged = mergeScanNotifications(pendingScanNotifications.current)
      pendingScanNotifications.current = []
      if (!merged) return
      addToast({ message: merged, tone: 'info', duration: 2500 })
    }
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<ScanNotificationDetail>).detail
      if (!detail || detail.source === 'snapshot') return
      const key = scanNotificationId(detail)
      if (!key || notifiedScans.current.has(key)) return
      notifiedScans.current.add(key)
      if (notifiedScans.current.size > 200) {
        const first = notifiedScans.current.values().next().value
        if (first) notifiedScans.current.delete(first)
      }
      const message = describeScanNotification(detail)
      if (!message) return
      pendingScanNotifications.current.push(message)
      // Merge a burst of scans into one toast instead of stacking many.
      if (scanNotificationTimer.current === null) {
        scanNotificationTimer.current = window.setTimeout(flush, 300)
      }
    }
    window.addEventListener('wpc:scan-notification', handler)
    return () => {
      window.removeEventListener('wpc:scan-notification', handler)
      if (scanNotificationTimer.current !== null) window.clearTimeout(scanNotificationTimer.current)
    }
  }, [addToast])

  useEffect(() => {
    document.body.style.overflow = mobileOpen && isMobile ? 'hidden' : ''
    return () => {
      document.body.style.overflow = ''
    }
  }, [mobileOpen, isMobile])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const handleMenuClick = () => {
    if (isMobile) {
      setMobileOpen((open) => !open)
    } else {
      setCollapsed((value) => !value)
    }
  }

  return (
    <div
      className={[
        'app-shell',
        collapsed && !isMobile ? 'is-collapsed' : '',
        mobileOpen && isMobile ? 'is-mobile-open' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Sidebar
        collapsed={collapsed}
        isMobile={isMobile}
        onExpand={() => setCollapsed(false)}
      />

      {mobileOpen && isMobile && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <main className="app-main">
        <Topbar onMenuClick={handleMenuClick} isMobile={isMobile} />
        <ModuleTabs />
        {feedback?.tone === 'danger' && (
          <div className="scan-feedback">
            <Callout tone="danger" title="Scan gagal">
              {feedback.message}{' '}
              <button type="button" onClick={clearFeedback} aria-label="Tutup notifikasi scan">
                Tutup
              </button>
            </Callout>
          </div>
        )}
        <Outlet />
      </main>
    </div>
  )
}
