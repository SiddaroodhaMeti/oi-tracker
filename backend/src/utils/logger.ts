import { formatIstTime } from './time.ts';

/** Console logger with an IST time prefix and an optional scope, e.g. [09:18:15] nse: ... */
export function createLogger(scope?: string) {
  const prefix = scope ? `${scope}: ` : '';
  return (msg: string) => console.log(`[${formatIstTime(new Date())}] ${prefix}${msg}`);
}

export const log = createLogger();
