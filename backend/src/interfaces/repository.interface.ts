import type { PaperTrade, Side } from '@oi-tracker/shared';
import type { SessionIndexEntry } from './evaluation.interface.ts';
import type { Snapshot, SnapshotSummary } from './snapshot.interface.ts';

/** Spot (and optionally one option's premium) at one snapshot time. */
export interface PricePoint {
  time: string;
  spot: number;
  premium: number | null;
}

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
  /** The first snapshot at or after `sinceIso` in which any option has a price (so not a pre-open one), with quotes. */
  firstTradedSince(symbol: string, expiry: string, sinceIso: string): Promise<Snapshot | null>;
  /** Full snapshots (with quotes) with fromIso <= NSE time < toIso, oldest first. */
  between(symbol: string, expiry: string, fromIso: string, toIso: string): Promise<Snapshot[]>;
  /** Snapshot summaries (no quotes) with fromIso <= NSE time < toIso, oldest first. */
  listBetween(symbol: string, expiry: string, fromIso: string, toIso: string): Promise<SnapshotSummary[]>;
  /**
   * Spot, plus the premium of one option leg if given, for fromIso < NSE time <= toIso, oldest first.
   * Lighter than `between` (no full quote lists); used to work out paper-trade outcomes.
   */
  pricePath(
    symbol: string,
    expiry: string,
    fromIso: string,
    toIso: string,
    option?: { side: Side; strike: number } | null,
  ): Promise<PricePoint[]>;
  /** Expiries that have data for a symbol, most recent data first. */
  expiries(symbol: string): Promise<string[]>;
  /** Every (IST trading day, expiry) with data and its snapshot count, oldest day first. */
  sessionIndex(symbol: string): Promise<SessionIndexEntry[]>;
  /** Total number of stored snapshots. */
  count(): Promise<number>;
}

/** A trade before it is stored: no id, still open. */
export type NewPaperTrade = Omit<PaperTrade, 'id' | 'status' | 'exitTime' | 'exitSpot' | 'exitPremium' | 'mfe' | 'mae' | 'points'>;

/** The outcome fields, written as a trade progresses and when it closes. */
export type TradeOutcome = Pick<PaperTrade, 'status' | 'exitTime' | 'exitSpot' | 'exitPremium' | 'mfe' | 'mae'>;

/** Storage for paper trades. */
export interface JournalRepository {
  create(trade: NewPaperTrade): Promise<number>;
  get(id: number): Promise<PaperTrade | null>;
  /** Trades logged with fromIso <= created_at < toIso (all trades when omitted), newest first. */
  list(fromIso?: string, toIso?: string): Promise<PaperTrade[]>;
  updateOutcome(id: number, outcome: TradeOutcome): Promise<void>;
  /** Returns false if there was no such trade. */
  delete(id: number): Promise<boolean>;
}
