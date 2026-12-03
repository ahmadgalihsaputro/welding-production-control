import { X, CheckCircle, AlertCircle, Info } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

export type ToastTone = 'success' | 'error' | 'warning' | 'info'

export interface Toast {
  id: string
  message: string
  tone: ToastTone
  duration?: number
}

interface ToastContextValue {
  toasts: Toast[]
  addToast: (toast: Omit<Toast, 'id'>) => void
  removeToast: (id: string) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const addToast = useCallback((toast: Omit<Toast, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    setToasts((prev) => [...prev, { ...toast, id }])
  }, [])

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  return (
    <ToastContext.Provider value={{ toasts, addToast, removeToast }}>
      {children}
      <ToastContainer toasts={toasts} onRemove={removeToast} />
    </ToastContext.Provider>
  )
}

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used inside ToastProvider')
  return context
}

function ToastContainer({ toasts, onRemove }: { toasts: Toast[]; onRemove: (id: string) => void }) {
  return createPortal(
    <div className="toast-container" role="region" aria-label="Notifications" aria-live="polite" aria-relevant="additions text">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onRemove={onRemove} />
      ))}
    </div>,
    document.body,
  )
}

function ToastItem({ toast, onRemove }: { toast: Toast; onRemove: (id: string) => void }) {
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    const duration = toast.duration ?? 3000
    const timer = setTimeout(() => {
      setVisible(false)
      setTimeout(() => onRemove(toast.id), 200)
    }, duration)
    return () => clearTimeout(timer)
  }, [toast, onRemove])

  if (!visible) return null

  const toneStyles: Record<ToastTone, { border: string; icon: React.ReactNode }> = {
    success: { border: '#1e7e34', icon: <CheckCircle size={18} stroke="#1e7e34" /> },
    error: { border: '#c5221f', icon: <AlertCircle size={18} stroke="#c5221f" /> },
    warning: { border: '#b45309', icon: <AlertCircle size={18} stroke="#b45309" /> },
    info: { border: '#0369a1', icon: <Info size={18} stroke="#0369a1" /> },
  }

  const style = toneStyles[toast.tone]
  const dismiss = () => {
    setVisible(false)
    window.setTimeout(() => onRemove(toast.id), 200)
  }

  return (
    <div
      className={`toast-item toast-item--${toast.tone}`}
      style={{
        borderLeftColor: style.border,
      }}
    >
      <div style={{ flexShrink: 0, marginTop: 2 }}>{style.icon}</div>
      <div style={{ flex: 1, minWidth: 0, fontSize: '0.8rem', lineHeight: 1.35, overflowWrap: 'anywhere' }}>{toast.message}</div>
      <button
        type="button"
        aria-label="Close notification / Tutup notifikasi"
        onClick={dismiss}
        style={{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          padding: 2,
          color: 'var(--muted)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <X size={16} />
      </button>
    </div>
  )
}