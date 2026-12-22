import { createHash } from 'node:crypto'
import rateLimit from 'express-rate-limit'
import { env } from '../config/env.js'
import { splitScanCode } from '../shared/scan.js'
import { loginRateLimitKey, printRateLimitKey, rateLimitConfig } from '../shared/securityConfig.js'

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

// Hash scan credentials so raw pairing codes / auth headers never land in limiter keys or logs.
export function hashRateLimitCredential(value: string | undefined): string {
  return createHash('sha256').update(String(value ?? '')).digest('hex')
}

export const scanLimiter = rateLimit({
  ...options,
  message: { message: 'Terlalu banyak scan. Tunggu sebentar sebelum mencoba lagi.' },
  keyGenerator: (req) => {
    const authHeader = req.headers.authorization
    const prefixPairing = splitScanCode(req.body?.code).deviceCode
    const bodyPairing = req.body?.pairingCode
    return `${req.ip}:${hashRateLimitCredential(authHeader ?? prefixPairing ?? bodyPairing)}`
  },
})
