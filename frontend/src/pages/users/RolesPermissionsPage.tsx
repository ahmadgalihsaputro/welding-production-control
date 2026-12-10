import { Check, ShieldCheck, SlidersHorizontal, UsersRound, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Avatar } from '../../components/ui/Avatar'
import { Badge } from '../../components/ui/Badge'
import { Callout } from '../../components/ui/Callout'
import { DataTable, type Column } from '../../components/ui/DataTable'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatCard } from '../../components/ui/StatCard'
import { roleLabels } from '../../data/accounts'
import { ALL_ROLES, navigation } from '../../data/navigation'
import { describeApiError } from '../../lib/api'
import { listUsers, type MasterUser } from '../../lib/masterApi'
import type { Role } from '../../types'

const roleOrder: Role[] = [
  'operator_assy',
  'operator_sub_assy',
  'operator_both',
  'leader',
  'admin',
  'management',
]
const roleTone: Record<Role, 'orange' | 'sky' | 'success' | 'warning' | 'neutral'> = {
  operator_assy: 'sky',
  operator_sub_assy: 'orange',
  operator_both: 'success',
  leader: 'orange',
  admin: 'warning',
  management: 'neutral',
}

interface PermissionRow {
  id: string
  group: string
  feature: string
  path: string
  roles: Role[]
}

// The navigation config is the real frontend access source used by the sidebar
// and route guards, so the matrix reads from it instead of a separate mock.
const permissionRows: PermissionRow[] = navigation.flatMap((group) =>
  group.items
    ? group.items.map((item) => ({
        id: item.path,
        group: group.label,
        feature: item.label,
        path: item.path,
        roles: item.roles,
      }))
    : [
        {
          id: group.path ?? group.id,
          group: group.label,
          feature: group.label,
          path: group.path ?? '',
          roles: group.roles ?? [],
        },
      ],
)

function PermissionMark({ allowed }: { allowed: boolean }) {
  return allowed ? (
    <span className="permission-mark permission-mark--yes" title="Diizinkan">
      <Check size={12} />
    </span>
  ) : (
    <span className="permission-mark permission-mark--no" title="Tidak diizinkan">
      <X size={12} />
    </span>
  )
}

export function RolesPermissionsPage() {
  const [users, setUsers] = useState<MasterUser[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    listUsers()
      .then((next) => {
        if (active) setUsers(next)
      })
      .catch((loadError) => {
        if (active) setError(describeApiError(loadError, 'Data user gagal dimuat.'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const usersForRole = (role: Role) => users.filter((user) => user.role === role)

  const columns: Column<PermissionRow>[] = [
    {
      key: 'feature',
      header: 'Fitur',
      render: (row) => (
        <div className="cell-stack">
          <span className="cell-main">{row.feature}</span>
          <span className="cell-sub">{row.group}</span>
        </div>
      ),
    },
    ...roleOrder.map((role) => ({
      key: role,
      header: roleLabels[role],
      align: 'center' as const,
      render: (row: PermissionRow) => <PermissionMark allowed={row.roles.includes(role)} />,
    })),
  ]

  return (
    <div className="page">
      <PageHeader
        eyebrow="User Management"
        title="Roles & Permissions"
        subtitle="Matriks hak akses per role. Sumbernya adalah konfigurasi navigasi yang dipakai sidebar dan route guard aplikasi."
        meta={
          <>
            <span className="page-meta__item">
              <ShieldCheck size={12} /> {ALL_ROLES.length} role
            </span>
            <span className="page-meta__item">
              <SlidersHorizontal size={12} /> {permissionRows.length} fitur
            </span>
          </>
        }
        actions={<Badge tone="neutral">Read-only reference</Badge>}
      />

      {error && (
        <Callout tone="danger" title="Data user gagal dimuat">
          {error}
        </Callout>
      )}
      {loading && (
        <Callout tone="info">Memuat jumlah akun per role dari server…</Callout>
      )}
      <Callout tone="info">
        Matriks ini mengikuti konfigurasi navigasi frontend yang benar-benar dipakai untuk menu dan route guard. Otorisasi endpoint tetap ditegakkan oleh backend.
      </Callout>

      <div className="kpi-grid kpi-grid--3">
        <StatCard label="Role terdefinisi" value={String(ALL_ROLES.length)} suffix="role" icon={ShieldCheck} tone="orange" note="Operator sampai management" />
        <StatCard label="Fitur dikontrol" value={String(permissionRows.length)} suffix="fitur" icon={SlidersHorizontal} tone="sky" note="Dari konfigurasi navigasi" />
        <StatCard label="Akun terhubung" value={String(users.length)} suffix="akun" icon={UsersRound} tone="green" note="Aktif & inactive" />
      </div>

      <div className="device-grid">
        {roleOrder.map((role) => {
          const roleUsers = usersForRole(role)
          const count = roleUsers.length
          const user = roleUsers[0]
          return (
            <div className="device-card" key={role}>
              <div className="device-card__top">
                <div className="user-cell">
                  <Avatar initials={user?.initials ?? '—'} name={roleLabels[role]} tone={role === 'admin' ? 'orange' : 'sky'} size="sm" />
                  <div className="user-cell__copy">
                    <strong>{roleLabels[role]}</strong>
                    <span>{count} akun</span>
                  </div>
                </div>
                <Badge tone={roleTone[role]}>{role}</Badge>
              </div>
              <p style={{ marginTop: 10 }}>
                {role === 'operator_assy' && 'Antrian Assy, print kanban, input produksi.'}
                {role === 'operator_sub_assy' && 'Antrian Sub Assy, print kanban, input produksi.'}
                {role === 'operator_both' && 'Antrian dan produksi Assy serta Sub Assy Robot G.'}
                {role === 'leader' && 'Monitoring penuh, approval, master data, laporan.'}
                {role === 'admin' && 'Kelola sistem, alokasikan permintaan ke shift, pantau produksi, cetak kanban lintas area dan shift, batalkan antrean, kelola stok, master data, dan pengguna.'}
                {role === 'management' && 'Read-only dashboard dan seluruh laporan.'}
              </p>
              <div className="device-card__foot">
                <span>{permissionRows.filter((row) => row.roles.includes(role)).length} fitur diizinkan</span>
                <span>{permissionRows.filter((row) => !row.roles.includes(role)).length} tidak</span>
              </div>
            </div>
          )
        })}
      </div>

      <section className="card">
        <div className="section-head">
          <div>
            <h2 className="section-title">Permission matrix</h2>
            <p className="section-sub">Centang berarti role dapat membuka menu/route tersebut</p>
          </div>
          <div className="row row--wrap" style={{ gap: 10 }}>
            <span className="row" style={{ gap: 5 }}>
              <PermissionMark allowed /> <span className="muted small">Diizinkan</span>
            </span>
            <span className="row" style={{ gap: 5 }}>
              <PermissionMark allowed={false} /> <span className="muted small">Tidak</span>
            </span>
          </div>
        </div>
        <DataTable
          columns={columns}
          rows={permissionRows}
          rowKey={(row) => row.id}
          minWidth={820}
          compact
          footer={
            <span className="muted small">
              Matriks read-only. Perubahan akses dilakukan lewat kode konfigurasi navigasi dan
              role akun; backend tetap menegakkan otorisasi endpoint.
            </span>
          }
        />
      </section>

      <Callout tone="warning" title="Prinsip least privilege">
        Berikan akses minimum yang dibutuhkan dan catat perubahan role pada audit log.
      </Callout>
    </div>
  )
}
