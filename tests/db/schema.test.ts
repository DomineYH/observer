import { beforeAll, expect, test } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { CRON_FILE, migrationFiles, startDb } from './pg';

let db: PGlite;
beforeAll(async () => {
  db = await startDb();
}, 60_000);

test('마이그레이션이 그대로 적용된다', async () => {
  expect(migrationFiles()).toEqual(['20261209000000_m6_base.sql', CRON_FILE]);
  const tables = await db.query<{ t: string }>(
    `select table_name as t from information_schema.tables where table_schema = 'public' order by 1`,
  );
  expect(tables.rows.map((r) => r.t)).toEqual(['profiles', 'runs']);
});
