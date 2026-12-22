import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import authRoutes from './modules/auth/auth.js'
import usersRoutes from './modules/users/users.js'
import settingsRoutes from './modules/settings/settings.js'
import dashboardRoutes from './modules/dashboard/dashboard.js'
import productionRoutes from './modules/production/production.js'
import materialRoutes from './modules/material/material.js'
import inventoryRoutes from './modules/inventory/inventory.js'
import scanRoutes from './modules/scan/scan.js'
import masterRoutes from './modules/master/master.js'
import reportRoutes from './modules/report/report.js'
import printingRoutes from './modules/printing/printing.js'
import weeklyPlanRoutes from './modules/weekly-plan/weeklyPlanRoutes.js'
import { errorHandler, notFoundHandler } from './middleware/error.js'
import { env } from './config/env.js'
import { parseCorsOrigins } from './shared/securityConfig.js'

declare global {
  interface BigInt {
    toJSON(): string
  }
}

BigInt.prototype.toJSON = function toJSON(this: bigint) {
  return this.toString()
}

const app = express()

app.use(helmet())
app.use(cors({ origin: parseCorsOrigins(env.corsOrigin), credentials: true }))
app.use(morgan('dev'))
app.use(express.json({ limit: '2mb' }))

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'wpc-backend' })
})

app.use('/api/auth', authRoutes)
app.use('/api/users', usersRoutes)
app.use('/api/settings', settingsRoutes)
app.use('/api/dashboard', dashboardRoutes)
app.use('/api/production', productionRoutes)
app.use('/api/material', materialRoutes)
app.use('/api/inventory', inventoryRoutes)
app.use('/api/scan', scanRoutes)
app.use('/api/master', masterRoutes)
app.use('/api/report', reportRoutes)
app.use('/api/printing', printingRoutes)
app.use('/api/weekly-plan', weeklyPlanRoutes)

app.use(notFoundHandler)
app.use(errorHandler)

export default app
