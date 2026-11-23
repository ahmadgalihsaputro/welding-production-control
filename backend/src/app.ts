import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import rateLimit from 'express-rate-limit'
import authRoutes from './routes/auth.js'
import usersRoutes from './routes/users.js'
import settingsRoutes from './routes/settings.js'
import dashboardRoutes from './routes/dashboard.js'
import productionRoutes from './routes/production.js'
import materialRoutes from './routes/material.js'
import inventoryRoutes from './routes/inventory.js'
import scanRoutes from './routes/scan.js'
import masterRoutes from './routes/master.js'
import reportRoutes from './routes/report.js'
import { errorHandler, notFoundHandler } from './middleware/error.js'
import { env } from './config/env.js'
import { parseCorsOrigins, rateLimitConfig } from './lib/securityConfig.js'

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
app.use(express.json())

const limiterOptions = { ...rateLimitConfig(env.rateLimit), standardHeaders: true, legacyHeaders: false }
const authLimiter = rateLimit(limiterOptions)
const scanLimiter = rateLimit(limiterOptions)

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'wpc-backend' })
})

app.use('/api/auth', authLimiter, authRoutes)
app.use('/api/users', usersRoutes)
app.use('/api/settings', settingsRoutes)
app.use('/api/dashboard', dashboardRoutes)
app.use('/api/production', productionRoutes)
app.use('/api/material', materialRoutes)
app.use('/api/inventory', inventoryRoutes)
app.use('/api/scan', scanLimiter, scanRoutes)
app.use('/api/master', masterRoutes)
app.use('/api/report', reportRoutes)

app.use(notFoundHandler)
app.use(errorHandler)

export default app
