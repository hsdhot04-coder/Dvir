import pino from 'pino';
import { env } from '../config/env.js';

/**
 * Structured logger. Credentials and tokens are redacted so they can never
 * reach log storage.
 */
export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.body.password',
      'req.body.currentPassword',
      'req.body.newPassword',
      'req.body.refreshToken',
      'password',
      'passwordHash',
      'token',
    ],
    censor: '[redacted]',
  },
});
