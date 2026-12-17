import { CalendarClock, Clock3, Coffee, Sun, Timer } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatCard } from '../../components/ui/StatCard'
import { Toggle } from '../../components/ui/Toggle'
import { useConfirmation } from '../../contexts/ConfirmationContext'
import { useShiftConfig } from '../../contexts/ShiftConfigContext'
import {
  readWorkdays,
  saveWorkdays,
  validateShiftConfigs,
  workingDays,
} from '../../data/productionPlanning'
import { describeApiError } from '../../lib/api'
import {
  patchShiftConfig,
  upsertShiftConfig,
  type ShiftConfigInput,
} from '../../lib/masterApi'
import type { ShiftConfig } from '../../types'

const OFFICIAL_HOURS: Record<string, { start: string; end: string }> = {
  'Shift 1': { start: '07:30', end: '20:29' },
  'Shift 2': { start: '20:30', end: '07:29' },
}

function officialHours(shift: ShiftConfig) {
  return OFFICIAL_HOURS[shift.name] ?? { start: shift.start, end: shift.end }
}

function toShiftInput(shift: ShiftConfig): ShiftConfigInput {
  const hours = officialHours(shift)
  return {
    name: shift.name,
    start: hours.start,
    end: hours.end,
    breakStart: shift.breakStart,
    breakEnd: shift.breakEnd,
    workHours: shift.workHours ?? 0,
    maxOvertimeMinutes: shift.maxOvertimeMinutes ?? 0,
    operatorCount: shift.operatorCount ?? 0,
    active: shift.active,
  }
}

function loadInitialWorkdayState(): { workdays: string[]; error: string } {
  try {
    return { workdays: readWorkdays(), error: '' }
  } catch (error) {
    return {
      workdays: [...workingDays.slice(0, 6)],
      error: error instanceof Error ? error.message : 'Data hari kerja gagal dibaca.',
    }
  }
}

function officialMinutes(shift: ShiftConfig): number {
  const { start, end } = officialHours(shift)
  const toMinutes = (value: string) => {
    const [hours, minutes] = value.split(':').map(Number)
    return (hours || 0) * 60 + (minutes || 0)
  }
  const span = toMinutes(end) - toMinutes(start)
  return span > 0 ? span : span + 24 * 60
}

