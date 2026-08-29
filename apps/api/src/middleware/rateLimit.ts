import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

const disabled = env.NODE_ENV === 'test';

const handler = (_req: unknown, res: any) =>
  res.status(429).json({
    success: false,
    error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again.' },
  });

/** Broad protection against automated abuse of the API surface. */
export const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: disabled ? 1_000_000 : 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
});

/** Much tighter budget for credential endpoints. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: disabled ? 1_000_000 : 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
});

/** Write endpoints that create records get a middle tier. */
export const writeLimiter = rateLimit({
  windowMs: 60_000,
  limit: disabled ? 1_000_000 : 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
});
