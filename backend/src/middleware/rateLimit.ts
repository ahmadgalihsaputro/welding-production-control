import rateLimit from 'express-rate-limit'
import { env } from '../config/env.js'
import { rateLimitConfig } from '../lib/securityConfig.js'

const options = {
  ...rateLimitConfig(env.rateLimit),
  standardHeaders: true,
  legacyHeaders: false,
}

// Backend binds 127.0.0.1, so every client shares one IP. Keys include the
// account or token to keep one busy client from locking out everyone else.
export const loginLimiter = rateLimit({
  ...options,
  message: { message: 'Terlalu banyak percobaan login. Tunggu beberapa menit sebelum mencoba lagi.' },
  keyGenerator: (req) => {
    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier : ''
    return `${req.ip}:${identifier}`
  },
})

export const scanLimiter = rateLimit({
  ...options,
  message: { message: 'Terlalu banyak scan. Tunggu sebentar sebelum mencoba lagi.' },
  keyGenerator: (req) => `${req.ip}:${req.headers.authorization ?? ''}`,
})
