import { beforeAll, expect, test } from 'vitest';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { CALLSIGN_CASES } from '@adapters/callsignCases';
import { addPlayer, addUser, as, CRON_FILE, insertRun, migrationFiles, scratch, startDb } from './pg';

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

/** What the real 계정's claim does: the signed-in user puts their own callsign in. */
const claim = async (tx: Transaction, id: string, callsign: string) => {
  await as(tx, 'authenticated', id);
  await tx.query('insert into public.profiles (id, callsign) values ($1, $2)', [id, callsign]);
};

test.for(CALLSIGN_CASES)('호출부호 사례를 DB도 지킨다: $callsign → $fault', async ({ callsign, fault }) => {
  const kept = scratch(db, async (tx) => {
    const id = await addUser(tx);
    await claim(tx, id, callsign);
    return (await tx.query('select callsign from public.profiles where id = $1', [id])).rows;
  });
  if (fault === null) await expect(kept).resolves.toEqual([{ callsign }]);
  else await expect(kept).rejects.toMatchObject({ code: '23514', constraint: `profiles_callsign_${fault}` });
});

test('대소문자만 다른 호출부호는 이미 쓰는 이름이다', async () => {
  const taken = scratch(db, async (tx) => {
    const [kim, other] = [await addUser(tx), await addUser(tx)];
    await claim(tx, kim, 'Kim');
    await claim(tx, other, 'kIM');
  });
  await expect(taken).rejects.toMatchObject({ code: '23505' });
});

/** Two players with a run each, and a signed-in user with no callsign yet. */
async function world(tx: Transaction) {
  const a = await addPlayer(tx, '참새');
  const b = await addPlayer(tx, '까마귀');
  const none = await addUser(tx);
  return { a, b, none, runA: await insertRun(tx, a), runB: await insertRun(tx, b) };
}
const DENIED = { code: '42501' };
const count = async (tx: Transaction, sql: string, params: unknown[] = []) => (await tx.query(sql, params)).affectedRows;

test('profiles: 누구나 읽고, 본인 행만 넣고 고친다', async () => {
  await scratch(db, async (tx) => {
    const { a, b } = await world(tx);
    const names = 'select callsign from public.profiles order by callsign';
    await as(tx, 'anon');
    expect((await tx.query(names)).rows).toEqual([{ callsign: '까마귀' }, { callsign: '참새' }]);
    await as(tx, 'authenticated', a);
    expect((await tx.query(names)).rows).toEqual([{ callsign: '까마귀' }, { callsign: '참새' }]);
    expect(await count(tx, `update public.profiles set callsign = '참새2' where id = $1`, [a])).toBe(1);
    expect(await count(tx, `update public.profiles set callsign = '까치' where id = $1`, [b])).toBe(0);
    expect((await tx.query(names)).rows).toEqual([{ callsign: '까마귀' }, { callsign: '참새2' }]);
  });
});

test('profiles: 남의 행 넣기, id 바꾸기, 익명 넣기, 지우기는 거부된다', async () => {
  const attempt = (fn: (tx: Transaction, w: Awaited<ReturnType<typeof world>>) => Promise<unknown>) =>
    scratch(db, async (tx) => fn(tx, await world(tx)));
  await expect(attempt(async (tx, { a, none }) => {
    await as(tx, 'authenticated', a);
    await tx.query(`insert into public.profiles (id, callsign) values ($1, '까치')`, [none]);
  })).rejects.toMatchObject(DENIED);
  await expect(attempt(async (tx, { a, none }) => {
    await as(tx, 'authenticated', a);
    await tx.query('update public.profiles set id = $1 where id = $2', [none, a]);
  })).rejects.toMatchObject(DENIED);
  await expect(attempt(async (tx, { none }) => {
    await as(tx, 'anon', none);
    await tx.query(`insert into public.profiles (id, callsign) values ($1, '까치')`, [none]);
  })).rejects.toMatchObject(DENIED);
  await expect(attempt(async (tx, { a }) => {
    await as(tx, 'authenticated', a);
    await tx.query('delete from public.profiles where id = $1', [a]);
  })).rejects.toMatchObject(DENIED);
});

test('runs: 본인 행만 읽는다', async () => {
  await scratch(db, async (tx) => {
    const { a, none, runA } = await world(tx);
    const ids = 'select id from public.runs';
    await as(tx, 'authenticated', a);
    expect((await tx.query(ids)).rows).toEqual([{ id: runA }]);
    await as(tx, 'authenticated', none);
    expect((await tx.query(ids)).rows).toEqual([]);
    await as(tx, 'anon');
    expect((await tx.query(ids)).rows).toEqual([]);
  });
});

test.for(['anon', 'authenticated'] as const)('runs: %s는 넣지도 고치지도 지우지도 못한다', async (role) => {
  const attempt = (sql: (w: Awaited<ReturnType<typeof world>>) => [string, unknown[]]) =>
    scratch(db, async (tx) => {
      const w = await world(tx);
      await as(tx, role, w.a);
      await tx.query(...sql(w));
    });
  await expect(attempt(({ a }) => [
    `insert into public.runs (user_id, record, missions, replay, verified, daily_ok) values ($1, '{}', '[]', '{}', true, true)`, [a],
  ])).rejects.toMatchObject(DENIED);
  await expect(attempt(({ runA }) => ['update public.runs set verified = true, unverified_why = null where id = $1', [runA]])).rejects.toMatchObject(DENIED);
  await expect(attempt(({ runA }) => ['delete from public.runs where id = $1', [runA]])).rejects.toMatchObject(DENIED);
});

test('runs: service_role(제출 함수)만 넣는다', async () => {
  await scratch(db, async (tx) => {
    const a = await addPlayer(tx, '참새');
    await as(tx, 'service_role');
    await insertRun(tx, a);
    expect((await tx.query('select user_id from public.runs')).rows).toEqual([{ user_id: a }]);
  });
});

test('브라우저 역할의 실제 권한: runs 쓰기·TRUNCATE, profiles 지우기·TRUNCATE가 없다', async () => {
  const { rows } = await db.query<{ role: string; tbl: string; priv: string; has: boolean }>(`
    select role, tbl, priv, has_table_privilege(role, tbl, priv) as has
    from unnest(array['anon', 'authenticated']) role,
         unnest(array['public.runs', 'public.profiles']) tbl,
         unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) priv`);
  const held = rows.filter((r) => r.has).map((r) => `${r.role} ${r.tbl} ${r.priv}`).sort();
  // RLS decides the rest of profiles: the insert and update of one's own row.
  expect(held).toEqual(['anon public.profiles INSERT', 'anon public.profiles UPDATE', 'authenticated public.profiles INSERT', 'authenticated public.profiles UPDATE']);
});
