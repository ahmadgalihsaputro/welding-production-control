import {
  Barcode,
  CheckCircle2,
  Link2,
  Printer,
  QrCode,
  RefreshCw,
  Save,
  ShieldAlert,
  Tag,
} from 'lucide-react'
import { QRCodeCanvas } from 'qrcode.react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { Field } from '../../components/ui/Field'
import { KanbanLabelPreview, type KanbanLabelData } from '../../components/ui/KanbanLabelPreview'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatCard } from '../../components/ui/StatCard'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { Toggle } from '../../components/ui/Toggle'
import { useAuth } from '../../contexts/AuthContext'
import { useConfirmation } from '../../contexts/ConfirmationContext'
import { usePreferences } from '../../contexts/PreferencesContext'
import { describeApiError } from '../../lib/api'
import { createA4SheetPng, createKanbanLabelPng, createPreviewKanbanId, kanbanQrValue } from '../../lib/kanbanLabelImage'
import { applyLayoutPatch, clampLabelLayout, DEFAULT_LABEL_LAYOUT, type LabelLayout } from '../../lib/kanbanLabelLayout'
import { composeLabelSize, LABEL_HEIGHT_OPTIONS, LABEL_WIDTH_OPTIONS, labelImageSize, parseLabelSize } from '../../lib/kanbanLabelSize'
import { listQueuePrintJobs, recoverQueuePrint, spoolKanbanLabel, type QueuePrintJobRecord } from '../../lib/printingApi'
import {
  listDevices,
  listKanbanPartConfigs,
  updateDevice,
  type DeviceRecord,
  type KanbanPartConfigRecord,
} from '../../lib/masterApi'
import {
  getPrintingSettings,
  savePrintingSettings,
  type PrintingSettings,
} from '../../lib/settingsApi'

const connectionLabel = { wireless: 'Wireless', bluetooth: 'Bluetooth', wired: 'Wired' } as const
const symbologyLabel: Record<PrintingSettings['symbology'], string> = {
  code128: 'Code 128',
  qr: 'QR Code',
  both: 'Code 128 + QR',
}

