import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodSchema } from 'zod';
import { Errors } from '../lib/errors.js';

type Source = 'body' | 'query' | 'params';

/**
 * Validates and replaces the request payload with the parsed result, so
 * handlers only ever see data that matched the schema.
 */
export function validate(schema: ZodSchema, source: Source = 'body') {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse(req[source]);
      if (source === 'body') req.body = parsed;
      else Object.defineProperty(req, source, { value: parsed, writable: true });
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        next(
          Errors.validation(
            err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
          ),
        );
        return;
      }
      next(err);
    }
  };
}
