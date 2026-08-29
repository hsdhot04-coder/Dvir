/**
 * Application errors carry a stable machine-readable code that the API
 * returns to clients. Internal details never reach the response body.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const Errors = {
  unauthorized: (message = 'Authentication required.') =>
    new AppError(401, 'UNAUTHORIZED', message),
  invalidCredentials: () =>
    new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.'),
  accountLocked: (until: Date) =>
    new AppError(
      423,
      'ACCOUNT_LOCKED',
      `Too many failed sign-in attempts. Try again after ${until.toISOString()}.`,
    ),
  accountInactive: () =>
    new AppError(403, 'ACCOUNT_INACTIVE', 'This account is not active. Contact your manager.'),
  forbidden: (message = 'You do not have permission to perform this action.') =>
    new AppError(403, 'FORBIDDEN', message),
  notFound: (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} was not found.`),
  validation: (details: unknown) =>
    new AppError(422, 'VALIDATION_ERROR', 'The submitted data is invalid.', details),
  conflict: (code: string, message: string) => new AppError(409, code, message),
  dvirLocked: () =>
    new AppError(409, 'DVIR_LOCKED', 'This DVIR can no longer be edited.'),
  rateLimited: () =>
    new AppError(429, 'RATE_LIMITED', 'Too many requests. Please slow down and try again.'),
  internal: () =>
    new AppError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.'),
};
