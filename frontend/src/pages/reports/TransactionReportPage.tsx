import { ArrowDownUp, CircleCheck, Clock3, ListFilter, ReceiptText, RefreshCw, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { DataTable, type Column } from '../../components/ui/DataTable'
import { Field } from '../../components/ui/Field'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatCard } from '../../components/ui/StatCard'
import { SearchInput } from '../../components/ui/SearchInput'
import { useAuth } from '../../contexts/AuthContext'
import { describeApiError } from '../../lib/api'
import { reverseLedgerEntry, listLedger, type LedgerEntryRecord } from '../../lib/inventoryApi'
import { formatNumber } from '../../lib/utils'

function formatTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function TransactionReportPage() {
  const { user } = useAuth()
  const [rows, setRows] = useState<LedgerEntryRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [type, setType] = useState('all')
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [pending, setPending] = useState<LedgerEntryRecord | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setRows(await listLedger())
    } catch (loadError) {
      setError(describeApiError(loadError, 'Laporan transaksi gagal dimuat.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const types = useMemo(
    () => Array.from(new Set(rows.map((row) => row.type))).sort(),
    [rows],
  )

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    const fromTime = from ? new Date(`${from}T00:00:00`).getTime() : null
    const toTime = to ? new Date(`${to}T23:59:59`).getTime() : null
    return rows.filter((row) => {
      const time = new Date(row.time).getTime()
      return (
        (type === 'all' || row.type === type) &&
        (fromTime === null || time >= fromTime) &&
        (toTime === null || time <= toTime) &&
        (!needle ||
          row.reference.toLowerCase().includes(needle) ||
          row.partNumber.toLowerCase().includes(needle) ||
          row.user.toLowerCase().includes(needle) ||
          row.location.toLowerCase().includes(needle))
      )
    })
  }, [from, rows, search, to, type])

  const storeIn = rows.filter((row) => row.type === 'Store In').length
  const netQty = rows.reduce((sum, row) => sum + row.qty, 0)
  const latest = rows[0]?.time ? formatTime(rows[0].time) : '—'

  const confirmDelete = useCallback(async () => {
    const row = pending
    if (!row || busyRef.current) return
    if (reason.trim().length < 3) {
      setError('Alasan koreksi wajib diisi minimal 3 karakter.')
      return
    }
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      await reverseLedgerEntry(row.id, reason.trim())
      await loadData()
    } catch (deleteError) {
      setError(describeApiError(deleteError, 'Transaksi gagal dikoreksi.'))
    } finally {
      busyRef.current = false
      setBusy(false)
      setPending(null)
      setReason('')
    }
  }, [loadData, pending, reason])

  const handleDialogClose = () => {
    const dialog = dialogRef.current
    const choice = dialog?.returnValue ?? ''
    if (dialog) dialog.returnValue = ''
    if (choice === 'reverse') void confirmDelete()
    else {
      setPending(null)
      setReason('')
    }
  }

  const columns: Column<LedgerEntryRecord>[] = [
    {
      key: 'reference',
      header: 'Transaksi',
      render: (row) => (
        <div className="cell-stack">
          <span className="cell-main mono">{row.reference}</span>
          <span className="cell-sub">{formatTime(row.time)} · {row.location}</span>
        </div>
      ),
    },
    { key: 'part', header: 'Part Number', render: (row) => <span className="mono strong">{row.partNumber}</span> },
    { key: 'type', header: 'Tipe', render: (row) => <Badge tone="neutral">{row.type}</Badge> },
    {
      key: 'qty',
      header: 'Qty',
      align: 'right',
      render: (row) => (
        <span className={`mono strong ${row.qty < 0 ? 'text-red' : row.qty > 0 ? 'text-green' : ''}`}>
          {row.qty > 0 ? '+' : ''}
          {formatNumber(row.qty)}
        </span>
      ),
    },
    { key: 'balance', header: 'Saldo', align: 'right', render: (row) => <span className="mono">{formatNumber(row.balance)}</span> },
    { key: 'user', header: 'User', render: (row) => <span className="muted small">{row.user}</span> },
    {
      key: 'action',
      header: 'Aksi',
      render: (row) =>
        user?.role === 'admin' ? (
          <Button
            size="sm"
            variant="danger"
            leftIcon={<RotateCcw size={13} />}
            disabled={busy}
            onClick={() => {
              setPending(row)
              setReason('')
              setError('')
              dialogRef.current?.showModal()
            }}
          >
            Koreksi
          </Button>
        ) : (
          <span className="muted small">—</span>
        ),
    },
  ]

  return (
    <div className="page">
      <PageHeader
        eyebrow="Reports"
        title="Transaction Report"
        subtitle="Jejak transaksi inventory langsung dari database. Admin dapat menghapus transaksi trial; stok dan saldo ledger disesuaikan."
        meta={
          <>
            <span className="page-meta__item">
              <ReceiptText size={12} /> {rows.length} transaksi
            </span>
            <span className="page-meta__item">
              <Clock3 size={12} /> Terakhir {latest}
            </span>
          </>
        }
        actions={
          <Button
            variant="secondary"
            leftIcon={<RefreshCw size={15} />}
            loading={loading}
            onClick={() => void loadData()}
          >
            Muat ulang
          </Button>
        }
      />

      {error && <Callout tone="danger" title="Gagal memuat">{error}</Callout>}

      <div className="kpi-grid">
        <StatCard label="Total transaksi" value={String(rows.length)} suffix="trx" icon={ReceiptText} tone="orange" note="Ledger nyata" />
        <StatCard label="Store In" value={String(storeIn)} suffix="trx" icon={CircleCheck} tone="green" note="Mutasi masuk" />
        <StatCard label="Net movement" value={formatNumber(netQty)} suffix="pcs" icon={ArrowDownUp} tone="sky" note="Semua transaksi" />
        <StatCard label="Ditampilkan" value={String(filtered.length)} suffix="trx" icon={ListFilter} tone="amber" note="Sesuai filter" />
      </div>

      <section className="card">
        <div className="report-filters">
          <Field label="Dari tanggal" htmlFor="tx-from">
            <input id="tx-from" type="date" className="input" value={from} onChange={(event) => setFrom(event.target.value)} />
          </Field>
          <Field label="Sampai tanggal" htmlFor="tx-to">
            <input id="tx-to" type="date" className="input" value={to} onChange={(event) => setTo(event.target.value)} />
          </Field>
          <Field label="Tipe transaksi" htmlFor="tx-type">
            <select id="tx-type" className="select" value={type} onChange={(event) => setType(event.target.value)}>
              <option value="all">Semua tipe</option>
              {types.map((name) => <option key={name}>{name}</option>)}
            </select>
          </Field>
          <SearchInput value={search} onChange={setSearch} placeholder="Cari referensi, part, user…" className="search-inline" />
        </div>
      </section>

      <section className="card">
        <DataTable
          columns={columns}
          rows={filtered}
          rowKey={(row) => row.id}
          minWidth={1000}
          footer={
            <div className="row row--between" style={{ width: '100%' }}>
              <span className="muted small">Menampilkan {filtered.length} dari {rows.length} transaksi</span>
              <span className="small">
                Net qty: <strong className="mono">{formatNumber(netQty)} pcs</strong>
              </span>
            </div>
          }
        />
      </section>

      <dialog
        ref={dialogRef}
        className="confirm-dialog"
        aria-labelledby="delete-transaction-title"
        onClose={handleDialogClose}
      >
        <h2 id="delete-transaction-title">Koreksi transaksi dengan reversal?</h2>
        <p>
          Transaksi <strong>{pending?.reference}</strong> untuk {pending?.partNumber} tidak dihapus.
          Sistem membuat transaksi <strong>Reversal</strong> baru dengan qty berlawanan. Transaksi asal
          dan seluruh histori tetap tersimpan.
        </p>
        <Field label="Alasan koreksi" htmlFor="reversal-reason">
          <input
            id="reversal-reason"
            className="input"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Contoh: salah input qty"
            maxLength={500}
            autoFocus
          />
        </Field>
        <form method="dialog" className="confirm-dialog__actions">
          <Button type="submit" value="cancel">Batal</Button>
          <Button type="submit" value="reverse" variant="danger" loading={busy} disabled={reason.trim().length < 3}>
            Koreksi
          </Button>
        </form>
      </dialog>
    </div>
  )
}
