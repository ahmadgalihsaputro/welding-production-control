import type { UatDatabaseTarget } from './testDatabaseTarget.js'

interface UatPrisma {
  $queryRaw<T>(query: TemplateStringsArray): Promise<T>
  $disconnect(): Promise<void>
}

interface UatDatabaseIdentity {
  database: string
  schema: string
  address: string | null
  port: number
}

export class UatStartupError extends Error {
  constructor(readonly failure: string) {
    super(`UAT_FAILURE=${failure}`)
    this.name = 'UatStartupError'
  }
}

function isUatLoopbackServerAddress(address: string | null): boolean {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

export async function startUatServer<T>(
  prisma: UatPrisma,
  listen: () => T,
  target: Pick<UatDatabaseTarget, 'name' | 'schema' | 'port'>,
  diagnostic: (line: string) => void = console.error,
): Promise<T> {
  diagnostic('UAT_STARTUP_STAGE=prisma_identity_check')
  let identity: UatDatabaseIdentity | undefined
  try {
    const [row] = await prisma.$queryRaw<UatDatabaseIdentity[]>`
      SELECT current_database() AS database,
             current_schema() AS schema,
             host(inet_server_addr()) AS address,
             inet_server_port() AS port
    `
    identity = row
  } catch {
    await prisma.$disconnect().catch(() => undefined)
    diagnostic('UAT_FAILURE=DATABASE_CONNECTION_FAILED')
    throw new UatStartupError('DATABASE_CONNECTION_FAILED')
  }

  const verifiedIdentity = identity && {
    ...identity,
    address: identity.address?.replace(/\/(?:32|128)$/, '') ?? null,
  }
  diagnostic(`UAT_DATABASE_IDENTITY=${JSON.stringify(verifiedIdentity ?? null)}`)
  const failure = !verifiedIdentity
    ? 'DATABASE_IDENTITY_EMPTY'
    : verifiedIdentity.database !== target.name
      ? 'DATABASE_NAME_MISMATCH'
      : verifiedIdentity.schema !== target.schema
        ? 'SCHEMA_MISMATCH'
        : !isUatLoopbackServerAddress(verifiedIdentity.address)
          ? 'SERVER_ADDRESS_NOT_LOOPBACK'
          : Number(verifiedIdentity.port) !== target.port
            ? 'SERVER_PORT_MISMATCH'
            : undefined

  if (failure) {
    await prisma.$disconnect().catch(() => undefined)
    diagnostic(`UAT_FAILURE=${failure}`)
    throw new UatStartupError(failure)
  }

  process.env.STAGE4_OPERATIONS_ENABLED = 'true'
  return listen()
}
