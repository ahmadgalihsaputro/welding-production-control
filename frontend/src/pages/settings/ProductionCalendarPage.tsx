import { Calendar, CheckCircle, Clock3, RefreshCw, Save, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { DataTable, type Column } from '../../components/ui/DataTable'
import { Field } from '../../components/ui/Field'
import { PageHeader } from '../../components/ui/PageHeader'
import { useConfirmation } from '../../contexts/ConfirmationContext'
import { describeApiError } from '../../lib/api'
import type { ProductionCalendarSource } from '../../lib/settingsApi'
import { getProductionCalendar, saveProductionCalendar } from '../../lib/settingsApi'

const WEEKDAY_NAMES = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu']

interface CalendarConfig {
  workdays: number[]
  holidays: string[]
  collectiveLeave: string[]
  workingOverrides: string[]
}

function toCalendarConfig(source: ProductionCalendarSource): CalendarConfig {
  return {
    workdays: source.workdays,
    holidays: source.holidays,
    collectiveLeave: source.collectiveLeave ?? [],
    workingOverrides: source.workingOverrides ?? [],
  }
}

function loadCalendar(): Promise<ProductionCalendarSource> {
  return getProductionCalendar()
}

function saveCalendar(config: CalendarConfig): Promise<ProductionCalendarSource> {
  return saveProductionCalendar(config)
}

export function ProductionCalendarPage() {
  const { confirm } = useConfirmation()
  const [config, setConfig] = useState<CalendarConfig>({
    workdays: [1, 2, 3, 4, 5],
    holidays: [],
    collectiveLeave: [],
    workingOverrides: [],
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [source, setSource] = useState<'default' | 'configured'>('default')
  const [configuredAt, setConfiguredAt] = useState<string | undefined>()

  const loadData = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await loadCalendar()
      setConfig(toCalendarConfig(data))
      setSource(data.source)
      setConfiguredAt(data.configuredAt)
    } catch (loadError) {
      setError(describeApiError(loadError, 'Gagal memuat kalender produksi.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [])

  const dirty = source === 'default' || JSON.stringify(config) !== JSON.stringify(toCalendarConfig({
    workdays: [1, 2, 3, 4, 5],
    holidays: [],
    source: 'default',
  }))

  const updateWorkday = (day: number, checked: boolean) => {
    setConfig((prev) => {
      const workdays = new Set(prev.workdays)
      if (checked) workdays.add(day)
      else workdays.delete(day)
      return { ...prev, workdays: [...workdays].sort() }
    })
    setMessage('')
  }

  const toggleHolidays = (date: string) => {
    setConfig((prev) => {
      const holidays = prev.holidays.includes(date)
        ? prev.holidays.filter((d) => d !== date)
        : [...prev.holidays, date].sort()
      return { ...prev, holidays }
    })
    setMessage('')
  }

  const addHoliday = () => {
    const date = prompt('Masukkan tanggal (YYYY-MM-DD):', '')
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    setConfig((prev) => ({
      ...prev,
      holidays: [...new Set([...prev.holidays, date])].sort(),
    }))
  }

  const addCollectiveLeave = () => {
    const date = prompt('Masukkan tanggal cuti bersama (YYYY-MM-DD):', '')
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    setConfig((prev) => ({
      ...prev,
      collectiveLeave: [...new Set([...prev.collectiveLeave, date])].sort(),
    }))
  }

  const removeCollectiveLeave = (date: string) => {
    setConfig((prev) => ({
      ...prev,
      collectiveLeave: prev.collectiveLeave.filter((d) => d !== date),
    }))
    setMessage('')
  }

  const toggleWorkingOverride = (date: string) => {
    setConfig((prev) => {
      const workingOverrides = prev.workingOverrides.includes(date)
        ? prev.workingOverrides.filter((d) => d !== date)
        : [...prev.workingOverrides, date].sort()
      return { ...prev, workingOverrides }
    })
    setMessage('')
  }

  const addWorkingOverride = () => {
    const date = prompt('Masukkan tanggal working override (YYYY-MM-DD):', '')
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    setConfig((prev) => ({
      ...prev,
      workingOverrides: [...new Set([...prev.workingOverrides, date])].sort(),
    }))
  }

  const handleSave = async () => {
    const confirmed = await confirm({
      title: 'Simpan kalender produksi?',
      message: source === 'default'
        ? 'Kalender produksi akan dikonfigurasi dengan workdays, holidays, dan working overrides yang dipilih.'
        : 'Kalender produksi akan diperbarui dengan konfigurasi yang dipilih.',
      confirmLabel: 'Simpan perubahan',
    })
    if (!confirmed) return

    setSaving(true)
    setError('')
    setMessage('')
    try {
      const saved = await saveCalendar(config)
      setConfig(toCalendarConfig(saved))
      setSource(saved.source)
      setConfiguredAt(saved.configuredAt)
      setMessage('Kalender produksi berhasil disimpan.')
    } catch (saveError) {
      setError(describeApiError(saveError, 'Gagal menyimpan kalender.'))
    } finally {
      setSaving(false)
    }
  }

  const handleReset = async () => {
    const confirmed = await confirm({
      title: 'Reset ke konfigurasi default?',
      message: 'Workdays akan diatur ulang ke Senin-Jumat, holidays dan working overrides akan dihapus.',
      confirmLabel: 'Reset',
      tone: 'danger',
    })
    if (!confirmed) return

    setLoading(true)
    setError('')
    setMessage('')
    try {
      const saved = await saveCalendar({
        workdays: [1, 2, 3, 4, 5],
        holidays: [],
        collectiveLeave: [],
        workingOverrides: [],
      })
      setConfig(toCalendarConfig(saved))
      setSource(saved.source)
      setConfiguredAt(saved.configuredAt)
      setMessage('Kalender berhasil direset ke default.')
    } catch (resetError) {
      setError(describeApiError(resetError, 'Gagal reset kalender.'))
    } finally {
      setLoading(false)
    }
  }

  if (loading) {
    return (
      <div className="page">
        <PageHeader
          eyebrow="Pengaturan"
          title="Kalender Produksi"
          subtitle="Konfigurasi hari kerja, hari libur, dan override produksi."
        />
        <div className="card">
          <p>Memuat data kalender...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Pengaturan"
        title="Kalender Produksi"
        subtitle="Konfigurasi hari kerja, hari libur nasional, cuti bersama, dan working overrides untuk produksi."
        meta={
          <Badge tone={source === 'configured' ? 'success' : 'info'}>
            {source === 'configured' ? 'Telah dikonfigurasi' : 'Default'}
          </Badge>
        }
        actions={
          <Button
            variant="secondary"
            leftIcon={<RefreshCw size={15} />}
            onClick={loadData}
          >
            Muat ulang
          </Button>
        }
      />

      {message && <Callout tone="success">{message}</Callout>}
      {error && <Callout tone="danger" title="Kesalahan">{error}</Callout>}

      {!message && !error && !dirty && (
        <Callout tone="info">
          Semua pengaturan telah disimpan. Klik "Simpan" untuk mengubah konfigurasi.
        </Callout>
      )}

      <div className="report-split">
        <div style={{ display: 'grid', gap: 16, flex: 1 }}>
          <section className="card">
            <div className="settings-card__head">
              <h3>Hari Kerja</h3>
              <p>Senin-Jumat (1-5) adalah hari kerja standar. Sabtu (6) dan Minggu (7) non-kerja secara default.</p>
            </div>
            <div className="grid grid--cols-4" style={{ gap: 12 }}>
              {WEEKDAY_NAMES.map((name, idx) => {
                const day = idx + 1
                const isWorkday = config.workdays.includes(day)
                return (
                  <label key={day} className="chip-input">
                    <input
                      type="checkbox"
                      checked={isWorkday}
                      onChange={(e) => updateWorkday(day, e.target.checked)}
                    />
                    <span>{name} {isWorkday && <CheckCircle size={12} className="success" />}</span>
                  </label>
                )
              })}
            </div>
          </section>

          <section className="card">
            <div className="settings-card__head">
              <h3>Hari Libur</h3>
              <p>Tanggal yang tidak pernah ada produksi.</p>
            </div>
            {config.holidays.length > 0 ? (
              <DataTable
                columns={[
                  { key: 'date', header: 'Tanggal', render: (d: string) => d },
                  {
                    key: 'action',
                    header: '',
                    render: (d: string) => (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => toggleHolidays(d)}
                      >
                        <XCircle size={14} />
                      </Button>
                    ),
                  },
                ] as Column<string>[]}
                rows={config.holidays}
                rowKey={(d) => d}
                minWidth={300}
              />
            ) : (
              <p className="muted">Tidak ada hari libur yang dikonfigurasi.</p>
            )}
            <div style={{ marginTop: 12 }}>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<Calendar size={14} />}
                onClick={addHoliday}
              >
                Tambah hari libur
              </Button>
            </div>
          </section>
        </div>

        <div style={{ display: 'grid', gap: 16, flex: 1 }}>
          <section className="card">
            <div className="settings-card__head">
              <h3>Working Overrides</h3>
              <p>Mengatur tanggal tertentu sebagai hari kerja meskipun normalnya non-kerja (mis: Sabtu kerja).</p>
            </div>
            {config.workingOverrides.length > 0 ? (
              <DataTable
                columns={[
                  { key: 'date', header: 'Tanggal', render: (d: string) => d },
                  {
                    key: 'action',
                    header: '',
                    render: (d: string) => (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => toggleWorkingOverride(d)}
                      >
                        <XCircle size={14} />
                      </Button>
                    ),
                  },
                ] as Column<string>[]}
                rows={config.workingOverrides}
                rowKey={(d) => d}
                minWidth={300}
              />
            ) : (
              <p className="muted">Tidak ada working override yang dikonfigurasi.</p>
            )}
            <div style={{ marginTop: 12 }}>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<Clock3 size={14} />}
                onClick={addWorkingOverride}
              >
                Tambah working override
              </Button>
            </div>
          </section>

          <section className="card">
            <div className="settings-card__head">
              <h3>Cuti Bersama (Kandidat)</h3>
              <p>Tanggal cuti bersama yang dapat dikonfirmasi sebagai hari libur produksi.</p>
            </div>
            {config.collectiveLeave.length > 0 ? (
              <DataTable
                columns={[
                  { key: 'date', header: 'Tanggal', render: (d: string) => d },
                  {
                    key: 'action',
                    header: '',
                    render: (d: string) => (
                      <Button size="sm" variant="ghost" onClick={() => removeCollectiveLeave(d)}>
                        <XCircle size={14} />
                      </Button>
                    ),
                  },
                ] as Column<string>[]}
                rows={config.collectiveLeave}
                rowKey={(d) => d}
                minWidth={300}
              />
            ) : (
              <p className="muted">Tidak ada kandidat cuti bersama.</p>
            )}
            <div style={{ marginTop: 12 }}>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<Calendar size={14} />}
                onClick={addCollectiveLeave}
              >
                Tambah kandidat cuti bersama
              </Button>
            </div>
            <div style={{ marginTop: 12 }}>
              <p className="muted small">
                Cuti bersama dapat dikonfirmasi atau diubah menjadi hari kerja oleh Admin.
              </p>
            </div>
          </section>

          <section className="card">
            <div className="settings-card__head">
              <h3>Info Konfigurasi</h3>
            </div>
            <div className="info-list">
              <div className="info-item">
                <span className="info-label">Sumber:</span>
                <Badge tone={source === 'configured' ? 'success' : 'info'}>
                  {source === 'configured' ? 'Dikonfigurasi Admin' : 'Default sistem'}
                </Badge>
              </div>
              {configuredAt && (
                <div className="info-item">
                  <span className="info-label">Terverima di:</span>
                  <span className="info-value">{new Date(configuredAt).toLocaleString('id-ID')}</span>
                </div>
              )}
              <div className="info-item">
                <span className="info-label">Workdays aktif:</span>
                <span className="info-value">{config.workdays.length} ({config.workdays.join(', ')})</span>
              </div>
              <div className="info-item">
                <span className="info-label">Holidays:</span>
                <span className="info-value">{config.holidays.length}</span>
              </div>
              <div className="info-item">
                <span className="info-label">Collective Leave:</span>
                <span className="info-value">{config.collectiveLeave.length}</span>
              </div>
            </div>
            <div style={{ marginTop: 12 }} className="row row--between">
              <Button
                type="button"
                variant="secondary"
                onClick={loadData}
                disabled={loading}
              >
                Muat ulang
              </Button>
              <div className="row" style={{ gap: 8 }}>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => handleReset()}
                  disabled={saving || !dirty}
                >
                  Reset
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  leftIcon={<Save size={15} />}
                  onClick={handleSave}
                  disabled={!dirty || saving}
                  loading={saving}
                >
                  Simpan
                </Button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
