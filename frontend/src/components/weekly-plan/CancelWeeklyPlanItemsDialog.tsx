import { Ban } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { describeApiError } from '../../lib/api'
import {
  cancelWeeklyPlanItems,
  type WeeklyPlanCancelItemsResponse,
} from '../../lib/weeklyPlanApi'
import {
  buildCancelItemsInput,
  getCancelableIds,
  getShiftCancelItems,
  type WeeklyPlanCancelShift,
} from '../../lib/weeklyPlanCancelView'
import type { WeeklyPlanProgressResponse } from '../../lib/weeklyPlanProgressView'
import { formatDateIndo, formatNumber } from '../../lib/utils'
import { Button } from '../ui/Button'
import { Callout } from '../ui/Callout'
import { FormDialog } from '../ui/FormDialog'

interface CancelWeeklyPlanItemsDialogProps {
  open: boolean
  planId: string
  progress: WeeklyPlanProgressResponse
  onClose: () => void
  onCancelled: (result: WeeklyPlanCancelItemsResponse) => void
}

export function CancelWeeklyPlanItemsDialog({
  open,
  planId,
  progress,
  onClose,
  onCancelled,
}: CancelWeeklyPlanItemsDialogProps) {
  const [targetShift, setTargetShift] = useState<WeeklyPlanCancelShift>(1)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<WeeklyPlanCancelItemsResponse | null>(null)

  const items = useMemo(
    () => getShiftCancelItems(progress, targetShift),
    [progress, targetShift],
  )
  const cancelableIds = useMemo(() => getCancelableIds(items), [items])

  useEffect(() => {
    if (!open) return
    const preferred: WeeklyPlanCancelShift =
      getShiftCancelItems(progress, 1).length > 0 ? 1 : 2
    setTargetShift(preferred)
    setSelectedIds(new Set())
    setReason('')
    setSubmitting(false)
    setError('')
    setResult(null)
  }, [open, planId])

  const changeShift = (shift: WeeklyPlanCancelShift) => {
    setTargetShift(shift)
    setSelectedIds(new Set())
    setError('')
    setResult(null)
  }

  const toggleItem = (id: string) => {
    if (!cancelableIds.includes(id)) return
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAll = () => setSelectedIds(new Set(cancelableIds))

  const selectedCount = selectedIds.size
  const plannedCancelCount = selectedCount > 0 ? selectedCount : cancelableIds.length

  const handleSubmit = async () => {
    if (cancelableIds.length === 0 || submitting) return
    setSubmitting(true)
    setError('')
    setResult(null)
    try {
      const input = buildCancelItemsInput(targetShift, selectedIds, cancelableIds, reason)
      const response = await cancelWeeklyPlanItems(planId, input)
      setResult(response)
      setSelectedIds(new Set())
      setReason('')
      onCancelled(response)
    } catch (submitError) {
      setError(describeApiError(submitError, 'Gagal membatalkan sebagian antrean.'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleClose = () => {
    if (!submitting) onClose()
  }

  return (
    <FormDialog
      open={open}
      onClose={handleClose}
      titleId="weekly-plan-cancel-items-title"
      title="Batalkan Sebagian Antrean"
      subtitle="Hanya Shift 1 atau Shift 2 yang dipilih. Item yang sudah tercetak atau diproses tidak dapat dibatalkan."
      className="form-dialog--wide"
    >
      <div className="cell-stack" style={{ gap: 14 }}>
        {result && (
          <Callout tone="success" title="Pembatalan sebagian berhasil" role="status">
            <span>
              {formatNumber(result.cancelled.length)} item dibatalkan pada Shift {result.targetShift}.
              {result.cancelled.length > 0 && (
                <> Item: {result.cancelled.map((item) => `${item.partNumber} (${item.productionDate})`).join(', ')}.</>
              )}
            </span>
            {result.preserved.length > 0 && (
              <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                {result.preserved.map((item) => (
                  <li key={item.id}>
                    {item.partNumber} · {item.productionDate}: {item.reason}
                  </li>
                ))}
              </ul>
            )}
          </Callout>
        )}

        {error && <Callout tone="danger" title="Pembatalan gagal">{error}</Callout>}

        <div className="cell-stack" style={{ gap: 6 }}>
          <span className="cell-sub">Pilih shift yang akan dibatalkan</span>
          <div className="row" style={{ gap: 8 }} role="group" aria-label="Pilih shift">
            {([1, 2] as const).map((shift) => (
              <Button
                key={shift}
                size="sm"
                variant={targetShift === shift ? 'primary' : 'secondary'}
                aria-pressed={targetShift === shift}
                disabled={submitting}
                onClick={() => changeShift(shift)}
              >
                Shift {shift}
              </Button>
            ))}
          </div>
        </div>

        <div className="weekly-plan-cancel-toolbar">
          <span className="cell-sub">
            {items.length} item aktif · {cancelableIds.length} item belum tercetak dapat dibatalkan
          </span>
          <div className="row" style={{ gap: 8 }}>
            <Button
              size="sm"
              variant="secondary"
              disabled={submitting || cancelableIds.length === 0}
              onClick={selectAll}
            >
              Pilih semua sisa belum tercetak
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={submitting || selectedCount === 0}
              onClick={() => setSelectedIds(new Set())}
            >
              Kosongkan pilihan
            </Button>
          </div>
        </div>

        {items.length === 0 ? (
          <Callout tone="info">Tidak ada item antrean aktif pada Shift {targetShift}.</Callout>
        ) : (
          <div className="weekly-plan-cancel-list" role="group" aria-label={`Daftar item Shift ${targetShift}`}>
            {items.map((item) => {
              const blocked = !item.cancelable
              return (
                <label
                  key={item.id}
                  className={`weekly-plan-cancel-item${blocked ? ' is-blocked' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={!blocked && selectedIds.has(item.id)}
                    disabled={blocked || submitting}
                    onChange={() => toggleItem(item.id)}
                  />
                  <span className="cell-stack" style={{ gap: 2 }}>
                    <span className="cell-main">
                      <span className="mono strong">{item.partNumber}</span>
                      {' · '}Kanban {item.kanban}
                      {' · '}{formatNumber(item.taken)} pcs
                    </span>
                    <span className="cell-sub">
                      {formatDateIndo(item.productionDate)} · {item.line} · No {item.no}
                    </span>
                    {blocked && (
                      <span className="cell-sub weekly-plan-cancel-block">
                        {item.cancelBlockReason ?? 'Item tidak dapat dibatalkan.'}
                      </span>
                    )}
                  </span>
                </label>
              )
            })}
          </div>
        )}

        <div className="cell-stack" style={{ gap: 6 }}>
          <label htmlFor="weekly-plan-cancel-reason" className="cell-sub">
            Alasan pembatalan (opsional, maksimal 500 karakter)
          </label>
          <textarea
            id="weekly-plan-cancel-reason"
            className="input"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Contoh: sisa antrean belum dicetak"
            disabled={submitting}
          />
        </div>

        <div className="weekly-plan-cancel-summary cell-stack" style={{ gap: 8 }}>
          <span>
            <strong>{plannedCancelCount} item</strong>{' '}
            {selectedCount > 0
              ? 'dipilih untuk dibatalkan.'
              : 'belum tercetak di Shift ' + targetShift + ' akan dibatalkan (semua sisa).'}
          </span>
          <span className="cell-sub">
            Item yang sudah tercetak, dipindai, atau memiliki bukti produksi akan dipertahankan.
          </span>
          <div className="form-actions" style={{ justifyContent: 'flex-start' }}>
            <Button variant="secondary" onClick={handleClose} disabled={submitting}>
              Tutup
            </Button>
            <Button
              variant="danger"
              leftIcon={<Ban size={15} />}
              loading={submitting}
              disabled={submitting || cancelableIds.length === 0}
              onClick={() => void handleSubmit()}
            >
              {selectedCount > 0 ? `Batalkan ${selectedCount} Item` : 'Batalkan Semua Sisa Belum Tercetak'}
            </Button>
          </div>
        </div>
      </div>
    </FormDialog>
  )
}
