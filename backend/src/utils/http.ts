import type { NextFunction, Request, Response } from 'express';
import { DomainError } from './errors.ts';

/** An error with an HTTP status, thrown by controllers and turned into JSON by `errorHandler`. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

/** Read a single string query parameter. */
export function queryString(req: Request, name: string): string | undefined {
  const v = req.query[name];
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || v.trim() === '') throw new HttpError(400, `"${name}" must be a single non-empty value`);
  return v.trim();
}

/** Read a positive integer query parameter, with a default and an upper bound. */
export function queryInt(req: Request, name: string, fallback: number, max: number): number {
  const raw = queryString(req, name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0 || n > max) throw new HttpError(400, `"${name}" must be an integer from 1 to ${max}`);
  return n;
}

/** Read a query parameter that must be one of a fixed set of values. */
export function queryEnum<T extends string>(req: Request, name: string, allowed: readonly T[], fallback: T): T {
  const raw = queryString(req, name);
  if (raw === undefined) return fallback;
  if (!allowed.includes(raw as T)) throw new HttpError(400, `"${name}" must be one of: ${allowed.join(', ')}`);
  return raw as T;
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({ error: `No route for ${req.method} ${req.path}` });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof DomainError) {
    const status = { invalid: 400, 'not-found': 404, conflict: 409 }[err.kind];
    res.status(status).json({ error: err.message });
    return;
  }
  // Malformed JSON body (from express.json()).
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Request body is not valid JSON' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
}
