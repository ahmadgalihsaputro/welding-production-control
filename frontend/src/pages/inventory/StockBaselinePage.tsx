import { Calculator, PackageSearch, RefreshCw, Save, ShieldCheck, TriangleAlert, Warehouse } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Callout } from '../../components/ui/Callout'
import { DataTable, type Column } from '../../components/ui/DataTable'
import { PageHeader } from '../../components/ui/PageHeader'
import { SearchInput } from '../../components/ui/SearchInput'
import { StatCard } from '../../components/ui/StatCard'
import { Tabs } from '../../components/ui/Tabs'
import { useAuth } from '../../contexts/AuthContext'
import { ApiError, describeApiError } from '../../lib/api'
import { adjustStock, listStock, type StockItemRecord } from '../../lib/inventoryApi'
import { parsePhysicalCount } from '../../lib/stockBaseline'
import { formatNumber } from '../../lib/utils'

interface BaselineRow extends StockItemRecord {
  inputText: string
  physicalCount: number | null
  adjustment: number | null
  finalStore: number | null
  hasChange: boolean
  isValid: boolean
}

const categories = [
  'Assy',
  'Sub Assy',
  'Press Part',
  'Child Part',
  'Bolt',
  'Nut',
  'Bolt/Nut',
] as const

const statusTabs = [
  { value: 'all', label: 'Semua' },
  { value: 'hasChange', label: 'Ada Perubahan' },
  { value: 'noChange', label: 'Tidak Berubah' },
  { value: 'invalid', label: 'Input Invalid' },
  { value: 'safe', label: 'Aman' },
  { value: 'low', label: 'Low Stock' },
  { value: 'full', label: 'Full Store' },
  { value: 'empty', label: 'Kosong' },
]

function newOperationKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function StockBaselinePage() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'

  const [items, setItems] = useState<StockItemRecord[]>([])
  const [physicalInputs, setPhysicalInputs] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [failedParts, setFailedParts] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | typeof categories[number]>('all')
  const [statusFilter, setStatusFilter] = useState('all')
  // Key per part untuk logical save yang belum selesai. Retry memakai key yang sama.
  const attemptKeys = useRef<Record<string, string>>({})

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await listStock()
      setItems(data)
      setPhysicalInputs({})
      attemptKeys.current = {}
    } catch (loadError) {
      setError(describeApiError(loadError, 'Data stok gagal dimuat.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const rowsWithCalc = useMemo<BaselineRow[]>(() => {
    return items.map((item) => {
      const inputText = physicalInputs[item.partNumber] ?? String(item.store)
      const physicalCount = parsePhysicalCount(inputText)
      const isValid = physicalCount !== null
      const adjustment = isValid ? physicalCount - item.store : null
      return {
        ...item,
        inputText,
        physicalCount,
        adjustment,
        finalStore: physicalCount,
        hasChange: isValid && physicalCount !== item.store,
        isValid,
      }
    })
  }, [items, physicalInputs])

  // Pending changes dihitung dari SELURUH data, bukan hanya baris yang lolos filter.
  const pendingRows = useMemo(() => rowsWithCalc.filter((row) => row.hasChange), [rowsWithCalc])
  const invalidRows = useMemo(
    () => rowsWithCalc.filter((row) => physicalInputs[row.partNumber] !== undefined && !row.isValid),
    [rowsWithCalc, physicalInputs],
  )
  const pendingAdjustmentQty = pendingRows.reduce((sum, row) => sum + Math.abs(row.adjustment ?? 0), 0)

  const filteredRows = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return rowsWithCalc.filter((item) => {
      const matchCategory = categoryFilter === 'all' || item.category === categoryFilter
      const matchStatus =
        statusFilter === 'all' ||
        (statusFilter === 'hasChange' && item.hasChange) ||
        (statusFilter === 'noChange' && !item.hasChange) ||
        (statusFilter === 'invalid' && !item.isValid) ||
        (statusFilter !== 'hasChange' &&
          statusFilter !== 'noChange' &&
          statusFilter !== 'invalid' &&
          item.status === statusFilter)
      const matchSearch =
        !needle ||
        item.partNumber.toLowerCase().includes(needle) ||
        item.description.toLowerCase().includes(needle) ||
        item.location.toLowerCase().includes(needle)
      return matchCategory && matchStatus && matchSearch
    })
  }, [rowsWithCalc, search, categoryFilter, statusFilter])

  const hiddenPending = pendingRows.length - filteredRows.filter((row) => row.hasChange).length

  const handlePhysicalChange = (partNumber: string, value: string) => {
    // Nilai berubah = logical save baru; key lama tidak boleh dipakai lagi.
    delete attemptKeys.current[partNumber]
    setPhysicalInputs((prev) => ({ ...prev, [partNumber]: value }))
  }

  const handleReset = () => {
    setPhysicalInputs({})
    attemptKeys.current = {}
    setError('')
    setNotice('')
    setFailedParts([])
  }

  const handleSave = async () => {
    if (!isAdmin) {
      setError('Hanya Admin yang boleh melakukan stock baseline.')
      return
    }
    if (invalidRows.length > 0) {
      setError(
        `Isi hitung fisik tidak valid (harus bilangan bulat ≥ 0): ${invalidRows
          .map((row) => row.partNumber)
          .join(', ')}.`,
      )
      return
    }
    if (pendingRows.length === 0) {
      setNotice('Tidak ada perubahan untuk disimpan.')
      return
    }

    setSaving(true)
    setError('')
    setNotice('')
    setFailedParts([])

    const failed: string[] = []
    const conflicts: string[] = []
    const applied: Record<string, number> = {}
    let successCount = 0

    for (const row of pendingRows) {
      const partNumber = row.partNumber
      if (!attemptKeys.current[partNumber]) {
        attemptKeys.current[partNumber] = `${newOperationKey()}:${partNumber}`
      }

      try {
        await adjustStock({
          partNumber,
          newStore: row.physicalCount!,
          reason: `Stock baseline: fisik ${row.physicalCount} pcs (sistem ${row.store} pcs)`,
          location: row.location,
          idempotencyKey: attemptKeys.current[partNumber],
        })
        delete attemptKeys.current[partNumber]
        applied[partNumber] = row.physicalCount!
        successCount++
      } catch (saveError) {
        const code =
          saveError instanceof ApiError && saveError.details && typeof saveError.details === 'object'
            ? String((saveError.details as { code?: unknown }).code ?? '')
            : ''

        if (saveError instanceof ApiError && saveError.status === 409 && code === 'DUPLICATE_SAME_OPERATION') {
          // Backend membuktikan key ini sudah menyimpan operasi yang sama.
          delete attemptKeys.current[partNumber]
          applied[partNumber] = row.physicalCount!
          successCount++
          continue
        }

        if (saveError instanceof ApiError && saveError.status === 409) {
          // Key dipakai operasi lain. Buang key agar percobaan berikutnya memakai key baru.
          delete attemptKeys.current[partNumber]
          conflicts.push(partNumber)
          continue
        }

        // Gagal jaringan/server: key dipertahankan untuk retry logical save yang sama.
        failed.push(partNumber)
      }
    }

    setSaving(false)

    // Item yang sudah tersimpan tidak boleh dikirim ulang pada retry dengan key baru.
    if (Object.keys(applied).length > 0) {
      setItems((prev) =>
        prev.map((item) =>
          applied[item.partNumber] !== undefined ? { ...item, store: applied[item.partNumber] } : item,
        ),
      )
    }

    if (failed.length > 0 || conflicts.length > 0) {
      const parts = [...failed, ...conflicts]
      setFailedParts(parts)
      const partsText = parts.join(', ')
      if (conflicts.length > 0) {
        setError(
          `Konflik idempotency pada ${conflicts.join(', ')}: key sudah dipakai operasi lain. Muat ulang data lalu ulangi. ${successCount} berhasil, ${failed.length} gagal.`,
        )
      } else {
        setError(`${failed.length} item gagal disimpan (${partsText}). ${successCount} berhasil.`)
      }
      return
    }

    setNotice(`${successCount} item baseline berhasil disimpan ke ledger.`)
    await loadData()
  }

  const columns: Column<BaselineRow>[] = [
    {
      key: 'part',
      header: 'Part Number',
      render: (item) => (
        <div className="cell-stack">
          <span className="cell-main mono">{item.partNumber}</span>
          <span className="cell-sub">{item.description}</span>
        </div>
      ),
    },
    { key: 'category', header: 'Kategori', render: (item) => <Badge tone="neutral">{item.category}</Badge> },
    {
      key: 'location',
      header: 'Lokasi',
      render: (item) => <span className="stock-location">{item.location}</span>,
    },
    {
      key: 'store',
      header: 'Store Sistem',
      align: 'right',
      render: (item) => <span className="mono strong">{formatNumber(item.store)}</span>,
    },
    {
      key: 'physical',
      header: 'Hitung Fisik',
      align: 'right',
      render: (item) => (
        <input
          type="text"
          inputMode="numeric"
          className="input mono physical-input"
          style={{ width: 100 }}
          value={item.inputText}
          onChange={(event) => handlePhysicalChange(item.partNumber, event.target.value)}
          disabled={saving}
          aria-label={`Hitung fisik untuk ${item.partNumber}`}
          aria-invalid={!item.isValid}
          title={item.isValid ? '' : 'Harus bilangan bulat ≥ 0'}
        />
      ),
    },
    {
      key: 'adjustment',
      header: 'Adjustment',
      align: 'right',
      render: (item) => {
        if (!item.isValid) return <span className="mono muted">—</span>
        if (item.adjustment === 0) return <span className="mono muted">0</span>
        return (
          <span className={`mono strong ${(item.adjustment ?? 0) > 0 ? 'text-green' : 'text-red'}`}>
            {(item.adjustment ?? 0) > 0 ? '+' : ''}
            {formatNumber(item.adjustment ?? 0)}
          </span>
        )
      },
    },
    {
      key: 'finalStore',
      header: 'Saldo Akhir',
      align: 'right',
      render: (item) => {
        if (!item.isValid) return <span className="mono muted">—</span>
        return (
          <span className={`mono strong ${item.hasChange ? ((item.adjustment ?? 0) > 0 ? 'text-green' : 'text-red') : ''}`}>
            {formatNumber(item.finalStore ?? 0)}
          </span>
        )
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (item) => {
        if (!item.isValid) return <Badge tone="danger">Invalid</Badge>
        return <Badge tone={item.hasChange ? 'orange' : 'success'}>{item.hasChange ? 'Berubah' : 'Sama'}</Badge>
      },
    },
  ]

  if (!isAdmin) {
    return (
      <div className="page">
        <PageHeader
          eyebrow="Inventory Control"
          title="Stock Baseline"
          subtitle="Halaman ini hanya dapat diakses oleh Admin."
          meta={<ShieldCheck size={12} />}
        />
        <Callout tone="danger" title="Akses Ditolak">
          Hanya peran Admin yang dapat melakukan stock baseline / stock adjustment.
        </Callout>
      </div>
    )
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Inventory Control"
        title="Stock Baseline"
        subtitle="Masukkan hasil hitung fisik. Sistem menghitung adjustment = fisik − sistem, lalu menyimpan lewat ledger dan audit trail."
        meta={
          <>
            <span className="page-meta__item">
              <Warehouse size={12} /> {items.length} part number
            </span>
            <span className="page-meta__item">
              <Calculator size={12} /> {pendingRows.length} item berubah
            </span>
          </>
        }
        actions={
          <>
            <Button
              variant="secondary"
              leftIcon={<RefreshCw size={15} />}
              loading={loading}
              onClick={() => void loadData()}
            >
              Muat ulang
            </Button>
            <Button
              variant="secondary"
              leftIcon={<PackageSearch size={15} />}
              onClick={handleReset}
              disabled={saving}
            >
              Reset Input
            </Button>
            <Button
              variant="primary"
              leftIcon={<Save size={15} />}
              loading={saving}
              onClick={() => void handleSave()}
              disabled={saving || pendingRows.length === 0 || invalidRows.length > 0}
            >
              Simpan Baseline ({pendingRows.length})
            </Button>
          </>
        }
      />

      {error && (
        <Callout tone="danger" title="Gagal">
          {error}
          {failedParts.length > 0 && (
            <div className="small muted" style={{ marginTop: 6 }}>
              Item gagal: {failedParts.join(', ')}
            </div>
          )}
        </Callout>
      )}
      {notice && <Callout tone="success" title="Berhasil">{notice}</Callout>}
      {loading && items.length === 0 && <Callout tone="info">Memuat data stok…</Callout>}
      {invalidRows.length > 0 && (
        <Callout tone="warning" title="Input belum valid">
          {invalidRows.length} baris kosong atau bukan bilangan bulat ≥ 0:{' '}
          {invalidRows.map((row) => row.partNumber).join(', ')}. Isi angka 0 secara eksplisit bila stok
          fisik memang nol.
        </Callout>
      )}

      <Callout tone="info" title="Cara kerja stock baseline">
        <div className="small">
          Isi kolom <strong>Hitung Fisik</strong>. Kolom <strong>Adjustment</strong> (fisik − sistem) dan{' '}
          <strong>Saldo Akhir</strong> terhitung otomatis. Input kosong tidak dianggap nol; angka 0 harus
          diketik eksplisit. Setiap item disimpan lewat <code>applyStockMovement</code> →{' '}
          <code>LedgerEntry</code> (type Adjustment) + <code>AuditLog</code>. Idempotency key dibuat per
          operasi simpan dan dipakai ulang hanya untuk retry yang sama. Field <code>buffer</code> dan{' '}
          <code>safetyStock</code> tidak dipakai dalam perhitungan ini.
        </div>
      </Callout>

      <div className="kpi-grid">
        <StatCard label="Total Part Number" value={String(items.length)} suffix="PN" icon={Warehouse} tone="sky" />
        <StatCard
          label="Pending Changes"
          value={String(pendingRows.length)}
          suffix="PN"
          icon={TriangleAlert}
          tone={pendingRows.length > 0 ? 'orange' : 'green'}
          note="Seluruh data, bukan hasil filter"
        />
        <StatCard
          label="Total Adjustment Qty"
          value={formatNumber(pendingAdjustmentQty)}
          suffix="pcs"
          icon={Calculator}
          tone="amber"
        />
        <StatCard
          label="Input Invalid"
          value={String(invalidRows.length)}
          suffix="PN"
          icon={ShieldCheck}
          tone={invalidRows.length > 0 ? 'red' : 'purple'}
          note="Kosong / bukan integer ≥ 0"
        />
      </div>

      <section className="card">
        <div className="table-toolbar">
          <div className="toolbar-group">
            <Tabs items={statusTabs} value={statusFilter} onChange={setStatusFilter} ariaLabel="Filter status perubahan" />
            <div className="select-wrap">
              <select
                className="select"
                style={{ width: 170, height: 38, minHeight: 38 }}
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value as 'all' | typeof categories[number])}
                aria-label="Filter kategori"
              >
                <option value="all">Semua kategori</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
          </div>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Cari PN, deskripsi, atau lokasi…"
            className="search-inline"
          />
        </div>

        <DataTable
          columns={columns}
          rows={filteredRows}
          rowKey={(row) => row.id}
          minWidth={1200}
          emptyMessage={loading ? 'Memuat data stok…' : 'Belum ada data stok yang sesuai.'}
          footer={
            <>
              <span>
                Menampilkan <strong>{filteredRows.length}</strong> dari {items.length} PN
                {hiddenPending > 0 && (
                  <>
                    {' '}| <strong>{hiddenPending}</strong> perubahan pending di luar filter
                  </>
                )}
              </span>
              <span>
                {pendingRows.length > 0 ? (
                  <>
                    <TriangleAlert size={12} style={{ display: 'inline', marginRight: 4, verticalAlign: 'middle' }} />
                    <strong>{pendingRows.length}</strong> item akan di-baseline | total adjustment{' '}
                    <strong>{formatNumber(pendingAdjustmentQty)}</strong> pcs
                  </>
                ) : (
                  'Tidak ada perubahan'
                )}
              </span>
            </>
          }
        />
      </section>
    </div>
  )
}
