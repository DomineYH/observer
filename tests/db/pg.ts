// One in-memory PGlite with the bootstrap and every production migration applied in name order (#257).
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite, type Transaction } from '@electric-sql/pglite';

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
