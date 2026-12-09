// 판 기록 and 임무 요약 field checks, shared by every 기록 보관소 that reads runs it did not just make.
import type { Effect, GameRecord } from '@sim';
import type { MissionSummary, RankRow, UnverifiedWhy } from './index';

export const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const count = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
const countOrNull = (x: unknown) => x === null || count(x);
export const flag = (x: unknown) => typeof x === 'boolean';
// Stored values are checked as strings before any lookup: a key lookup would coerce, and `{ toString: null }` throws.
export const oneOf = (...xs: string[]) => (x: unknown) => typeof x === 'string' && xs.includes(x);
// Every field a stored 판 기록 must have, and its type; a missing key fails its check.
const RECORD: Record<keyof GameRecord, (x: unknown) => boolean> = {
  ticks: count, seed: count, seedKind: oneOf('daily', 'practice'), cleared: flag, clearTick: countOrNull,
  roundsTotal: count, missions: count, adjustRounds: count, firstErrorAvg: countOrNull, directionErrorAvg: countOrNull,
  reportAccuracyPct: countOrNull, roundsPerUnit: countOrNull, neutralized: count, combatUnits: count, earlyDefeats: count,
  friendlyHits: count, friendlyLosses: count, dangerCloseMissed: count, observerLost: flag, postMoves: count,
  compromised: flag, score: count, mode: oneOf('training', 'standard', 'combat'),
};
export const RECORD_KEYS = Object.keys(RECORD) as (keyof GameRecord)[];
const RANK_KEYS: readonly (keyof RankRow['record'])[] = ['score', 'cleared', 'clearTick', 'roundsTotal', 'firstErrorAvg', 'reportAccuracyPct', 'missions'];
const EFFECTS: Record<Effect, true> = { destroyed: true, neutralized: true, ineffective: true }; // the compiler keeps it whole
// 임무 요약, field by field as RECORD.
const MISSION: Record<keyof MissionSummary, (x: unknown) => boolean> = {
  targetNumber: countOrNull, corrections: count, rounds: count, firstError: countOrNull, directionError: countOrNull,
  rangeCorrections: (x) => Array.isArray(x) && x.every(count),
  report: (x) => x === null || (typeof x === 'string' && Object.hasOwn(EFFECTS, x)),
};
const MISSION_KEYS = Object.keys(MISSION) as (keyof MissionSummary)[];
const fits = <K extends string>(x: unknown, keys: readonly K[], check: Record<K, (v: unknown) => boolean>) =>
  isObject(x) && keys.every((k) => check[k](x[k]));
/** A 판 기록 of the stored shape: every field there and of its type. */
export const isRecord = (x: unknown): x is GameRecord => fits(x, RECORD_KEYS, RECORD);
/** A board row's 판 기록 fields, checked as a stored 판 기록's. */
export const isRankRecord = (x: unknown): x is RankRow['record'] => fits(x, RANK_KEYS, RECORD);
export const isMission = (x: unknown): x is MissionSummary => fits(x, MISSION_KEYS, MISSION);
export const isWhy = (x: unknown): x is UnverifiedWhy | null => x === null || oneOf('version', 'replay', 'mismatch')(x);
