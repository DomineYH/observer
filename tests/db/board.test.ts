import { beforeAll, expect, test } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { validateReplay, type GameRecord } from '@sim';
import { mockArchive } from '@adapters/mock/records';
import { memoryStorage } from '../acceptance/storage';
import { BOARD_CASES, type BoardCase, type CaseRun } from './boardCases';
import { addPlayer, as, insertRun, RECORD, replayOf, scratch, startDb } from './pg';

let db: PGlite;
beforeAll(async () => {
  db = await startDb();
}, 60_000);

const recordOf = (run: CaseRun): GameRecord => ({ ...RECORD, ...run.record });
const replayFor = (run: CaseRun) => replayOf(recordOf(run).mode, run.scenario ?? 'apc-mungyeong');

/** The mock archive over storage seeded with the case's runs, `who` as the callsign, in the order given. */
async function mockBoard(c: BoardCase) {
  const storage = memoryStorage();
  const runs = c.runs.map((run) => {
    const replay: Partial<ReturnType<typeof replayFor>> = replayFor(run);
    delete replay.inputs;
    const record = recordOf(run);
    return { callsign: run.who, record, missions: [], replay, createdAt: run.at, ranked: true, dailyOk: record.seedKind === 'daily', unverifiedWhy: null, sent: 'yes' };
  });
  storage.setItem('observer.runs', JSON.stringify(runs));
  const { mode, scenario, board, day } = c.ask;
  return (await mockArchive(storage, (x) => validateReplay(x).ok).board(mode, scenario, board, day)).map((r) => r.callsign);
}

const NINE = ['callsign', 'created_at', 'score', 'cleared', 'clear_tick', 'rounds_total', 'first_error_avg', 'report_accuracy_pct', 'missions'];

/** `board_rows` over the case's runs, as anon and as a signed-in player. */
async function sqlBoards(c: BoardCase) {
  return scratch(db, async (tx) => {
    const players = new Map<string, string>();
    for (const run of c.runs) {
      if (!players.has(run.who)) players.set(run.who, await addPlayer(tx, run.who));
      await insertRun(tx, players.get(run.who)!, { record: recordOf(run), replay: replayFor(run), verified: run.verified, dailyOk: run.dailyOk, createdAt: run.at });
    }
    if (c.rename) await tx.query('update public.profiles set callsign = $1 where callsign = $2', [c.rename.to, c.rename.from]);
    const { mode, scenario, board, day } = c.ask;
    const read = async () => {
      const { rows, fields } = await tx.query<{ callsign: string }>('select * from public.board_rows($1, $2, $3, $4)', [mode, scenario, board, day ?? null]);
      expect(fields.map((f) => f.name)).toEqual(NINE);
      return rows.map((r) => r.callsign);
    };
    await as(tx, 'anon');
    const anon = await read();
    await as(tx, 'authenticated', players.values().next().value!);
    return { anon, authenticated: await read() };
  });
}

test.for(BOARD_CASES.filter((c) => !c.serverOnly))('보드 사례(mock): $name', async (c) => {
  expect(await mockBoard(c)).toEqual(c.want);
});

test.for(BOARD_CASES)('보드 사례(SQL): $name', async (c) => {
  expect(await sqlBoards(c)).toEqual({ anon: c.want, authenticated: c.want });
});

test('board_rows는 보드의 아홉 열만 낸다', async () => {
  const rows = await scratch(db, async (tx) => {
    await insertRun(tx, await addPlayer(tx, '참새'), {
      record: { score: 1234, clearTick: 17000, roundsTotal: 44, firstErrorAvg: 12, reportAccuracyPct: 75, missions: 5 },
      replay: replayOf('standard', 'apc-mungyeong'),
      createdAt: '2026-12-01T00:00:00.000Z',
    });
    await as(tx, 'anon');
    return (await tx.query(`select * from public.board_rows('standard', 'apc-mungyeong', 'total')`)).rows;
  });
  expect(rows).toEqual([{
    callsign: '참새', created_at: new Date('2026-12-01T00:00:00.000Z'), score: 1234, cleared: true, clear_tick: 17000,
    rounds_total: 44, first_error_avg: 12, report_accuracy_pct: 75, missions: 5,
  }]);
});

test('board_rows는 definer 함수이고 검색 경로가 비어 있으며 anon·authenticated가 부른다', async () => {
  const { rows } = await db.query(`
    select p.prosecdef, p.proconfig,
           has_function_privilege('anon', p.oid, 'execute') as anon,
           has_function_privilege('authenticated', p.oid, 'execute') as authenticated
    from pg_proc p where p.oid = 'public.board_rows'::regproc`);
  expect(rows).toEqual([{ prosecdef: true, proconfig: ['search_path=""'], anon: true, authenticated: true }]);
});
