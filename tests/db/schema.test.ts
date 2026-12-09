import { randomUUID } from 'node:crypto';
import { beforeAll, expect, test } from 'vitest';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { CALLSIGN_CASES } from '@adapters/callsignCases';
import { as, CRON_FILE, migrationFiles, scratch, startDb } from './pg';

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

/** A new anonymous auth user, made as the database owner. */
const user = async (tx: Transaction) => {
  const id = randomUUID();
  await tx.query('insert into auth.users (id) values ($1)', [id]);
  return id;
};
/** What the real 계정's claim does: the signed-in user puts their own callsign in. */
const claim = async (tx: Transaction, id: string, callsign: string) => {
  await as(tx, 'authenticated', id);
  await tx.query('insert into public.profiles (id, callsign) values ($1, $2)', [id, callsign]);
};

test.for(CALLSIGN_CASES)('호출부호 사례를 DB도 지킨다: $callsign → $fault', async ({ callsign, fault }) => {
  const kept = scratch(db, async (tx) => {
    const id = await user(tx);
    await claim(tx, id, callsign);
    return (await tx.query('select callsign from public.profiles where id = $1', [id])).rows;
  });
  if (fault === null) await expect(kept).resolves.toEqual([{ callsign }]);
  else await expect(kept).rejects.toMatchObject({ code: '23514', constraint: `profiles_callsign_${fault}` });
});

test('대소문자만 다른 호출부호는 이미 쓰는 이름이다', async () => {
  const taken = scratch(db, async (tx) => {
    const [kim, other] = [await user(tx), await user(tx)];
    await claim(tx, kim, 'Kim');
    await claim(tx, other, 'kIM');
  });
  await expect(taken).rejects.toMatchObject({ code: '23505' });
});
