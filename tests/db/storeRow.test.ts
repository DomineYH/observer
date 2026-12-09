// 표에 맞는 줄 (#257 §2.2, OQ-8): the row the memory RunStore receives is a row the real table takes, the way the
// function's supabase-js store writes it, and the table derives the same `ranked`.
import { beforeAll, expect, test, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import type { SubmitReply } from '@adapters/index';
import { submitRun } from '@server/submitRun';
import { readGolden } from '../golden/golden';
import { memoryStore } from '../server/memoryStore';
import { TOKEN, requestOf, submissionOfGolden, terrainOf } from '../server/runs';
import { addPlayer, as, scratch, startDb } from './pg';

// 2026-11-11 12:00 KST: golden 4's daily date.
const T = Date.UTC(2026, 10, 11, 3, 0);
const GOLDEN = '4-desktop-play.json';
const CALLSIGN = '매사냥';

let db: PGlite;
let rowOf: typeof import('../../server/submit-run').rowOf;
beforeAll(async () => {
  db = await startDb();
  // The glue reads the server variables when it loads: none here.
  vi.stubEnv('SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_SECRET_KEY', '');
  ({ rowOf } = await import('../../server/submit-run'));
  vi.unstubAllEnvs();
}, 60_000);

test('표에 맞는 줄: golden 4 as the memory store kept it goes into runs as service_role and onto its 일일 보드', async () => {
  const { record } = readGolden(GOLDEN);
  await scratch(db, async (tx) => {
    const userId = await addPlayer(tx, CALLSIGN);
    const store = memoryStore({ [TOKEN]: userId }, { [userId]: CALLSIGN });
    const { response } = await submitRun(requestOf(submissionOfGolden(GOLDEN)), { store, now: () => T, terrainOf });
    const reply = (await response.json()) as SubmitReply;
    expect(reply.ranked).toBe(true);

    // As PostgREST inserts a JSON object: each key into the column of its name.
    const row = rowOf(store.rows[0]!);
    const columns = Object.keys(row).join(', ');
    await as(tx, 'service_role');
    const { rows } = await tx.query<{ ranked: boolean }>(
      `insert into public.runs (${columns}) select ${columns} from jsonb_populate_record(null::public.runs, $1) returning ranked`,
      [JSON.stringify(row)],
    );
    expect(rows[0]!.ranked).toBe(reply.ranked);

    await as(tx, 'anon');
    const board = await tx.query('select callsign, score from public.board_rows($1, $2, $3, $4)', ['standard', 'base', 'total', 20261111]);
    expect(board.rows).toEqual([{ callsign: CALLSIGN, score: record.score }]);
  });
}, 60_000);
