import rateLimit from 'express-rate-limit'
import { env } from '../config/env.js'
import { loginRateLimitKey, printRateLimitKey, rateLimitConfig } from '../lib/securityConfig.js'

const options = {
  ...rateLimitConfig(env.rateLimit),
  standardHeaders: true,
  legacyHeaders: false,
}

// Key login attempts by IP only. Client-supplied identifiers rotate and
// would otherwise create a fresh bucket for every brute-force guess.
export const loginLimiter = rateLimit({
  ...options,
  message: { message: 'Terlalu banyak percobaan login. Tunggu beberapa menit sebelum mencoba lagi.' },
  keyGenerator: loginRateLimitKey,
})

export const printLimiter = rateLimit({
  ...options,
  windowMs: 60_000,
  max: 10,
  message: { message: 'Terlalu banyak percetakan. Tunggu sebentar sebelum mencoba lagi.' },
  keyGenerator: printRateLimitKey,
})

export const scanLimiter = rateLimit({
  ...options,
  message: { message: 'Terlalu banyak scan. Tunggu sebentar sebelum mencoba lagi.' },
  keyGenerator: (req) => `${req.ip}:${req.headers.authorization ?? ''}`,
})