export function ShiftsPage() {
  const { shifts: savedShifts, error: loadShiftError, reload } = useShiftConfig()
  const [shiftError, setShiftError] = useState('')
  const [workdayState, setWorkdayState] = useState(loadInitialWorkdayState)
  const [draftShifts, setDraftShifts] = useState<ShiftConfig[] | null>(null)
  const [draftWorkdays, setDraftWorkdays] = useState<string[] | null>(null)
  const [notice, setNotice] = useState('')
  const { confirm } = useConfirmation()
  const workdays = draftWorkdays ?? workdayState.workdays
  const shifts = draftShifts ?? savedShifts
  const shiftMessage = shiftError || loadShiftError
  const hasChanges =
    JSON.stringify(shifts) !== JSON.stringify(savedShifts) ||
    JSON.stringify(workdays) !== JSON.stringify(workdayState.workdays)
  const availableMinutes = shifts
    .filter((shift) => shift.active)
    .reduce((sum, shift) => sum + officialMinutes(shift), 0)

  const updateShift = (id: string, updates: Partial<ShiftConfig>) => {
    setDraftShifts(shifts.map((shift) => (shift.id === id ? { ...shift, ...updates } : shift)))
  }

  const toggleDay = (day: string) => {
    const next = workdays.includes(day)
      ? workdays.filter((item) => item !== day)
      : [...workdays, day]
    setDraftWorkdays(next)
  }

  const saveChanges = async () => {
    if (!hasChanges) return
    const confirmed = await confirm({
      title: 'Konfirmasi perubahan shift',
      message: 'Simpan perubahan jam kerja, jumlah operator, lembur, dan hari kerja?',
      confirmLabel: 'Simpan perubahan',
    })
    if (!confirmed) return

    try {
      setShiftError('')
      if (JSON.stringify(shifts) !== JSON.stringify(savedShifts)) {
        validateShiftConfigs(shifts)
        for (const shift of shifts) {
          const saved = savedShifts.find((item) => item.id === shift.id)
          if (!saved) {
            await upsertShiftConfig(toShiftInput(shift))
          } else if (JSON.stringify(saved) !== JSON.stringify(shift)) {
            await patchShiftConfig(shift.id, toShiftInput(shift))
          }
        }
        await reload()
        setDraftShifts(null)
      }
      if (JSON.stringify(workdays) !== JSON.stringify(workdayState.workdays)) {
        saveWorkdays(workdays)
        setWorkdayState({ workdays, error: '' })
        setDraftWorkdays(null)
      }
      setNotice('Perubahan shift dan hari kerja berhasil disimpan.')
    } catch (error) {
      setShiftError(describeApiError(error, 'Perubahan shift gagal disimpan.'))
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Master Data"
        title="Shift & Working Hours"
        subtitle="Atur jam kerja, operator, dan batas lembur untuk membantu Admin membagi beban permintaan produksi ke shift."
        meta={
          <span className="page-meta__item">
            <CalendarClock size={12} /> {new Date().toLocaleDateString('id-ID', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </span>
        }
        actions={
          <Button variant="primary" disabled={!hasChanges} onClick={() => void saveChanges()}>
            Simpan perubahan
          </Button>
        }
      />

      {notice && <Callout tone="success">{notice}</Callout>}
      <Callout tone="info" title="Jam kerja mengikuti aturan sistem">
        Shift 1 selalu 07:30–20:29 dan Shift 2 selalu 20:30–07:29 (Asia/Jakarta). Jam ini tidak
        dapat diedit karena dipakai langsung oleh logika scan. Anda hanya dapat mengaktifkan atau
        menonaktifkan shift, mengatur jumlah operator, dan batas lembur.
      </Callout>
      {shiftMessage && (
        <Callout tone="danger" title="Konfigurasi shift bermasalah">
          {shiftMessage}
        </Callout>
      )}
      {workdayState.error && (
        <Callout tone="danger" title="Konfigurasi hari kerja bermasalah">
          {workdayState.error}
        </Callout>
      )}

      <div className="kpi-grid">
        <StatCard label="Shift aktif" value={String(shifts.filter((shift) => shift.active).length)} suffix="shift" icon={Timer} tone="orange" note="Berlaku untuk Robot G & H" />
        <StatCard label="Jam tersedia / hari" value={(availableMinutes / 60).toFixed(1)} suffix="jam" icon={Clock3} tone="sky" note="Jam resmi sistem" />
        <StatCard label="Hari kerja" value={String(workdays.length)} suffix="hari" icon={Sun} tone="green" note="Senin–Sabtu" />
        <StatCard label="Shift terkonfigurasi" value={String(shifts.length)} suffix="shift" icon={Coffee} tone="amber" note="Shift 1 & Shift 2" />
      </div>

      <div className="device-grid">
        {shifts.map((shift) => (
          <div className="device-card" key={shift.id}>
            <div className="device-card__top">
              <span className="device-card__icon">
                <Clock3 size={16} />
              </span>
              <Toggle
                checked={shift.active}
                onChange={() => updateShift(shift.id, { active: !shift.active })}
                label={`Aktifkan ${shift.name}`}
              />
            </div>
            <h3>{shift.name}</h3>
            <p>{shift.active ? 'Beroperasi hari ini' : 'Tidak digunakan'}</p>

            <div className="shift-config-grid" style={{ marginTop: 11 }}>
              <div className="shift-config-item">
                <span>Jam kerja</span>
                <div className="shift-time-range">
                  <span className="mono strong">{officialHours(shift).start}</span>
                  <span aria-hidden="true">—</span>
                  <span className="mono strong">{officialHours(shift).end}</span>
                </div>
              </div>
              <div className="shift-config-item">
                <label htmlFor={`${shift.id}-workhours`}>Jam kerja normal (jam)</label>
                <input
                  id={`${shift.id}-workhours`}
                  className="input"
                  type="number"
                  min="1"
                  step="1"
                  value={shift.workHours ?? ''}
                  onChange={(event) => {
                    const value = event.target.value
                    const workHours = value === '' ? undefined : Number(value)
                    if (workHours === undefined || Number.isInteger(workHours) && workHours > 0) {
                      updateShift(shift.id, { workHours })
                    }
                  }}
                />
              </div>
              <div className="shift-config-item">
                <span>Istirahat</span>
                <div className="shift-time-range">
                  <span className="mono">{shift.breakStart}</span>
                  <span aria-hidden="true">—</span>
                  <span className="mono">{shift.breakEnd}</span>
                </div>
              </div>
              <div className="shift-config-item">
                <label htmlFor={`${shift.id}-operators`}>Jumlah operator</label>
                <input
                  id={`${shift.id}-operators`}
                  className="input"
                  type="number"
                  min="1"
                  step="1"
                  placeholder="Belum diatur"
                  value={shift.operatorCount ?? ''}
                  onChange={(event) => {
                    const value = event.target.value
                    const operatorCount = value === '' ? undefined : Number(value)
                    if (operatorCount === undefined || Number.isInteger(operatorCount) && operatorCount > 0) {
                      updateShift(shift.id, { operatorCount })
                    }
                  }}
                />
              </div>
              <div className="shift-config-item">
                <label htmlFor={`${shift.id}-overtime`}>Batas lembur (opsional, menit)</label>
                <input
                  id={`${shift.id}-overtime`}
                  className="input"
                  type="number"
                  min="0"
                  max={shift.name === 'Shift 1' ? 200 : shift.name === 'Shift 2' ? 150 : undefined}
                  step="15"
                  placeholder="Tidak ditetapkan"
                  value={shift.maxOvertimeMinutes ?? ''}
                  onChange={(event) => {
                    const value = event.target.value
                    const maxOvertimeMinutes = value === '' ? undefined : Number(value)
                    const maxAllowed = shift.name === 'Shift 1' ? 200 : shift.name === 'Shift 2' ? 150 : Infinity
                    if (maxOvertimeMinutes === undefined || (Number.isInteger(maxOvertimeMinutes) && maxOvertimeMinutes >= 0 && maxOvertimeMinutes <= maxAllowed)) {
                      updateShift(shift.id, { maxOvertimeMinutes })
                    }
                  }}
                />
              </div>
            </div>

            <div className="device-card__foot">
              <span>
                {shift.active
                  ? `${(officialMinutes(shift) / 60).toFixed(1)} jam tersedia · ${shift.operatorCount ?? 'Operator belum diatur'}`
                  : 'Target tidak dialokasikan'}
              </span>
              <Badge tone={shift.active ? 'success' : 'neutral'}>
                {shift.active ? 'Active' : 'Inactive'}
              </Badge>
            </div>
          </div>
        ))}
      </div>

      <div className="report-split">
        <section className="card section-card">
          <div className="section-head">
            <div>
              <h2 className="section-title">Hari kerja</h2>
              <p className="section-sub">Pilih hari operasional produksi</p>
            </div>
            <Badge tone="neutral">{workdays.length} hari</Badge>
          </div>
          <div className="form-grid">
            {workingDays.map((day) => (
              <label key={day} className="switch-row" style={{ cursor: 'pointer' }}>
                <div className="switch-copy">
                  <strong>{day}</strong>
                  <span>{workdays.includes(day) ? 'Hari kerja' : 'Hari libur'}</span>
                </div>
                <Toggle
                  checked={workdays.includes(day)}
                  onChange={() => toggleDay(day)}
                  label={`Atur ${day}`}
                />
              </label>
            ))}
          </div>
        </section>

        <div style={{ display: 'grid', gap: 16 }}>
          <Callout tone="warning" title="Shift nonaktif">
            Menonaktifkan satu shift hanya menolak scan pada shift tersebut. Shift lain tetap
            berjalan. Shift target tetap menerima antrean pada jendela berikutnya.
          </Callout>
        </div>
      </div>
    </div>
  )
}
