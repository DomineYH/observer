import { beforeAll, expect, test } from 'vitest';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { CALLSIGN_CASES } from '@adapters/callsignCases';
import { addPlayer, addUser, as, CRON_FILE, insertRun, migrationFiles, RECORD, replayOf, scratch, startDb, type NewRow } from './pg';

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

test('생성 열은 record와 재생 자료 머리에서 나온다; header는 입력 기록만 뺀 재생 자료다', async () => {
  const replay = replayOf('combat', 'apc-mungyeong');
  const record = { ...RECORD, mode: 'combat' as const, seed: 20261201, score: 1234, clearTick: 17000, roundsTotal: 44, firstErrorAvg: 12, missions: 5 };
  const row = await scratch(db, async (tx) => {
    const a = await addPlayer(tx, '참새');
    await as(tx, 'service_role');
    const id = await insertRun(tx, a, { record, replay });
    return (await tx.query('select * from public.runs where id = $1', [id])).rows[0];
  });
  const header: Partial<typeof replay> = { ...replay };
  delete header.inputs;
  expect(row).toMatchObject({
    record, replay, header, mode: 'combat', scenario: 'apc-mungyeong', score: 1234, cleared: true, clear_tick: 17000,
    rounds_total: 44, first_error_avg: 12, missions_fired: 5, ranked: true,
  });
  expect(Number((row as { seed: unknown }).seed)).toBe(20261201);
  expect(Object.keys((row as { header: object }).header)).not.toContain('inputs');
});

test('비어 있을 수 있는 값은 null로 나온다', async () => {
  const row = await scratch(db, async (tx) => {
    const id = await insertRun(tx, await addPlayer(tx, '참새'), { record: { cleared: false, clearTick: null, firstErrorAvg: null, reportAccuracyPct: null } });
    return (await tx.query('select cleared, clear_tick, first_error_avg from public.runs where id = $1', [id])).rows[0];
  });
  expect(row).toEqual({ cleared: false, clear_tick: null, first_error_avg: null });
});

test.for([
  { name: '검증된 일일 표준', row: {}, ranked: true },
  { name: '검증된 일일 실전', row: { record: { mode: 'combat' } }, ranked: true },
  { name: '훈련', row: { record: { mode: 'training' } }, ranked: false },
  { name: '미검증', row: { verified: false }, ranked: false },
  { name: '일일 판정 불통과', row: { dailyOk: false }, ranked: false },
] as { name: string; row: NewRow; ranked: boolean }[])('랭킹 자격(ranked): $name → $ranked', async ({ row, ranked }) => {
  const got = await scratch(db, async (tx) => {
    const id = await insertRun(tx, await addPlayer(tx, '참새'), row);
    return (await tx.query('select ranked from public.runs where id = $1', [id])).rows[0];
  });
  expect(got).toEqual({ ranked });
});

test.for([
  { verified: true, why: null, ok: true },
  { verified: false, why: 'version', ok: true },
  { verified: false, why: 'replay', ok: true },
  { verified: false, why: 'mismatch', ok: true },
  { verified: true, why: 'replay', ok: false },
  { verified: false, why: null, ok: false },
  { verified: false, why: 'late', ok: false },
])('verified=$verified, unverified_why=$why → $ok', async ({ verified, why, ok }) => {
  const kept = scratch(db, async (tx) => {
    await insertRun(tx, await addPlayer(tx, '참새'), { verified, unverifiedWhy: why });
  });
  if (ok) await expect(kept).resolves.toBeUndefined();
  else await expect(kept).rejects.toMatchObject({ code: '23514' });
});

test('사용자를 지우면 프로필과 기록이 따라 지워지고, 호출부호가 풀리고, 보드에서 빠진다', async () => {
  await scratch(db, async (tx) => {
    const a = await addPlayer(tx, '참새');
    const b = await addPlayer(tx, '까마귀');
    await insertRun(tx, a, { record: { score: 3000 } });
    const runB = await insertRun(tx, b);
    await tx.query('delete from auth.users where id = $1', [a]);
    expect((await tx.query('select id from public.profiles')).rows).toEqual([{ id: b }]);
    expect((await tx.query('select id from public.runs')).rows).toEqual([{ id: runB }]);
    await claim(tx, await addUser(tx), '참새');
    await as(tx, 'anon');
    expect((await tx.query(`select callsign from public.board_rows('standard', 'base', 'total')`)).rows).toEqual([{ callsign: '까마귀' }]);
  });
});

test('정리 함수는 24시간 넘은, 호출부호 없는 익명 사용자만 지운다', async () => {
  await scratch(db, async (tx) => {
    const kept = {
      fresh: await addUser(tx, { age: '24 hours -1 second' }),
      edge: await addUser(tx, { age: '24 hours' }),
      named: await addPlayer(tx, '참새'),
      notAnonymous: await addUser(tx, { anonymous: false, age: '48 hours' }),
    };
    await tx.query(`update auth.users set created_at = now() - interval '48 hours' where id = $1`, [kept.named]);
    const run = await insertRun(tx, kept.named);
    const old = await addUser(tx, { age: '24 hours 1 second' });
    const users = async () => (await tx.query<{ id: string }>('select id from auth.users')).rows.map((r) => r.id).sort();
    expect(await users()).toContain(old);
    await tx.query('select public.purge_unnamed_users()');
    expect(await users()).toEqual(Object.values(kept).sort());
    expect((await tx.query('select id from public.runs')).rows).toEqual([{ id: run }]);
    await tx.query('select public.purge_unnamed_users()');
    expect(await users()).toEqual(Object.values(kept).sort());
  });
});

test('정리 함수는 definer 함수이고 브라우저 역할은 부르지 못한다', async () => {
  const { rows } = await db.query(`
    select p.prosecdef, p.proconfig,
           has_function_privilege('anon', p.oid, 'execute') as anon,
           has_function_privilege('authenticated', p.oid, 'execute') as authenticated
    from pg_proc p where p.oid = 'public.purge_unnamed_users'::regproc`);
  expect(rows).toEqual([{ prosecdef: true, proconfig: ['search_path=""'], anon: false, authenticated: false }]);
});
