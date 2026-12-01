export type ScanEventSource = 'wireless' | 'hid' | 'manual' | 'snapshot'

export interface ScanEvent {
  destination: 'supplier' | 'assy' | 'sub-assy' | 'part'
  partNumber: string
  requestCode: string
  source: ScanEventSource
  at: string
}

export interface ScanPendingCounts {
  assy: number
  subAssy: number
  part: number
  supplier: number
}

export interface ScanSnapshot {
  pending: ScanPendingCounts
  latest: ScanEvent | null
}

export interface DashboardScanState {
  pending: ScanPendingCounts | null
  latest: ScanEvent | null
  seenRequestCodes: string[]
}

export function applyScanSnapshot(_state: DashboardScanState, snapshot: ScanSnapshot): DashboardScanState {
  return {
    pending: { ...snapshot.pending },
    latest: snapshot.latest,
    seenRequestCodes: snapshot.latest ? [snapshot.latest.requestCode] : [],
  }
}

export function applyScanEvent(state: DashboardScanState, event: ScanEvent): DashboardScanState {
  if (state.seenRequestCodes.includes(event.requestCode)) return state
  if (state.latest && event.at <= state.latest.at) return state
  return {
    ...state,
    latest: event,
    seenRequestCodes: [...state.seenRequestCodes, event.requestCode],
  }
}
