import { validateUatDatabaseTarget } from './testDatabaseTarget.js'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

async function createUatAdmin() {
  const target = validateUatDatabaseTarget(process.env)
  process.env.DATABASE_URL = target.url

  const prisma = new PrismaClient()

  try {
    await prisma.$connect()

    const [identity] = await prisma.$queryRaw<Array<{
      database: string
      schema: string
      address: string
      port: number
    }>>`
      SELECT current_database() AS database,
             current_schema() AS schema,
             host(inet_server_addr()) AS address,
             inet_server_port() AS port
    `
    const verified = {
      database: identity.database,
      schema: identity.schema,
      address: identity.address?.replace(/\/(?:32|128)$/, '') ?? null,
      port: Number(identity.port),
    }
    console.error(`UAT_DATABASE_IDENTITY=${JSON.stringify(verified)}`)

    const isValid =
      verified.database === target.name &&
      verified.schema === target.schema &&
      (verified.address === '127.0.0.1' || verified.address === '::1' || verified.address === '::ffff:127.0.0.1') &&
      verified.port === target.port

    if (!isValid) {
      console.error('UAT_FAILURE=DATABASE_IDENTITY_MISMATCH')
      throw new Error('Identitas database tidak cocok; pembuatan akun dibatalkan.')
    }

    const existing = await prisma.user.findFirst({
      where: {
        OR: [{ username: 'admin' }, { employeeId: 'AD001' }],
      },
    })

    if (existing) {
      console.error('UAT_FAILURE=ACCOUNT_EXISTS')
      throw new Error(`Akun sudah ada: username=${existing.username}, employeeId=${existing.employeeId}. Tidak menimpa.`)
    }

    const password = process.env.UAT_ADMIN_PASSWORD
    if (!password) throw new Error('UAT_ADMIN_PASSWORD wajib diset sebelum menjalankan script.')

    const hashed = await bcrypt.hash(password, 10)

    const admin = await prisma.user.create({
      data: {
        employeeId: 'AD001',
        username: 'admin',
        name: 'UAT Administrator',
        email: 'uat.admin@wpc.local',
        role: 'admin',
        roleLabel: 'Administrator',
        area: 'IT — Manufacturing System',
        line: 'All lines',
        initials: 'UA',
        password: hashed,
        status: 'active',
      },
    })

    console.error(`UAT_ADMIN_CREATED: id=${admin.id}, employeeId=${admin.employeeId}, username=${admin.username}, role=${admin.role}, status=${admin.status}`)
  } finally {
    await prisma.$disconnect()
  }
}

createUatAdmin().catch((error) => {
  console.error(error instanceof Error ? error.message : 'UAT admin creation failed.')
  process.exitCode = 1
})
