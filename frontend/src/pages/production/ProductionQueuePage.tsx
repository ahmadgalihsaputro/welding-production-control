import {
  Clock3,
  Flame,
  ListOrdered,
  PackageSearch,
  Play,
  Printer,
  Trash2,
} from 'lucide-react'

import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import type { KanbanLabelData } from '../../components/ui/KanbanLabelPreview'
import { PageHeader } from '../../components/ui/PageHeader'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { StatCard } from '../../components/ui/StatCard'
import { useToast } from '../../components/ui/Toast'
import { useAuth } from '../../contexts/AuthContext'
import { usePreferences } from '../../contexts/PreferencesContext'
import { useQueue } from '../../contexts/QueueContext'
import { useConfirmation } from '../../contexts/ConfirmationContext'
import { formatNumber } from '../../lib/utils'
import {
  getProductionPart,
  matchesProductionWorkArea,
} from '../../data/productionLines'
import {
  getQueueLabel,
  cancelQueueItem,
} from '../../lib/productionApi'
import { describeApiError } from '../../lib/api'
import { createKanbanLabelPng, kanbanQrValue } from '../../lib/kanbanLabelImage'
import { listRegisteredPrinters, spoolKanbanLabel, type RegisteredPrinter } from '../../lib/printingApi'
import QRCode from 'qrcode'
import type { QueueItem, QueueType, RobotLine, ShiftNumber } from '../../types'

interface ProductionQueuePageProps {
  type: QueueType
}

const copy: Record<
  QueueType,
  { titleId: string; titleEn: string; subtitleId: string; subtitleEn: string; productionPath: string; device: string }
> = {
  Assy: {
    titleId: 'Antrian Produksi Assy',
    titleEn: 'Assy Production Queue',
    subtitleId: 'Daftar box Assy yang siap dikerjakan operator Assy. Cetak label Kanban tidak mengubah status produksi.',
    subtitleEn: 'List of Assy boxes ready for Assy operators. Printing a Kanban label does not change production status.',
    productionPath: '/production/assy-queue',
    device: 'Tablet Assy Line 01',
  },
  'Sub Assy': {
    titleId: 'Antrian Replenishment Sub Assy',
    titleEn: 'Sub Assy Replenishment Queue',
    subtitleId: 'Antrean box Sub Assy dari pengambilan Supply. Cetak label Kanban tidak mengubah status produksi.',
    subtitleEn: 'Sub Assy box queue from Supply picking. Printing a Kanban label does not change production status.',
    productionPath: '/production/queue',
    device: 'Tablet Sub Assy 02',
  },
  'Press Part': {
    titleId: 'Antrian Produksi Press Part',
    titleEn: 'Press Part Production Queue',
    subtitleId: 'Daftar box Press Part yang siap dikerjakan. Cetak label Kanban tidak mengubah status produksi.',
    subtitleEn: 'List of Press Part boxes ready for production. Printing a Kanban label does not change production status.',
    productionPath: '/material/supplier-queue',
    device: 'Tablet Press Line',
  },
  'Child Part': {
    titleId: 'Antrian Produksi Child Part',
    titleEn: 'Child Part Production Queue',
    subtitleId: 'Daftar box Child Part yang siap dikerjakan. Cetak label Kanban tidak mengubah status produksi.',
    subtitleEn: 'List of Child Part boxes ready for production. Printing a Kanban label does not change production status.',
    productionPath: '/material/supplier-queue',
    device: 'Tablet Child Part Line',
  },
  Bolt: {
    titleId: 'Antrian Produksi Bolt',
    titleEn: 'Bolt Production Queue',
    subtitleId: 'Daftar box Bolt yang siap dikerjakan. Cetak label Kanban tidak mengubah status produksi.',
    subtitleEn: 'List of Bolt boxes ready for production. Printing a Kanban label does not change production status.',
    productionPath: '/material/supplier-queue',
    device: 'Tablet Bolt Line',
  },
  Nut: {
    titleId: 'Antrian Produksi Nut',
    titleEn: 'Nut Production Queue',
    subtitleId: 'Daftar box Nut yang siap dikerjakan. Cetak label Kanban tidak mengubah status produksi.',
    subtitleEn: 'List of Nut boxes ready for production. Printing a Kanban label does not change production status.',
    productionPath: '/material/supplier-queue',
    device: 'Tablet Nut Line',
  },
}

