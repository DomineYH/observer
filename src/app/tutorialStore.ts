// 튜토리얼 저장소·진입·초기화 (#226, #235): pure localStorage helpers for `observer.tutorial`,
// URL helpers (`?tutorial=1`), and in-page restart state construction (no module-level mutable state).
import type { Input, SimInit, TerrainData } from '@sim';
import type { TutorialSetup } from '@content/tutorial';
import type { TutorialEntryState } from '@ui/TutorialEntry';
import { newGame, type Game } from './game';
import { timescaleOf } from './loop';
import { createTutorialProgress, type TutorialProgress } from './tutorial';

export const TUTORIAL_STORAGE_KEY = 'observer.tutorial';
const CALLSIGN_STORAGE_KEY = 'observer.callsign';
const RUNS_STORAGE_KEY = 'observer.runs';

export interface TutorialRecord {
  version: 1;
  completedAt?: number;
  dismissed?: boolean;
}

export type { TutorialEntryState };
export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function parseRecord(raw: string): TutorialRecord | null {
  const parsed: unknown = JSON.parse(raw);
  if (!isObject(parsed) || parsed.version !== 1) return null;
  const { completedAt, dismissed } = parsed;
  if (completedAt !== undefined && (typeof completedAt !== 'number' || !Number.isFinite(completedAt) || completedAt < 0)) return null;
  if (dismissed !== undefined && typeof dismissed !== 'boolean') return null;
  const record: TutorialRecord = { version: 1 };
  if (completedAt !== undefined) record.completedAt = completedAt;
  if (dismissed !== undefined) record.dismissed = dismissed;
  return record;
}

export function readTutorialRecord(storage: KeyValueStorage | null | undefined): TutorialRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(TUTORIAL_STORAGE_KEY);
    return raw === null ? null : parseRecord(raw);
  } catch {
    return null;
  }
}

export function writeTutorialRecord(storage: KeyValueStorage | null | undefined, record: TutorialRecord): boolean {
  if (!storage) return false;
  try {
    storage.setItem(TUTORIAL_STORAGE_KEY, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function markTutorialCompleted(storage: KeyValueStorage | null | undefined, nowMs = Date.now()): TutorialRecord {
  const prev = readTutorialRecord(storage);
  const next: TutorialRecord = prev?.dismissed ? { version: 1, dismissed: true, completedAt: nowMs } : { version: 1, completedAt: nowMs };
  writeTutorialRecord(storage, next);
  return next;
}

export function markTutorialDismissed(storage: KeyValueStorage | null | undefined): TutorialRecord {
  const prev = readTutorialRecord(storage);
  const next: TutorialRecord = prev?.completedAt !== undefined ? { version: 1, completedAt: prev.completedAt, dismissed: true } : { version: 1, dismissed: true };
  writeTutorialRecord(storage, next);
  return next;
}

function hasPriorPlayerTrace(storage: KeyValueStorage | null | undefined): boolean {
  if (!storage) return false;
  try {
    const rawCallsign = storage.getItem(CALLSIGN_STORAGE_KEY);
    if (rawCallsign !== null) {
      const parsed: unknown = JSON.parse(rawCallsign);
      if (typeof parsed === 'string' && parsed.trim().length > 0) return true;
    }
  } catch {
    // Blocked or corrupt callsign storage falls through cleanly.
  }
  try {
    const rawRuns = storage.getItem(RUNS_STORAGE_KEY);
    if (rawRuns !== null) {
      const parsed: unknown = JSON.parse(rawRuns);
      if (Array.isArray(parsed) && parsed.length > 0) return true;
    }
  } catch {
    // Blocked or corrupt runs storage falls through cleanly.
  }
  return false;
}

export function tutorialEntryState(storage: KeyValueStorage | null | undefined): TutorialEntryState {
  const record = readTutorialRecord(storage);
  if (record?.completedAt !== undefined) return 'completed';
  if (record?.dismissed) return 'dismissed';
  return hasPriorPlayerTrace(storage) ? 'dismissed' : 'first-visit';
}

export const isTutorialSearch = (search: string): boolean => new URLSearchParams(search).get('tutorial') === '1';

/** Produces `?tutorial=1` while preserving a valid `?timescale=` query parameter for E2E. */
export function tutorialStartHref(search: string): string {
  const ts = timescaleOf(search, true);
  return ts === 1 ? '?tutorial=1' : `?tutorial=1&timescale=${ts}`;
}

export function tutorialGameInit(setup: TutorialSetup, terrain: TerrainData): SimInit {
  return {
    seed: setup.seed,
    seedKind: 'practice',
    scenario: setup.placement.scenario,
    guns: setup.guns,
    weather: setup.weather,
    mode: 'training',
    terrain,
  };
}

export const shouldLiftTutorialAutoPause = (autoPaused: boolean, input: Pick<Input, 'a'>): boolean =>
  autoPaused && (input.a === 'eom' || input.a === 'repeat' || input.a === 'corr');

export interface TutorialResetState {
  game: Game;
  games: number;
  result: null;
  pace: { speed: TutorialSetup['initialSpeed']; paused: false };
  autoPaused: false;
  log: readonly [];
  started: false;
  pin: null;
  transfer: null;
  held: null;
  lastHit: undefined;
  tab: 'input';
  progress: TutorialProgress;
}

/** In-page `다시 하기` state: keeps the loaded terrain and resets game, pace, log, screen state, and script progress. */
export function createTutorialResetState(setup: TutorialSetup, terrain: TerrainData, prevGames: number): TutorialResetState {
  return {
    game: newGame(tutorialGameInit(setup, terrain)),
    games: prevGames + 1,
    result: null,
    pace: { speed: setup.initialSpeed, paused: false },
    autoPaused: false,
    log: [],
    started: false,
    pin: null,
    transfer: null,
    held: null,
    lastHit: undefined,
    tab: 'input',
    progress: createTutorialProgress(),
  };
}
