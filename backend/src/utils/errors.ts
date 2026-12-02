/**
 * Errors raised by services for bad input or state. They carry no HTTP details;
 * the API's error handler maps them to status codes (invalid 400, not-found 404, conflict 409).
 */
export class DomainError extends Error {
  constructor(
    readonly kind: 'invalid' | 'not-found' | 'conflict',
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
