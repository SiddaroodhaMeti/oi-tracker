import type { Snapshot, SnapshotSummary } from './snapshot.interface.ts';

/**
 * Storage for option-chain snapshots. Services and controllers depend on this
 * interface, not on MySQL, so the database can be swapped (or faked in tests).
 * Expiries use NSE's format ("08-Dec-2026") and times are ISO 8601 UTC.
 */
export interface SnapshotRepository {
  /** Save a snapshot. Returns its id, or null if this NSE data time was already stored. */
  save(snapshot: Snapshot): Promise<number | null>;
  /** The most recent `count` snapshots for a symbol/expiry, newest first, with quotes. */
  latest(symbol: string, expiry: string, count: number): Promise<Snapshot[]>;
  /** The first snapshot whose NSE time is at or after `sinceIso`, with quotes. */
  firstSince(symbol: string, expiry: string, sinceIso: string): Promise<Snapshot | null>;
  /** Full snapshots (with quotes) with fromIso <= NSE time < toIso, oldest first. */
  between(symbol: string, expiry: string, fromIso: string, toIso: string): Promise<Snapshot[]>;
  /** Snapshot summaries (no quotes) with fromIso <= NSE time < toIso, oldest first. */
  listBetween(symbol: string, expiry: string, fromIso: string, toIso: string): Promise<SnapshotSummary[]>;
  /** Expiries that have data for a symbol, most recent data first. */
  expiries(symbol: string): Promise<string[]>;
  /** Total number of stored snapshots. */
  count(): Promise<number>;
}