export function PrintingPage() {
  const { confirm } = useConfirmation()
  const { hasRole, user } = useAuth()
  const { t } = usePreferences()
  const [printers, setPrinters] = useState<DeviceRecord[]>([])
  const [configs, setConfigs] = useState<KanbanPartConfigRecord[]>([])
  const [settings, setSettings] = useState<PrintingSettings | null>(null)
  const [pending, setPending] = useState<PrintingSettings | null>(null)
  const [previewId, setPreviewId] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const testQrCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [printJobs, setPrintJobs] = useState<QueuePrintJobRecord[]>([])
  const [recoveryReason, setRecoveryReason] = useState('')
  const [recoveryBusyId, setRecoveryBusyId] = useState<string | null>(null)
  const noticeTimerRef = useRef<number | null>(null)

  const clearNotice = useCallback(() => {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = null
    setNotice('')
  }, [])

  const showNotice = useCallback((message: string) => {
    clearNotice()
    setNotice(message)
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice('')
      noticeTimerRef.current = null
    }, 3000)
  }, [clearNotice])

  useEffect(() => () => {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
  }, [])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [devices, kanbanConfigs, printing] = await Promise.all([
        listDevices(),
        listKanbanPartConfigs(),
        getPrintingSettings(),
      ])
      setPrinters(devices.filter((device) => device.type === 'Printer'))
      setConfigs(kanbanConfigs)
      setSettings(printing)
      setPending(null)
    } catch (loadError) {
      setError(describeApiError(loadError, t('Data printer dan cetak gagal dimuat.', 'Printer and printing data failed to load.')))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const loadPrintJobs = useCallback(async () => {
    if (!hasRole('admin')) return
    try {
      setPrintJobs(await listQueuePrintJobs())
    } catch (loadError) {
      setError(describeApiError(loadError, t('Riwayat job cetak gagal dimuat.', 'Print job history failed to load.')))
    }
  }, [hasRole, t])

  useEffect(() => {
    void loadPrintJobs()
  }, [loadPrintJobs])

  const uncertainJobs = printJobs.filter(
    (job) => job.spoolStatus === 'sending' || job.spoolStatus === 'unknown',
  )

  async function handleRecovery(job: QueuePrintJobRecord, action: 'mark-failed' | 'confirm-printed') {
    const reason = recoveryReason.trim()
    if (reason.length < 5) {
      setError(t('Alasan pemulihan wajib diisi minimal 5 karakter.', 'Recovery reason must be at least 5 characters.'))
      return
    }
    const confirmed = await confirm({
      title: action === 'confirm-printed' ? 'Konfirmasi label sudah tercetak' : 'Tandai cetak gagal',
      message:
        action === 'confirm-printed'
          ? `Pastikan label fisik untuk ${job.partNumber} (${job.model}) benar-benar keluar dari ${job.printerName}. Konfirmasi ini mencatat satu Store In dan tidak bisa diulang otomatis.`
          : `Job ${job.partNumber} (${job.model}) akan ditandai gagal dan antrean boleh dicetak ulang secara resmi. Periksa printer fisik dulu; jangan pakai opsi ini bila label mungkin sudah tercetak.`,
      confirmLabel: action === 'confirm-printed' ? 'Ya, sudah tercetak' : 'Ya, tandai gagal',
      tone: action === 'confirm-printed' ? 'primary' : 'danger',
    })
    if (!confirmed) return
    setRecoveryBusyId(job.id)
    setError('')
    try {
      await recoverQueuePrint({ queueItemId: job.queueItemId, action, reason })
      setRecoveryReason('')
      showNotice(
        action === 'confirm-printed'
          ? 'Status cetak dikonfirmasi dan Store In dicatat.'
          : 'Job ditandai gagal. Antrean dapat dicetak ulang lewat alur resmi.',
      )
      await loadPrintJobs()
    } catch (recoverError) {
      setError(describeApiError(recoverError, t('Pemulihan cetak gagal.', 'Print recovery failed.')))
    } finally {
      setRecoveryBusyId(null)
    }
  }

  const current = pending ?? settings
  const { width: widthValue, height: heightValue } = parseLabelSize(current?.labelSize ?? '100x150')
  const widthOptions = Array.from(new Set([...LABEL_WIDTH_OPTIONS, widthValue]))
  const heightOptions = Array.from(new Set([...LABEL_HEIGHT_OPTIONS, heightValue]))
  const previewConfig = configs.find((config) => config.id === previewId) ?? configs[0]
  const previewPrinter = previewConfig
    ? previewConfig.printer ?? printers.find((printer) => printer.isDefault) ?? null
    : null
  const previewPayload = previewConfig
    ? JSON.stringify({
        version: 1,
        preview: true,
        kanbanId: createPreviewKanbanId(),
        partNumber: previewConfig.partNumber,
        line: previewConfig.line,
        qty: previewConfig.quantity,
        model: previewConfig.model,
        storeLocation: previewConfig.storeLocation,
        kanbanType: previewConfig.kanbanType,
        partType: previewConfig.partType,
        process: previewConfig.process,
        nextProcess: previewConfig.nextProcess,
      })
    : ''
  const kanbanLabelData: KanbanLabelData | null = previewConfig
    ? {
        kanbanType: previewConfig.kanbanType,
        partType: previewConfig.partType,
        partNumber: previewConfig.partNumber,
        model: previewConfig.model,
        line: previewConfig.line,
        process: previewConfig.process,
        quantity: previewConfig.quantity,
        storeLocation: previewConfig.storeLocation,
        nextProcess: previewConfig.nextProcess,
        printerName: previewPrinter?.name ?? t('Default belum diatur', 'Default not set'),
        payload: previewPayload,
        operator: user?.name ?? '',
        shift: undefined,
        status: '',
        printedAt: new Date().toISOString(),
      }
    : null

  const updateSetting = <K extends keyof PrintingSettings>(key: K, value: PrintingSettings[K]) => {
    if (!current) return
    setPending({ ...current, [key]: value })
  }

  const updateLabelSize = (newSize: PrintingSettings['labelSize']) => {
    if (!current) return
    setPending({
      ...current,
      labelSize: newSize,
      labelLayout: clampLabelLayout(current.labelLayout, labelImageSize(newSize).height),
    })
  }

  const updateLayout = (patch: Partial<LabelLayout>) => {
    if (!current) return
    const labelHeightPx = labelImageSize(current.labelSize).height
    updateSetting('labelLayout', applyLayoutPatch(current.labelLayout, patch, labelHeightPx))
  }

  const handleQrDrag = (x: number, y: number) => {
    if (!hasRole('admin', 'leader')) return
    updateLayout({ qrX: x, qrY: y })
  }

  const handleSave = async () => {
    if (!pending) return
    const confirmed = await confirm({
      title: t('Simpan pengaturan cetak?', 'Save printing settings?'),
      message: t('Pengaturan printer, ukuran label, dan barcode akan berlaku untuk seluruh pengguna.', 'Printer, label size, and barcode settings will apply to all users.'),
      confirmLabel: t('Simpan pengaturan', 'Save settings'),
    })
    if (!confirmed) return
    setSaving(true)
    setError('')
    try {
      const saved = await savePrintingSettings(pending)
      setSettings(saved)
      setPending(null)
      showNotice(t('Pengaturan cetak berhasil disimpan.', 'Printing settings saved.'))
    } catch (saveError) {
      setError(describeApiError(saveError, t('Pengaturan cetak gagal disimpan.', 'Failed to save printing settings.')))
    } finally {
      setSaving(false)
    }
  }

  const handleTestPrint = async (printer: DeviceRecord) => {
    if (!kanbanLabelData || !settings || pending || !testQrCanvasRef.current) return
    const { width, height } = parseLabelSize(settings.labelSize)
    setTestingId(printer.id)
    setError('')
    clearNotice()
    try {
      const pngBase64 = settings.printMode === 'a4_4up'
        ? await createA4SheetPng(kanbanLabelData, testQrCanvasRef.current, settings.labelSize, settings.labelLayout)
        : await createKanbanLabelPng(kanbanLabelData, testQrCanvasRef.current, settings.labelSize, settings.labelLayout)
      await spoolKanbanLabel(printer.id, pngBase64)
      showNotice(settings.printMode === 'a4_4up'
        ? `${printer.windowsPrinterName} · A4 · 4 label per lembar · ${settings.copies} ${t('lembar', 'sheets')}`
        : `${printer.windowsPrinterName} · ${width} × ${height} mm · ${settings.copies} ${t('salinan', 'copies')}`)
    } catch (testError) {
      setError(describeApiError(testError, t('Uji cetak gagal.', 'Test print failed.')))
    } finally {
      setTestingId(null)
    }
  }

  const setDefaultPrinter = async (printer: DeviceRecord) => {
    const confirmed = await confirm({
      title: t('Jadikan printer default?', 'Set as default printer?'),
      message: `${printer.name} ${t('akan dipakai sebagai printer utama untuk Kanban yang tidak memilih printer lain.', 'will be the main printer for Kanban that does not select another printer.')}`,
      confirmLabel: t('Jadikan default', 'Set as default'),
    })
    if (!confirmed) return
    setBusyId(printer.id)
    setError('')
    clearNotice()
    try {
      await updateDevice(printer.id, { isDefault: true })
      showNotice(`${printer.name} ${t('dijadikan printer default.', 'set as the default printer.')}`)
      await loadData()
    } catch (actionError) {
      setError(describeApiError(actionError, t('Printer default gagal diubah.', 'Failed to change the default printer.')))
    } finally {
      setBusyId(null)
    }
  }

  const togglePrinterStatus = async (printer: DeviceRecord) => {
    const nextStatus: DeviceRecord['status'] = printer.status === 'online' ? 'offline' : 'online'
    const confirmed = await confirm({
      title: nextStatus === 'online' ? t('Hubungkan printer?', 'Connect printer?') : t('Putuskan printer?', 'Disconnect printer?'),
      message: `${nextStatus === 'online' ? t('Hubungkan', 'Connect') : t('Putuskan', 'Disconnect')} ${printer.name}? ${t('Status koneksi akan diperbarui di database.', 'The connection status will be updated in the database.')}`,
      confirmLabel: nextStatus === 'online' ? t('Hubungkan', 'Connect') : t('Putuskan', 'Disconnect'),
      tone: nextStatus === 'online' ? 'primary' : 'danger',
    })
    if (!confirmed) return
    setBusyId(printer.id)
    setError('')
    clearNotice()
    try {
      await updateDevice(printer.id, { status: nextStatus })
      showNotice(`${printer.name} ${nextStatus === 'online' ? t('dihubungkan', 'connected') : t('diputuskan', 'disconnected')}.`)
      await loadData()
    } catch (actionError) {
      setError(describeApiError(actionError, t('Status printer gagal diubah.', 'Failed to change printer status.')))
    } finally {
      setBusyId(null)
    }
  }

  const onlineCount = printers.filter((printer) => printer.status === 'online').length
  const defaultPrinter = printers.find((printer) => printer.isDefault)
  const linkedConfigs = configs.filter((config) => config.printer).length

  return (
    <div className="page">
      {hasRole('leader') && kanbanLabelData && (
        <div style={{ display: 'none' }}>
          <QRCodeCanvas ref={testQrCanvasRef} value={kanbanQrValue(kanbanLabelData)} size={360} level="M" />
        </div>
      )}
      <PageHeader
        eyebrow={t('Pengaturan', 'Settings')}
        title={t('Barcode & Printing', 'Barcode & Printing')}
        subtitle={t('Printer diambil dari Device Management. Setiap konfigurasi Kanban dapat memilih printer sendiri; pengaturan label dan barcode berlaku global.', 'Printers come from Device Management. Each Kanban configuration can select its own printer; label and barcode settings apply globally.')}
        meta={
          <>
            <span className="page-meta__item">
              <Printer size={12} /> {printers.length} {t('printer', 'printers')}
            </span>
            <span className="page-meta__item">
              <Link2 size={12} /> {linkedConfigs} {t('Kanban terhubung', 'Kanban linked')}
            </span>
          </>
        }
        actions={
          <Button variant="secondary" leftIcon={<RefreshCw size={15} />} loading={loading} onClick={() => void loadData()}>
            {t('Muat ulang', 'Reload')}
          </Button>
        }
      />

      {error && <Callout tone="danger" title={t('Aksi gagal', 'Action failed')}>{error}</Callout>}
      {notice && <Callout tone="success">{notice}</Callout>}
      {loading && printers.length === 0 && <Callout tone="info">{t('Memuat data printer dari server…', 'Loading printer data from the server...')}</Callout>}

      <div className="kpi-grid">
        <StatCard label={t('Printer terdaftar', 'Registered printers')} value={String(printers.length)} suffix={t('unit', 'units')} icon={Printer} tone="orange" note={t('Dari Device Management', 'From Device Management')} />
        <StatCard label={t('Online', 'Online')} value={String(onlineCount)} suffix={t('unit', 'units')} icon={CheckCircle2} tone="green" note={t('Siap mencetak', 'Ready to print')} />
        <StatCard label={t('Printer default', 'Default printer')} value={defaultPrinter?.name ?? '—'} icon={Tag} tone="sky" note={defaultPrinter?.model ?? t('Belum ditentukan', 'Not set')} />
        <StatCard label={t('Kanban terhubung', 'Linked Kanban')} value={String(linkedConfigs)} suffix={t('model', 'models')} icon={Link2} tone="amber" note={`${configs.length} ${t('konfigurasi Kanban', 'Kanban configurations')}`} />
      </div>

      <div className="report-split">
        <section className="card">
          <div className="section-head">
            <div>
              <h2 className="section-title">{t('Printer tersedia', 'Available printers')}</h2>
              <p className="section-sub">{t('Status, koneksi, dan Kanban yang memakai printer', 'Status, connection, and Kanban using the printer')}</p>
            </div>
            <Badge tone="neutral">Device Management</Badge>
          </div>
          {!hasRole('leader') && (
            <p className="muted small">{t('Uji cetak memakai akun leader.', 'Test print uses a leader account.')}</p>
          )}
          {pending && (
            <p className="muted small">{t('Preview menampilkan perubahan yang belum disimpan; uji cetak memakai pengaturan tersimpan. Simpan dulu untuk mencetak.', 'Preview shows unsaved edits; test print uses saved settings. Save first to print.')}</p>
          )}
          {printers.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 12px' }}>
              <p>{t('Belum ada printer terdaftar. Tambahkan perangkat bertipe Printer di Device Management.', 'No printers registered. Add a Printer device in Device Management.')}</p>
            </div>
          ) : (
            <div className="device-grid">
              {printers.map((printer) => (
                <div className="device-card" key={printer.id}>
                  <div className="device-card__top">
                    <span className="device-card__icon">
                      <Printer size={16} />
                    </span>
                    <StatusBadge status={printer.status} />
                  </div>
                  <h3>{printer.name}</h3>
                  <p>{printer.model ?? t('Model belum diisi', 'Model not filled in')}</p>
                  <div className="row row--wrap" style={{ gap: 6 }}>
                    {printer.connectionType && (
                      <Badge tone="sky">{connectionLabel[printer.connectionType]}</Badge>
                    )}
                    {printer.isDefault && <Badge tone="orange">Default</Badge>}
                  </div>
                  <div className="info-grid" style={{ marginTop: 10 }}>
                    <div className="info-item">
                      <span className="info-label">{t('Lokasi', 'Location')}</span>
                      <span className="info-value">{printer.location}</span>
                    </div>
                    <div className="info-item">
                      <span className="info-label">Kanban</span>
                      <span className="info-value">{printer.kanbanConfigCount} {t('konfigurasi', 'configurations')}</span>
                    </div>
                  </div>
                  <div className="device-card__foot">
                    <span className="muted small">{printer.assignedTo ?? t('Tanpa penanggung jawab', 'No assignee')}</span>
                    {printer.isDefault ? (
                      <Badge tone="orange">{t('Aktif', 'Active')}</Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busyId === printer.id}
                        onClick={() => void setDefaultPrinter(printer)}
                      >
                        {t('Set default', 'Set default')}
                      </Button>
                    )}
                  </div>
                  <div className="device-card__actions">
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={busyId === printer.id}
                      onClick={() => void togglePrinterStatus(printer)}
                      block
                    >
                      {printer.status === 'online' ? t('Putuskan koneksi', 'Disconnect') : t('Hubungkan printer', 'Connect printer')}
                    </Button>
                    {hasRole('leader') && (
                      <Button
                        size="sm"
                        variant="secondary"
                        leftIcon={<Printer size={12} />}
                        loading={testingId === printer.id}
                        disabled={printer.status !== 'online' || testingId !== null || !!pending}
                        onClick={() => void handleTestPrint(printer)}
                        block
                      >
                        {t('Uji cetak', 'Test print')}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <div style={{ display: 'grid', gap: 16 }}>
          <section className="card settings-card">
            <div className="settings-card__head">
              <h3>{t('Pengaturan cetak', 'Printing settings')}</h3>
              <p>{t('Berlaku untuk seluruh printer', 'Applies to all printers')}</p>
            </div>
            <div className="form-grid">
              <Field label={t('Mode cetak', 'Print mode')} htmlFor="print-mode">
                <select
                  id="print-mode"
                  className="select"
                  value={current?.printMode ?? 'a4_4up'}
                  onChange={(event) => updateSetting('printMode', event.target.value as PrintingSettings['printMode'])}
                >
                  <option value="a4_4up">A4 · 4 label per lembar</option>
                  <option value="thermal_single">Thermal · 1 label</option>
                </select>
              </Field>
              <Field label={t('Lebar label', 'Label width')} htmlFor="print-width">
                <select
                  id="print-width"
                  className="select"
                  value={widthValue}
                  onChange={(event) => updateLabelSize(composeLabelSize(Number(event.target.value), heightValue) as PrintingSettings['labelSize'])}
                >
                  {widthOptions.map((option) => (
                    <option key={option} value={option}>{option} mm</option>
                  ))}
                </select>
              </Field>
              <Field label={t('Panjang label', 'Label length')} htmlFor="print-height">
                <select
                  id="print-height"
                  className="select"
                  value={heightValue}
                  onChange={(event) => updateLabelSize(composeLabelSize(widthValue, Number(event.target.value)) as PrintingSettings['labelSize'])}
                >
                  {heightOptions.map((option) => (
                    <option key={option} value={option}>{option} mm</option>
                  ))}
                </select>
              </Field>
              <Field label={t('Resolusi', 'Resolution')} htmlFor="print-dpi">
                <select
                  id="print-dpi"
                  className="select"
                  value={current?.dpi ?? '203'}
                  onChange={(event) => updateSetting('dpi', event.target.value as PrintingSettings['dpi'])}
                >
                  <option value="203">203 dpi</option>
                  <option value="300">300 dpi</option>
                </select>
              </Field>
              <Field label={t('Jumlah salinan', 'Copies')} htmlFor="print-copies">
                <input
                  id="print-copies"
                  type="number"
                  className="input"
                  min={1}
                  max={10}
                  value={current?.copies ?? 1}
                  onChange={(event) => updateSetting('copies', Math.min(10, Math.max(1, Number(event.target.value) || 1)))}
                />
              </Field>
              <Field label={t('Barcode symbology', 'Barcode symbology')} htmlFor="print-symbology">
                <select
                  id="print-symbology"
                  className="select"
                  value={current?.symbology ?? 'code128'}
                  onChange={(event) => updateSetting('symbology', event.target.value as PrintingSettings['symbology'])}
                >
                  <option value="code128">Code 128</option>
                  <option value="qr">QR Code</option>
                  <option value="both">Code 128 + QR</option>
                </select>
              </Field>
            </div>
            <p className="muted small">{t('Ukuran label dipakai pada mode Thermal. Mode A4 memakai 4 label per lembar.', 'Label size applies to Thermal mode. A4 mode uses 4 labels per sheet.')}</p>
            <div className="switch-row">
              <div className="switch-copy">
                <strong>{t('Cetak otomatis', 'Auto print')}</strong>
                <span>{t('Print kanban langsung setelah store in / produksi selesai.', 'Print kanban immediately after store in / production completes.')}</span>
              </div>
              <Toggle
                checked={current?.autoPrint ?? false}
                onChange={(value) => updateSetting('autoPrint', value)}
                label={t('Cetak otomatis', 'Auto print')}
              />
            </div>
            <div className="form-actions">
              {pending && (
                <Button variant="secondary" onClick={() => setPending(null)} disabled={saving}>
                  {t('Batalkan', 'Cancel')}
                </Button>
              )}
              <Button
                variant="primary"
                leftIcon={<Save size={15} />}
                disabled={!pending || saving}
                loading={saving}
                onClick={() => void handleSave()}
              >
                {t('Simpan pengaturan', 'Save settings')}
              </Button>
            </div>
          </section>

          <Callout tone="info" title={t('Sinkron dengan Kanban', 'Synced with Kanban')}>
            {t('Printer pilihan Kanban Configuration dipakai lebih dulu; jika kosong, printer default dari Device Management.', 'The Kanban Configuration printer is used first; otherwise the default printer from Device Management.')}
          </Callout>
        </div>
      </div>

      {hasRole('admin', 'leader') && (
        <section className="card">
          <div className="section-head">
            <div>
              <h2 className="section-title">{t('Tata letak label', 'Label layout')}</h2>
              <p className="section-sub">{t('Atur posisi QR dan tata letak teks pada label.', 'Adjust QR position and label text layout.')}</p>
            </div>
          </div>
          <div className="form-grid">
            <Field label={t('Font', 'Font')} htmlFor="layout-font-family">
              <select
                id="layout-font-family"
                className="select"
                value={current?.labelLayout.fontFamily ?? DEFAULT_LABEL_LAYOUT.fontFamily}
                onChange={(event) => updateLayout({ fontFamily: event.target.value as LabelLayout['fontFamily'] })}
              >
                <option value="sans-serif">Sans Serif</option>
                <option value="serif">Serif</option>
                <option value="monospace">Monospace</option>
              </select>
            </Field>
            <Field label={t('Ukuran font', 'Font size')} htmlFor="layout-font-size">
              <input
                id="layout-font-size"
                type="number"
                className="input"
                min={14}
                max={64}
                value={current?.labelLayout.fontSize ?? DEFAULT_LABEL_LAYOUT.fontSize}
                onChange={(event) => updateLayout({ fontSize: Number(event.target.value) || DEFAULT_LABEL_LAYOUT.fontSize })}
              />
            </Field>
            <Field label={t('Jarak huruf', 'Letter spacing')} htmlFor="layout-letter-spacing">
              <input
                id="layout-letter-spacing"
                type="number"
                className="input"
                min={-2}
                max={12}
                value={current?.labelLayout.letterSpacing ?? DEFAULT_LABEL_LAYOUT.letterSpacing}
                onChange={(event) => updateLayout({ letterSpacing: Number(event.target.value) || DEFAULT_LABEL_LAYOUT.letterSpacing })}
              />
            </Field>
            <Field label={t('Jarak baris', 'Line spacing')} htmlFor="layout-line-spacing">
              <input
                id="layout-line-spacing"
                type="number"
                className="input"
                min={30}
                max={140}
                value={current?.labelLayout.lineSpacing ?? DEFAULT_LABEL_LAYOUT.lineSpacing}
                onChange={(event) => updateLayout({ lineSpacing: Number(event.target.value) || DEFAULT_LABEL_LAYOUT.lineSpacing })}
              />
            </Field>
            <Field label={t('Ukuran QR', 'QR size')} htmlFor="layout-qr-size">
              <input
                id="layout-qr-size"
                type="number"
                className="input"
                min={80}
                max={600}
                value={current?.labelLayout.qrSize ?? DEFAULT_LABEL_LAYOUT.qrSize}
                onChange={(event) => updateLayout({ qrSize: Number(event.target.value) || DEFAULT_LABEL_LAYOUT.qrSize })}
              />
            </Field>
          </div>
        </section>
      )}

      <section className="card">
        <div className="section-head">
          <div>
            <h2 className="section-title">{t('Preview label', 'Label preview')}</h2>
            <p className="section-sub">{t('Data diambil dari konfigurasi Kanban dan printer yang terhubung', 'Data comes from the Kanban configuration and connected printer')}</p>
          </div>
          <select
            className="select"
            style={{ width: 260 }}
            value={previewConfig?.id ?? ''}
            onChange={(event) => setPreviewId(event.target.value)}
            aria-label={t('Pilih konfigurasi Kanban untuk preview', 'Select a Kanban configuration for preview')}
            disabled={configs.length === 0}
          >
            {configs.length === 0 && <option value="">{t('Belum ada konfigurasi', 'No configuration yet')}</option>}
            {configs.map((config) => (
              <option key={config.id} value={config.id}>
                {config.partNumber} · {config.model}
              </option>
            ))}
          </select>
        </div>
        {previewConfig && kanbanLabelData ? (
          <KanbanLabelPreview data={kanbanLabelData} labelSize={current?.labelSize} printMode={current?.printMode} layout={current?.labelLayout} onQrDrag={handleQrDrag} />
        ) : (
          <div className="empty-state" style={{ padding: '24px 12px' }}>
            <p>{t('Tambahkan konfigurasi Kanban untuk melihat preview label.', 'Add a Kanban configuration to see the label preview.')}</p>
          </div>
        )}
      </section>

      <section className="card">
        <div className="section-head">
          <div>
            <h2 className="section-title">{t('Kanban & printer', 'Kanban & printer')}</h2>
            <p className="section-sub">{t('Daftar konfigurasi Kanban beserta printer yang dipakai', 'List of Kanban configurations and their printers')}</p>
          </div>
          <Badge tone="neutral">{configs.length} {t('konfigurasi', 'configurations')}</Badge>
        </div>
        {configs.length === 0 ? (
          <div className="empty-state" style={{ padding: '24px 12px' }}>
            <p>{t('Belum ada konfigurasi Kanban.', 'No Kanban configuration yet.')}</p>
          </div>
        ) : (
          <div className="pickup-preview">
            {configs.map((config) => (
              <div className="pickup-line" key={config.id}>
                <span className="row" style={{ gap: 8 }}>
                  <Barcode size={12} />
                  <span>
                    <strong>{config.partNumber}</strong>
                    <span className="muted small"> · {config.model} · {config.kanbanType} · {config.quantity} pcs</span>
                  </span>
                </span>
                <span className="row" style={{ gap: 6 }}>
                  {config.printer ? (
                    <>
                      <QrCode size={12} />
                      <strong>{config.printer.name}</strong>
                      <StatusBadge status={config.printer.status} />
                    </>
                  ) : (
                    <Badge tone="neutral">{t('Printer default', 'Default printer')}</Badge>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {hasRole('admin') && (
        <section className="card">
          <div className="section-head">
            <div>
              <h2 className="section-title">{t('Pemulihan cetak (Admin)', 'Print recovery (Admin)')}</h2>
              <p className="section-sub">
                {t(
                  'Hanya job yang status spooler-nya belum pasti. Periksa printer fisik sebelum memilih tindakan.',
                  'Only jobs whose spooler status is uncertain. Check the physical printer before choosing an action.',
                )}
              </p>
            </div>
            <Badge tone={uncertainJobs.length > 0 ? 'warning' : 'neutral'}>
              {uncertainJobs.length} {t('job', 'jobs')}
            </Badge>
          </div>
          <Callout tone="warning" title={t('Tidak ada cetak ulang otomatis', 'No automatic reprint')}>
            {t(
              'Sistem tidak mencoba ulang job yang statusnya belum pasti. Isi alasan, lalu pilih satu tindakan setelah memeriksa printer.',
              'The system never retries an uncertain job. Enter a reason, then choose one action after checking the printer.',
            )}
          </Callout>
          {uncertainJobs.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 12px' }}>
              <p>{t('Tidak ada job cetak yang menunggu pemulihan.', 'No print jobs awaiting recovery.')}</p>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              <Field label={t('Alasan pemulihan', 'Recovery reason')} htmlFor="print-recovery-reason">
                <textarea
                  id="print-recovery-reason"
                  className="input"
                  rows={2}
                  value={recoveryReason}
                  onChange={(event) => setRecoveryReason(event.target.value)}
                  placeholder={t('Contoh: label fisik tidak keluar setelah cek printer.', 'Example: no physical label after checking the printer.')}
                />
              </Field>
              {uncertainJobs.map((job) => (
                <div className="pickup-line" key={job.id} style={{ alignItems: 'flex-start', gap: 12 }}>
                  <span className="row" style={{ gap: 8 }}>
                    <ShieldAlert size={14} />
                    <span>
                      <strong>{job.partNumber}</strong>
                      <span className="muted small"> · {job.model} · {job.type} · {job.printerName}</span>
                      <span className="muted small" style={{ display: 'block' }}>
                        {new Date(job.createdAt).toLocaleString()} · {job.printedBy} · {job.spoolStatus}
                        {job.failureReason ? ` · ${job.failureReason}` : ''}
                      </span>
                    </span>
                  </span>
                  <span className="row" style={{ gap: 6 }}>
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={recoveryBusyId === job.id}
                      onClick={() => void handleRecovery(job, 'mark-failed')}
                    >
                      {t('Tandai gagal', 'Mark failed')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={recoveryBusyId === job.id}
                      onClick={() => void handleRecovery(job, 'confirm-printed')}
                    >
                      {t('Konfirmasi tercetak', 'Confirm printed')}
                    </Button>
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
