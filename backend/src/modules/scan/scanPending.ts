import { prisma } from '../../shared/prisma.js'
import type { ScanEvent } from '../../shared/scanEvents.js'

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

interface CountDelegate {
  count(args: any): Promise<number>
}

interface FindDelegate {
  findMany(args: any): Promise<Array<Record<string, any>>>
}

export interface ScanPendingClient {
  productionRequest: CountDelegate & FindDelegate
  queueItem: CountDelegate & FindDelegate
  materialRequest: CountDelegate & FindDelegate
}

const latestLimit = 5

/** Null means unrestricted (Admin/Leader/Management); a filter scopes operators. */
export type ScanQueueScope = Record<string, unknown> | null

// Operators never see supplier material requests, so that count stays at zero.
const denied = { id: { in: [] } }

function scoped(where: Record<string, unknown>, scope: ScanQueueScope): Record<string, unknown> {
  return scope ? { AND: [where, scope] } : where
}

interface LatestCandidate {
  event: ScanEvent
  timestamp: number
}

function toCandidate(
  row: Record<string, any>,
  destination: ScanEvent['destination'],
  requestCode: unknown,
): LatestCandidate {
  const createdAt = new Date(row.createdAt)
  return {
    event: {
      destination,
      partNumber: row.partNumber,
      requestCode: String(requestCode),
      source: 'snapshot',
      at: createdAt.toISOString(),
    },
    timestamp: createdAt.getTime(),
  }
}

export async function getScanPendingCounts(
  client: ScanPendingClient = prisma,
  scope: ScanQueueScope = null,
): Promise<ScanPendingCounts> {
  const [assy, subAssy, part, supplier] = await Promise.all([
    client.queueItem.count({
      where: scoped(
        {
          type: 'Assy',
          status: { in: ['waiting', 'running'] },
          printStatus: { not: 'printed' },
        },
        scope,
      ),
    }),
    client.queueItem.count({
      where: scoped(
        {
          type: 'Sub_Assy',
          status: { in: ['waiting', 'running'] },
          printStatus: { not: 'printed' },
          kanban: { not: { startsWith: 'AUTO-' } },
        },
        scope,
      ),
    }),
    client.queueItem.count({
      where: scoped(
        {
          type: { in: ['Press_Part', 'Child_Part', 'Bolt', 'Nut'] },
          status: { in: ['waiting', 'running'] },
          printStatus: { not: 'printed' },
        },
        scope,
      ),
    }),
    client.materialRequest.count({
      where: scope
        ? denied
        : { kind: 'receiving', destination: 'Supplier', status: 'waiting' },
    }),
  ])
  return { assy, subAssy, part, supplier }
}

export async function getLatestScanEvent(
  client: ScanPendingClient = prisma,
  scope: ScanQueueScope = null,
): Promise<ScanEvent | null> {
  const [production, material, queue] = await Promise.all([
    client.productionRequest.findMany({
      ...(scope ? { where: scope } : {}),
      select: { code: true, partNumber: true, type: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: latestLimit,
    }),
    client.materialRequest.findMany({
      where: scope ? denied : undefined,
      select: { code: true, partNumber: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: latestLimit,
    }),
    client.queueItem.findMany({
      where: scoped(
        {
          OR: [
            { type: 'Sub_Assy', kanban: { not: { startsWith: 'AUTO-' } } },
            { type: 'Assy', kanbanId: { not: null } },
            { type: { in: ['Press_Part', 'Child_Part', 'Bolt', 'Nut'] }, kanbanId: { not: null } },
          ],
        },
        scope,
      ),
      select: { kanban: true, partNumber: true, type: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: latestLimit,
    }),
  ])

  function destinationFromType(type: string): ScanEvent['destination'] {
    if (type === 'Assy') return 'assy'
    if (type === 'Sub_Assy') return 'sub-assy'
    return 'part'
  }

  const candidates: LatestCandidate[] = [
    ...production.map((row) =>
      toCandidate(row, destinationFromType(row.type), row.code),
    ),
    ...material.map((row) => toCandidate(row, 'supplier', row.code)),
    ...queue.map((row) => toCandidate(row, destinationFromType(row.type), row.kanban)),
  ]

  let latest: LatestCandidate | null = null
  for (const candidate of candidates) {
    if (!latest || candidate.timestamp > latest.timestamp) {
      latest = candidate
    }
  }
  return latest?.event ?? null
}

export async function getScanSnapshot(
  client: ScanPendingClient = prisma,
  scope: ScanQueueScope = null,
): Promise<ScanSnapshot> {
  const [pending, latest] = await Promise.all([
    getScanPendingCounts(client, scope),
    getLatestScanEvent(client, scope),
  ])
  return { pending, latest }
}