interface GroupedQueueItem {
  key: string
  partNumber: string
  model: string
  line: string | null
  process: string | null
  targetDate: string | null
  sourceShift: ShiftNumber | null
  targetShift: ShiftNumber | null
  type: QueueType
  items: QueueItem[]
  totalTaken: number
  totalPrintedQty: number
  totalPrintedKanbans: number
  totalStock: number
  kanbanQuantity: number | null
  availableKanbans: number
  no: number
}

function getAvailableKanbans(item: QueueItem, fallbackQuantity = 0): number {
  const remainingQty = Math.max(item.taken - (item.printedQty ?? 0), 0)
  const kanbanQuantity = item.kanbanQuantity ?? fallbackQuantity
  return item.printStatus === 'pending' && kanbanQuantity > 0
    ? Math.ceil(remainingQty / kanbanQuantity)
    : 0
}

export function ProductionQueuePage({ type }: ProductionQueuePageProps) {
  const navigate = useNavigate()
  const { user, activeLine, activeWorkArea } = useAuth()
  const { t } = usePreferences()
  const { items, audit, refresh } = useQueue()
  const { addToast } = useToast()
  const { confirm } = useConfirmation()
  const isAdmin = user?.role === 'admin'
  const isLeader = user?.role === 'leader'
  const isManagement = user?.role === 'management'
  const isOperator = user?.role === 'operator_assy' || user?.role === 'operator_sub_assy' || user?.role === 'operator_both'
  const userLine: RobotLine = user?.productionLine ??
    (user?.line.includes('Robot H') ? 'Robot H' : 'Robot G')
  // The backend resolves the effective shift. Browser time never picks it.
  const activeShift = user?.currentShift ?? undefined
  const canPrint = Boolean(user && (isLeader || isOperator || isAdmin) && (isAdmin || activeShift))
  const canOperateQueue = Boolean(
    user &&
      user.role !== 'admin' &&
      user.role !== 'management' &&
      activeShift &&
      (activeWorkArea?.type === type || user.role === 'leader'),
  )
  const [printers, setPrinters] = useState<RegisteredPrinter[]>([])
  const [printer, setPrinter] = useState('')
  const [isPrinting, setIsPrinting] = useState(false)
  const [printQuantities, setPrintQuantities] = useState<Record<string, number>>({})
  const isPrintingRef = useRef(false)
  const [processFilter, setProcessFilter] = useState(t('Semua proses', 'All Processes'))

  useEffect(() => {
    if (!canPrint) return
    void listRegisteredPrinters()
      .then((rows) => {
        setPrinters(rows)
        setPrinter(rows[0]?.id ?? '')
      })
      .catch((error) => {
        setPrinters([])
        addToast({
          message: `${t('Gagal memuat daftar printer', 'Failed to load printer list')}: ${describeApiError(error)}`,
          tone: 'error',
        })
      })
  }, [addToast, canPrint, t])

  useEffect(() => {
    setProcessFilter(t('Semua proses', 'All Processes'))
  }, [activeLine, activeWorkArea?.id, t])

  const queue = items.filter((item) => {
    if (item.type !== type) return false
    if (isAdmin) return activeLine === 'all' || item.line === activeLine
    if (isManagement) return true
    if (activeWorkArea) {
      return matchesProductionWorkArea(activeWorkArea, {
        ...item,
        process: item.process ?? getProductionPart(item.partNumber)?.process,
      })
    }
    return item.line === userLine
  })

  const scheduledQueue = queue.filter((item) => item.scheduleState === 'scheduled')
  const heldScheduleQueue = queue.filter((item) =>
    item.scheduleState === 'past' || item.scheduleState === 'invalid',
  )
  const activeQueue = queue.filter((item) =>
    item.scheduleState === undefined || item.scheduleState === null || item.scheduleState === 'active',
  )
  const visibleQueue = isAdmin ? [...activeQueue, ...scheduledQueue] : activeQueue

  const groupedQueue: GroupedQueueItem[] = (() => {
    const groups = new Map<string, GroupedQueueItem>()
    for (const item of visibleQueue) {
      const targetDate = item.productionDate ?? item.collectDate ?? null
      const key = `${item.partNumber}|${item.model}|${item.line ?? ''}|${item.process ?? ''}|${item.sourceShift ?? ''}|${item.targetShift ?? ''}|${targetDate ?? ''}`
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          partNumber: item.partNumber,
          model: item.model,
          line: item.line ?? null,
          process: item.process ?? null,
          targetDate,
          sourceShift: item.sourceShift ?? null,
          targetShift: item.targetShift ?? null,
          type: item.type,
          items: [],
          totalTaken: 0,
          totalPrintedQty: 0,
          totalPrintedKanbans: 0,
          totalStock: 0,
          kanbanQuantity: item.kanbanQuantity ?? null,
          availableKanbans: 0,
          no: item.no,
        })
      }
      const group = groups.get(key)!
      group.items.push(item)
      group.totalTaken += item.taken
      group.totalPrintedQty += item.printedQty ?? 0
      group.totalPrintedKanbans += item.printedKanbans ?? 0
      group.totalStock += item.stock
      group.availableKanbans += getAvailableKanbans(item, group.kanbanQuantity ?? 0)
    }
    return Array.from(groups.values()).sort((a, b) => a.no - b.no)
  })()

  const totalTaken = activeQueue.reduce((sum, item) => sum + Math.max(item.taken - (item.printedQty ?? 0), 0), 0)
  const totalAvailableKanbans = groupedQueue.reduce((sum, group) => sum + group.availableKanbans, 0)
  const entries = audit
    .filter((entry) => {
      if (entry.type !== type) return false
      if (isAdmin) return activeLine === 'all' || entry.line === activeLine
      if (isManagement) return true
      return activeWorkArea
        ? matchesProductionWorkArea(activeWorkArea, { line: entry.line, type: entry.type, process: entry.process })
        : entry.line === userLine
    })
    .slice(0, 6)
  const meta = copy[type]

  const selectedPrinter = printers.find((p) => p.id === printer) ?? null

  const handlePrintGroup = async (group: GroupedQueueItem, qty: number) => {
    if (isPrintingRef.current) return
    if (!user) return
    if (!selectedPrinter) {
      addToast({ message: t('Daftarkan printer online terlebih dahulu.', 'Register an online printer first.'), tone: 'warning' })
      return
    }
    if (!isAdmin && !activeShift) {
      addToast({ message: t('Shift akun belum dapat ditentukan. Hubungi Admin untuk memperbaiki konfigurasi shift.', 'Your shift could not be determined. Contact Admin to fix the shift configuration.'), tone: 'warning' })
      return
    }
    if (group.items.some((item) => item.scheduleState === 'scheduled')) {
      addToast({ message: t('Jadwal produksi belum aktif.', 'Production schedule is not active yet.'), tone: 'warning' })
      return
    }
    if (!group.targetShift) {
      addToast({ message: t('Antrean belum dialokasikan ke shift.', 'Queue not allocated to a shift.'), tone: 'warning' })
      return
    }
    if (!isAdmin && group.targetShift !== activeShift) {
      addToast({ message: t(`Khusus operator Shift ${group.targetShift}.`, `Only Shift ${group.targetShift} operators may print.`), tone: 'warning' })
      return
    }
    if (qty < 1 || qty > group.availableKanbans) {
      addToast({ message: t('Jumlah cetak tidak valid.', 'Invalid print quantity.'), tone: 'warning' })
      return
    }

    const printCandidates = group.items.flatMap((item) => {
      const availableKanbans = getAvailableKanbans(item, group.kanbanQuantity ?? 0)
      return Array.from({ length: availableKanbans }, () => item)
    })
    if (qty > printCandidates.length) {
      addToast({ message: t('Jumlah Kanban berubah. Muat ulang antrean lalu coba lagi.', 'Available Kanbans changed. Refresh the queue and try again.'), tone: 'warning' })
      return
    }

    isPrintingRef.current = true
    setIsPrinting(true)
    let printed = 0
    try {
      for (const item of printCandidates.slice(0, qty)) {
        const queueLabel = await getQueueLabel(item.id)
        const label: KanbanLabelData = {
          ...queueLabel.label,
          printerName: selectedPrinter.windowsPrinterName,
          operator: user.name,
          printedAt: new Date().toISOString(),
        }
        const qrCanvas = document.createElement('canvas')
        qrCanvas.width = 360
        qrCanvas.height = 360
        await QRCode.toCanvas(qrCanvas, kanbanQrValue(label), { errorCorrectionLevel: 'M' })
        const png = await createKanbanLabelPng(label, qrCanvas, '100x150')
        await spoolKanbanLabel(printer, png, {
          queueItemId: item.id,
          requestId: crypto.randomUUID(),
          quantity: queueLabel.quantity,
        })
        printed += 1
      }
      addToast({
        message: t(`${printed} kanban ${group.partNumber} berhasil dikirim ke Windows Spooler.`, `${printed} ${group.partNumber} kanbans sent to Windows Spooler.`),
        tone: 'success',
      })
    } catch (error) {
      addToast({
        message: `${t('Cetak gagal', 'Print failed')} (${printed}/${qty}): ${describeApiError(error)}`,
        tone: 'error',
      })
    } finally {
      try {
        await refresh()
      } catch (error) {
        addToast({
          message: `${t('Antrean gagal dimuat ulang', 'Queue refresh failed')}: ${describeApiError(error)}`,
          tone: 'warning',
        })
      } finally {
        isPrintingRef.current = false
        setIsPrinting(false)
        setPrintQuantities((prev) => ({ ...prev, [group.key]: 1 }))
      }
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow={t('Production Control', 'Production Control')}
        title={t(meta.titleId, meta.titleEn)}
        subtitle={isAdmin || isManagement
          ? t(`Pantau progres antrean ${isAdmin ? (activeLine === 'all' ? 'semua robot' : activeLine) : 'operasional'} ${type}.`, `Monitor ${type} queue progress for ${isAdmin ? (activeLine === 'all' ? 'all robots' : activeLine) : 'operational queue'}.`)
          : t(meta.subtitleId, meta.subtitleEn)}
        meta={
          <>
            <span className="page-meta__item">
              <Flame size={12} /> {isAdmin ? (activeLine === 'all' ? t('Semua robot', 'All Robots') : activeLine) : isManagement ? t('Semua robot', 'All Robots') : activeWorkArea?.label ?? userLine} — {type}{!isAdmin && !isManagement && activeShift ? ` · ${t('Akun Anda', 'Your account')} ${t('Shift', 'Shift')} ${activeShift}` : ''}
            </span>
            <span className="page-meta__item">
              <ListOrdered size={12} /> {isAdmin ? t('Akses penuh', 'Full access') : canOperateQueue ? t('Antrean operasional', 'Operational queue') : t('Mode pemantauan', 'Monitoring mode')}
            </span>
            <span className="page-meta__item">
              <Clock3 size={12} /> {t('Update', 'Update')} {activeQueue[0]?.time ?? '—'}
            </span>
          </>
        }
        actions={canOperateQueue && (
          <Button variant="primary" leftIcon={<Play size={15} />} onClick={() => navigate(meta.productionPath)}>
            {t('Mulai produksi', 'Start Production')}
          </Button>
        )}
      />

      {(isOperator || isLeader) && !activeShift && (
        <Callout tone="warning" title={t('Aksi dinonaktifkan', 'Actions disabled')}>
          {t('Shift akun belum dapat ditentukan. Hubungi Admin untuk memperbaiki konfigurasi shift.', 'Your shift could not be determined. Contact Admin to fix the shift configuration.')}
        </Callout>
      )}

      <div className="kpi-grid">
        <StatCard label={t('Antrian aktif', 'Active Queue')} value={String(groupedQueue.length)} suffix="group" icon={ListOrdered} tone="orange" note={t('Grup Part Number', 'Part Number groups')} />
        <StatCard label={t('Total item', 'Total Items')} value={String(activeQueue.length)} suffix="box" icon={PackageSearch} tone="sky" note={t('Total Queue Item', 'Total Queue Items')} />
        <StatCard label={t('Kanban tersedia', 'Available Kanbans')} value={String(totalAvailableKanbans)} suffix="kanban" icon={Printer} tone="sky" note={t('Siap dicetak', 'Ready to print')} />
        <StatCard label={t('Total qty', 'Total Qty')} value={formatNumber(totalTaken)} suffix="pcs" icon={PackageSearch} tone="sky" note={t('Siap produksi', 'Ready for production')} />
      </div>

      {(isAdmin || isLeader) && (isAdmin ? heldScheduleQueue.length > 0 : scheduledQueue.length > 0 || heldScheduleQueue.length > 0) && (
        <section className="card" aria-label={t('Jadwal antrean', 'Queue schedule')}>
          <div className="section-head">
            <div>
              <h2 className="section-title">{t('Terjadwal', 'Scheduled')}</h2>
              <p className="section-sub">{t('Belum tersedia untuk dicetak atau dijalankan.', 'Not available to print or run yet.')}</p>
            </div>
            <Badge tone="info">{(isAdmin ? heldScheduleQueue.length : scheduledQueue.length + heldScheduleQueue.length)} {t('item', 'items')}</Badge>
          </div>
          <div className="stack">
            {(isAdmin ? heldScheduleQueue : [...scheduledQueue, ...heldScheduleQueue]).map((item) => {
              const status = item.scheduleState === 'scheduled'
                ? t('Terjadwal', 'Scheduled')
                : item.scheduleState === 'past'
                  ? t('Jadwal terlewat', 'Schedule passed')
                  : t('Jadwal perlu ditinjau', 'Schedule needs review')
              const tone = item.scheduleState === 'scheduled' ? 'info' : item.scheduleState === 'past' ? 'warning' : 'danger'
              return (
                <div className="glass-inset row row--wrap" key={item.id} style={{ justifyContent: 'space-between', padding: 12 }}>
                  <span>
                    <strong>{item.partNumber}</strong> · {item.line ?? userLine} · {item.taken} pcs
                    {item.targetShift && ` · ${t('Shift', 'Shift')} ${item.targetShift}`}
                    {` · ${item.productionDate ?? item.collectDate ?? '—'}`}
                  </span>
                  <Badge tone={tone}>{status}</Badge>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {canPrint && (
        <div className="row row--wrap" style={{ marginBottom: 16 }}>
          <div className="field" style={{ maxWidth: 260 }}>
            <label className="field-label" htmlFor="queue-printer">{t('Printer', 'Printer')}</label>
            <select
              id="queue-printer"
              className="select"
              value={printer}
              onChange={(event) => setPrinter(event.target.value)}
              disabled={printers.length === 0}
            >
              {printers.length === 0 && <option value="">{t('Belum ada printer terdaftar', 'No registered printer')}</option>}
              {printers.map((printerItem) => (
                <option key={printerItem.id} value={printerItem.id}>
                  {printerItem.windowsPrinterName}
                </option>
              ))}
            </select>
            {printers.length === 0 && (
              <span className="small muted">{t('Daftarkan printer online di Device Management.', 'Register an online printer in Device Management.')}</span>
            )}
          </div>
        </div>
      )}

      {groupedQueue.length > 0 ? (
        <div className="queue-cards production-queue-cards">
          {groupedQueue.map((group) => {
            const remainingQty = Math.max(group.totalTaken - group.totalPrintedQty, 0)
            const stockRatio = (group.totalStock / Math.max(remainingQty, 1)) * 100
            const availableKanbans = group.availableKanbans
            const currentQty = Math.min(
              printQuantities[group.key] ?? 1,
              Math.max(availableKanbans, 1),
            )
            const printingCount = group.items.filter((item) => item.printStatus === 'printing').length
            const unknownCount = group.items.filter((item) => item.printStatus === 'unknown').length
            const printBlockedReason = !selectedPrinter
              ? t('Pilih printer online untuk mencetak.', 'Select an online printer to print.')
              : group.items.some((item) => item.scheduleState === 'scheduled')
                ? t('Jadwal produksi belum aktif.', 'Production schedule is not active yet.')
                : !isAdmin && !activeShift
                ? t('Shift akun belum dapat ditentukan. Hubungi Admin untuk memperbaiki konfigurasi shift.', 'Your shift could not be determined. Contact Admin to fix the shift configuration.')
                : !isAdmin && group.targetShift && group.targetShift !== activeShift
                  ? t(`Khusus operator Shift ${group.targetShift}.`, `Only Shift ${group.targetShift} operators may print.`)
                  : !group.targetShift
                    ? t('Antrean belum dialokasikan ke shift.', 'Queue is not allocated to a shift.')
                    : availableKanbans === 0
                      ? unknownCount > 0
                        ? t('Periksa printer sebelum mencoba ulang item yang hasilnya belum pasti.', 'Check the printer before retrying items with uncertain results.')
                        : printingCount > 0
                          ? t('Cetak sedang diproses. Tunggu pembaruan status.', 'Print is in progress. Wait for the status to update.')
                          : t('Tidak ada Kanban yang siap dicetak.', 'No Kanban labels are ready to print.')
                      : null

            return (
              <article key={group.key} className="queue-card production-queue-card">
                <div className="queue-card__head">
                  <div>
                    <h3>{group.partNumber}</h3>
                    <span>
                      {group.line ?? userLine} · {group.model} · {type} · {t('Antrian', 'Queue')} #{group.no}
                      {group.sourceShift && group.targetShift
                        ? ` · ${t('Scan Shift', 'Scan Shift')} ${group.sourceShift} → ${t('Produksi Shift', 'Production Shift')} ${group.targetShift}`
                        : group.targetShift
                          ? ` · ${t('Produksi Shift', 'Production Shift')} ${group.targetShift}`
                          : ` · ${t('Belum dialokasikan', 'Not allocated')}`}
                      {group.process && ` · ${group.process}`}
                       {group.targetDate && ` · ${group.targetDate.slice(0, 10)}`}
                    </span>
                  </div>
                </div>

                <div className="queue-card__metrics">
                  <div>
                    <span>{t('Total pesanan', 'Total Order')}</span>
                    <strong>{formatNumber(group.totalTaken)} pcs</strong>
                  </div>
                  <div>
                    <span>{t('Kanban tersedia', 'Available Kanbans')}</span>
                    <strong>{availableKanbans} {t('kanban', 'kanban')}</strong>
                  </div>
                  <div>
                    <span>{t('Qty / Kanban', 'Qty / Kanban')}</span>
                    <strong>{group.kanbanQuantity ? `${group.kanbanQuantity} pcs` : t('Belum diatur', 'Not set')}</strong>
                  </div>
                </div>

                <div>
                  <div className="progress-meta" style={{ marginTop: 0, marginBottom: 5 }}>
                    <span>{t('Stok vs sisa pesanan', 'Stock vs remaining order')}</span>
                    <span>{stockRatio.toFixed(0)}%</span>
                  </div>
                  <ProgressBar value={Math.min(stockRatio, 100)} tone="sky" thin />
                </div>

                {printingCount > 0 && (
                  <p className="queue-card__notice">
                    {t(`${printingCount} Kanban sedang dikirim ke spooler.`, `${printingCount} Kanban currently being sent to the spooler.`)}
                  </p>
                )}
                {unknownCount > 0 && (
                  <p className="queue-card__notice queue-card__notice--warning">
                    {t(`${unknownCount} item tertahan karena hasil cetaknya belum pasti. Periksa printer sebelum mencoba ulang item tersebut.`, `${unknownCount} item(s) are held because the print result is uncertain. Check the printer before retrying those items.`)}
                  </p>
                )}

                {canPrint && (
                  <footer className="production-queue-card__actions">
                    {availableKanbans > 0 && (
                      <>
                        {printBlockedReason && !isPrinting && (
                          <span className="production-queue-card__block-reason" role="status">
                            {printBlockedReason}
                          </span>
                        )}
                        {availableKanbans > 1 && (
                          <label className="production-queue-card__quantity" htmlFor={`print-quantity-${group.key}`}>
                            <span className="production-queue-card__label">{t('Jumlah', 'Qty')}</span>
                            <input
                              id={`print-quantity-${group.key}`}
                              name={`print-quantity-${group.key}`}
                              className="input"
                              type="number"
                              min={1}
                              max={availableKanbans}
                              step={1}
                              value={currentQty}
                              onChange={(event) => {
                                const value = Number(event.currentTarget.value)
                                if (!Number.isFinite(value)) return
                                setPrintQuantities((previous) => ({
                                  ...previous,
                                  [group.key]: Math.min(availableKanbans, Math.max(1, Math.trunc(value))),
                                }))
                              }}
                              disabled={isPrinting}
                            />
                          </label>
                        )}
                        <Button
                          variant="primary"
                          size="sm"
                          leftIcon={<Printer size={15} />}
                          disabled={isPrinting || !selectedPrinter || group.items.some((item) => item.scheduleState === 'scheduled') || (!isAdmin && (!group.targetShift || group.targetShift !== activeShift)) || availableKanbans === 0}
                          title={printBlockedReason ?? undefined}
                          onClick={() => void handlePrintGroup(group, currentQty)}
                        >
                          {isPrinting ? t('Mengirim…', 'Sending…') : t('Cetak', 'Print')}
                        </Button>
                        {isAdmin && group.totalPrintedQty === 0 && (
                          <Button
                            variant="danger"
                            size="sm"
                            leftIcon={<Trash2 size={15} />}
                            onClick={async () => {
                              const confirmed = await confirm({
                                title: t('Batalkan antrean?', 'Cancel queue?'),
                                message: t('Semua item antrean ini akan diarsipkan. Dapat dipulihkan nanti jika perlu.', 'All queue items will be archived. Can be restored later if needed.'),
                                confirmLabel: t('Batalkan', 'Cancel'),
                                tone: 'danger',
                              })
                              if (!confirmed) return
                              try {
                                for (const item of group.items) {
                                  await cancelQueueItem(item.id)
                                }
                                addToast({ message: t('Antrean dibatalkan (diarsipkan).', 'Queue cancelled (archived).'), tone: 'success' })
                                await refresh()
                              } catch (error) {
                                addToast({ message: `${t('Gagal membatalkan', 'Cancel failed')}: ${describeApiError(error)}`, tone: 'error' })
                              }
                            }}
                          >
                            {t('Batalkan', 'Cancel')}
                          </Button>
                        )}
                      </>
                    )}
                  </footer>
                )}
              </article>
            )
          })}
        </div>
      ) : (
        <section className="card">
          <div className="empty-state">
            <div className="empty-state__icon"><ListOrdered size={22} /></div>
            <strong>{t('Antrian', 'Queue')} {type} {t('kosong', 'empty')}</strong>
            <p>
              {queue.length === 0
                ? type === 'Sub Assy'
                  ? t('Belum ada box yang menunggu. Kanban Sub Assy masuk antrean langsung saat scan.', 'No boxes waiting yet. Sub Assy kanbans enter queue directly on scan.')
                  : t('Belum ada box yang menunggu. Kanban Assy masuk antrean langsung saat scan.', 'No boxes waiting yet. Assy kanbans enter the queue directly on scan.')
                : activeQueue.length === 0
                  ? t('Belum ada jadwal aktif. Periksa bagian Terjadwal.', 'No active schedule yet. Check Scheduled items.')
                : t(`Tidak ada antrian Sub Assy untuk line proses ${processFilter}.`, `No Sub Assy queue for process line ${processFilter}.`)}
            </p>
          </div>
        </section>
      )}

      <div className="grid grid-2">
        <section className="card">
          <div className="section-head">
            <div>
              <h2 className="section-title">{t('Riwayat perubahan antrian', 'Queue Change History')}</h2>
              <p className="section-sub">{t('Aktivitas terbaru', 'Recent activity')} · {activeWorkArea?.label ?? (activeLine === 'all' ? t('semua line', 'all lines') : activeLine)}</p>
            </div>
            <Badge tone="neutral">{entries.length} {t('aktivitas', 'activities')}</Badge>
          </div>

          {entries.length > 0 ? (
            <div className="timeline">
              {entries.map((entry) => (
                <div className="timeline-item" key={entry.id}>
                  <span className="timeline-dot timeline-dot--sky" />
                  <div>
                    <div className="timeline-head">
                      <span className="timeline-title">{entry.title}</span>
                      <span className="timeline-time">{entry.time}</span>
                    </div>
                    <span className="timeline-text">{entry.detail}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <span className="small muted">{t('Belum ada aktivitas. Scan Supply dan riwayat cetak Kanban akan tercatat di sini.', 'No activity yet. Supply scans and Kanban print history will appear here.')}</span>
          )}
        </section>

        <div className="stack">
          <section className="card">
            <div className="section-head">
              <div>
                <h2 className="section-title">{t('Aturan antrean', 'Queue Rules')} {type}</h2>
                <p className="section-sub">{isAdmin ? t('Akses penuh: cetak lintas area dan shift, batalkan antrean.', 'Full access: print across areas and shifts, cancel queues.') : t('Cetak label tidak mengubah status produksi', 'Printing a label does not change production status')}</p>
              </div>
            </div>

            <div className="stack">
              <Callout tone="info" title={isAdmin ? t('Akses Admin', 'Admin Access') : t('Cetak label Kanban', 'Print Kanban Label')}>
                {isAdmin
                  ? t('Admin dapat mencetak Kanban lintas area dan shift, serta membatalkan antrean yang belum tercetak.', 'Admin can print Kanban labels across areas and shifts, and cancel queues that have not been printed.')
                  : t('Satu klik Cetak mengirim satu label Kanban ke Windows Spooler.', 'One click Print sends one Kanban label to the Windows Spooler.')}
              </Callout>
              <div className="glass-inset" style={{ padding: 14 }}>
                <div className="info-grid">
                  <div className="info-item"><span className="info-label">{t('Operator', 'Operator')}</span><span className="info-value info-value--strong">{user?.name ?? t('Operator', 'Operator')}</span></div>
                  <div className="info-item"><span className="info-label">{t('Device', 'Device')}</span><span className="info-value">{meta.device}</span></div>
                  <div className="info-item"><span className="info-label">{t('Line', 'Line')}</span><span className="info-value">{isAdmin || isManagement ? t('Semua robot', 'All Robots') : userLine} — {type}</span></div>
                  <div className="info-item"><span className="info-label">{t('Akses', 'Access')}</span><span className="info-value">{isAdmin ? t('Akses penuh', 'Full access') : isManagement ? t('Pemantauan saja', 'Monitoring only') : `${t('Aksi antrian', 'Queue Actions')} ${type}`}</span></div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
