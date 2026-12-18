import type { Prisma, PrismaClient } from '@prisma/client'

export function planningFixtures(prisma: PrismaClient) {
  const restore: Array<() => Promise<unknown>> = []
  const key = 'production-calendar'
  return {
    async calendar(value: Prisma.InputJsonObject) {
      const original = await prisma.appSetting.findUnique({ where: { key } })
      if (original) {
        const { Prisma: values } = await import('@prisma/client')
        await prisma.appSetting.update({ where: { key }, data: { value } })
        restore.push(() => prisma.appSetting.update({
          where: { key },
          data: { value: original.value ?? values.JsonNull, updatedAt: original.updatedAt },
        }))
      } else {
        const created = await prisma.appSetting.create({ data: { key, value } })
        restore.push(() => prisma.appSetting.deleteMany({ where: { key: created.key, updatedAt: created.updatedAt } }))
      }
    },
    async shifts() {
      const rows = await prisma.shiftConfig.findMany()
      const fixtureIds: string[] = []
      for (const [number, config] of [
        [1, { start: '07:30', end: '16:30', breakStart: '11:30', breakEnd: '12:30', workHours: 8, maxOvertimeMinutes: 200 }],
        [2, { start: '20:30', end: '04:30', breakStart: '00:30', breakEnd: '01:30', workHours: 7, maxOvertimeMinutes: 150 }],
      ] as const) {
        const name = `Shift ${number}`
        const data = { ...config, operatorCount: 1, active: true }
        const matches = rows.filter((row) => {
          const normalized = row.name.toLowerCase().replace(/\s/g, '')
          return normalized === `s${number}` || normalized === `shift${number}`
        })
        if (matches.length > 1) throw new Error(`Ambiguous fixture configuration for ${name}.`)
        const original = matches[0]
        if (original) {
          const { id, name: _name, createdAt: _createdAt, ...previous } = original
          await prisma.shiftConfig.update({ where: { id }, data })
          restore.push(() => prisma.shiftConfig.update({ where: { id }, data: previous }))
          fixtureIds.push(id)
        } else {
          const { id } = await prisma.shiftConfig.create({ data: { name, ...data } })
          restore.push(() => prisma.shiftConfig.deleteMany({ where: { id } }))
          fixtureIds.push(id)
        }
      }
      return fixtureIds
    },
    async restore() {
      const errors: unknown[] = []
      for (const undo of restore.splice(0).reverse()) {
        try { await undo() } catch (error) { errors.push(error) }
      }
      if (errors.length) throw new AggregateError(errors, 'Failed to restore test planning configuration.')
    },
  }
}
