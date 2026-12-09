// What the submit function keeps and reads: `runs` and `profiles` behind one seam (memory in tests, Supabase in M6-5).
import type { GameRecord, ReplayData } from '@sim';
import type { MissionSummary, UnverifiedWhy } from '@adapters/index';

/** A run as the submit function writes it: the submission untouched and the verdict decided once. */
export interface NewRun {
  userId: string;
  /** ISO time of the instant the request was received. */
  createdAt: string;
  record: GameRecord;
  missions: MissionSummary[];
  replay: ReplayData;
  verified: boolean;
  dailyOk: boolean;
  unverifiedWhy: UnverifiedWhy | null;
}

export interface RunStore {
  /** The user a token belongs to; null when it is not valid. */
  userOf(token: string): Promise<string | null>;
  /** The user's callsign; null when the user has none. */
  callsignOf(userId: string): Promise<string | null>;
  /** The user's runs created at or after `sinceMs`. */
  recentCount(userId: string, sinceMs: number): Promise<number>;
  /** `ranked`: the value the table derives from the row. */
  insert(run: NewRun): Promise<{ ranked: boolean }>;
}

/** 기록 종류, in the glossary's order. */
export type RunKind = 'training' | 'practice' | 'standard' | 'combat';

/** The one log line of a request: these six keys and nothing else (no token, callsign or input). */
export interface SubmitLog {
  status: number;
  why: string | null;
  ms: number;
  ticks: number | null;
  kind: RunKind | null;
  user: string | null;
}
