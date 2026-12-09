// One in-memory PGlite with the bootstrap and every production migration applied in name order (#257).
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import type { GameRecord, ReplayData } from '@sim';
import { replayData } from '../acceptance/init';

const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url);
/** pg_cron is not in PGlite: this file only schedules, so it is the one not applied. */
export const CRON_FILE = '20261209000100_m6_cron.sql';

export const migrationFiles = () => readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();

export async function startDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(readFileSync(new URL('./bootstrap.sql', import.meta.url), 'utf8'));
  for (const file of migrationFiles()) {
    const sql = readFileSync(new URL(file, MIGRATIONS), 'utf8');
    if (file !== CRON_FILE) await db.exec(sql);
    else if (/create\s+(or\s+replace\s+)?(table|policy|function)/i.test(sql)) throw new Error(`${file} is skipped here: schema belongs elsewhere`);
  }
  return db;
}

/** Runs `fn` in a transaction that is always rolled back. */
export const scratch = <T>(db: PGlite, fn: (tx: Transaction) => Promise<T>): Promise<T> =>
  db.transaction(async (tx) => {
    const value = await fn(tx);
    await tx.rollback();
    return value;
  });

export type Role = 'anon' | 'authenticated' | 'service_role';
/** From here to the end of the transaction, statements run as `role`, signed in as `userId` (auth.uid()). */
export async function as(tx: Transaction, role: Role, userId: string | null = null): Promise<void> {
  await tx.exec(`set local role ${role}`);
  await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? '']);
}

/** A new auth user, made as the database owner. `age` is a Postgres interval before now(). */
export async function addUser(tx: Transaction, { anonymous = true, age = '0 s' } = {}): Promise<string> {
  const id = randomUUID();
  await tx.query(`insert into auth.users (id, is_anonymous, created_at) values ($1, $2, now() - $3::interval)`, [id, anonymous, age]);
  return id;
}

/** A user with a callsign, made as the database owner. */
export async function addPlayer(tx: Transaction, callsign: string): Promise<string> {
  const id = await addUser(tx);
  await tx.query('insert into public.profiles (id, callsign) values ($1, $2)', [id, callsign]);
  return id;
}

export const RECORD: GameRecord = {
  ticks: 30000, seed: 20261106, seedKind: 'daily', cleared: true, clearTick: 20000, roundsTotal: 30, missions: 3,
  adjustRounds: 4, firstErrorAvg: 20, directionErrorAvg: 5, reportAccuracyPct: 90, roundsPerUnit: 7.5, neutralized: 4,
  combatUnits: 4, earlyDefeats: 1, friendlyHits: 0, friendlyLosses: 0, dangerCloseMissed: 0, observerLost: false,
  postMoves: 0, compromised: false, score: 2000, mode: 'standard',
};

/** A whole 재생 자료 (with 입력 기록) for a run of this mode on this scenario. */
export function replayOf(mode: GameRecord['mode'], scenario: string): ReplayData {
  const replay = { ...replayData([{ t: 0, a: 'start', v: [320, 320] }]), mode, scenario: { id: scenario, version: 1 } };
  return mode === 'combat' ? { ...replay, combatDataVersion: 1 } : replay;
}

export interface NewRow {
  record?: Partial<GameRecord>;
  replay?: ReplayData;
  verified?: boolean;
  dailyOk?: boolean;
  unverifiedWhy?: string | null;
  createdAt?: string;
}
/** Inserts a run as the statement's current role; the defaults are a verified daily 표준 run on `base`. */
export async function insertRun(tx: Transaction, userId: string, row: NewRow = {}) {
  const record = { ...RECORD, ...row.record };
  const verified = row.verified ?? true;
  const { rows } = await tx.query<{ id: number }>(
    `insert into public.runs (user_id, record, missions, replay, verified, daily_ok, unverified_why, created_at)
     values ($1, $2, '[]', $3, $4, $5, $6, coalesce($7::timestamptz, now())) returning id`,
    [
      userId,
      JSON.stringify(record),
      JSON.stringify(row.replay ?? replayOf(record.mode, 'base')),
      verified,
      row.dailyOk ?? record.seedKind === 'daily',
      row.unverifiedWhy === undefined ? (verified ? null : 'replay') : row.unverifiedWhy,
      row.createdAt ?? null,
    ],
  );
  return rows[0]!.id;
}
