import { useSyncExternalStore } from 'react'
import { usePreferences } from '../../contexts/PreferencesContext'
import { Badge } from '../ui/Badge'
import {
  clearScannerDiagnostics,
  getScannerDiagnostics,
  subscribeScannerDiagnostics,
} from '../../lib/scannerDiagnostics'

function timeOf(at: number): string {
  return new Date(at).toLocaleTimeString('id-ID', { hour12: false }) + `.${String(at % 1000).padStart(3, '0')}`
}

export function ScannerDiagnosticsPanel() {
  const { t } = usePreferences()
  const { keys, lastApi, captured } = useSyncExternalStore(
    subscribeScannerDiagnostics,
    getScannerDiagnostics,
    getScannerDiagnostics,
  )

  return (
    <section className="card">
      <div className="section-head">
        <div>
          <h2 className="section-title">{t('Diagnostik penerimaan scan', 'Scan intake diagnostics')}</h2>
          <p className="section-sub">
            {t(
              'Penerima hanya aktif di tab WPC yang sedang fokus dan sudah login. Jika Notepad yang fokus, tombol keyboard masuk ke Notepad, bukan ke WPC.',
              'The receiver only listens in the focused, signed-in WPC tab. If Notepad has focus, keystrokes go to Notepad, not WPC.',
            )}
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={clearScannerDiagnostics}>
          {t('Bersihkan', 'Clear')}
        </button>
      </div>

      <p className="section-sub">
        {t('Kode terakhir ditangkap penerima:', 'Last code captured by the receiver:')}{' '}
        <span className="mono">{captured ?? t('belum ada', 'none yet')}</span>
      </p>
      <p className="section-sub">
        {t('Hasil API terakhir:', 'Last API result:')}{' '}
        {lastApi ? (
          <Badge tone={lastApi.ok ? 'success' : 'danger'}>{lastApi.message}</Badge>
        ) : (
          t('belum ada scan terkirim', 'no scan sent yet')
        )}
      </p>

      {keys.length === 0 ? (
        <p className="section-sub">
          {t(
            'Belum ada tombol diterima. Klik di dalam halaman ini, lalu scan dari Code To PC.',
            'No key received yet. Click inside this page, then scan from Code To PC.',
          )}
        </p>
      ) : (
        <div className="table-wrap">
          <table className="data-table table-compact">
            <thead>
              <tr>
                <th>{t('Waktu', 'Time')}</th>
                <th>{t('Tombol', 'Key')}</th>
                <th>{t('Jeda', 'Gap')}</th>
                <th>{t('Keputusan', 'Decision')}</th>
                <th>{t('Alasan', 'Reason')}</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((entry) => (
                <tr key={entry.id}>
                  <td className="mono">{timeOf(entry.at)}</td>
                  <td className="mono">{entry.key === ' ' ? 'Space' : entry.key}</td>
                  <td className="mono">{entry.gapMs === null ? '-' : `${entry.gapMs} ms`}</td>
                  <td>{entry.decision}</td>
                  <td>
                    {entry.reason}
                    {entry.bufferLength > 0 ? ` · buffer ${entry.bufferLength}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
