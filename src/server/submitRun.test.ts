import { describe, expect, test } from 'vitest';
import { SIM_VERSION, type ReplayData } from '@sim';
import type { SubmitReply, Submission, UnverifiedWhy } from '@adapters/index';
import type { NewRun } from './runStore';
import { MAX_BODY, submitRun, type SubmitDeps } from './submitRun';
import { memoryStore, type MemoryStore } from '../../tests/server/memoryStore';
import { goldenFiles } from '../../tests/golden/golden';
import { CALLSIGN, TOKEN, USER, finished, requestOf, submissionOfGolden, terrainOf } from '../../tests/server/runs';

// 2026-11-11 12:00 KST: golden 4's daily date.
const T = Date.UTC(2026, 10, 11, 3, 0);
const fresh = (): MemoryStore => memoryStore({ [TOKEN]: USER, 'token-no-callsign': 'user-new' }, { [USER]: CALLSIGN });
const depsOf = (store: MemoryStore | null, now = () => T): SubmitDeps => ({ store, now, terrainOf });

async function send(request: Request, store: MemoryStore | null = fresh(), now?: () => number) {
  const { response, log } = await submitRun(request, depsOf(store, now));
  return { status: response.status, response, log, rows: store?.rows ?? [] };
}

/** A row of this user's, received `ageMs` before T. */
const pastRun = (ageMs: number): NewRun => ({ ...({} as NewRun), userId: USER, createdAt: new Date(T - ageMs).toISOString() });
const withRuns = (...agesMs: number[]): MemoryStore => {
  const store = fresh();
  store.rows.push(...agesMs.map(pastRun));
  return store;
};

const GOLDEN = '0-empty.json';
const body = () => submissionOfGolden(GOLDEN);
/** A JSON object the format check refuses: it gets past rows 1–5 and stops at row 6. */
const NOT_A_RUN = { note: 'not a submission' };

describe('submitRun: refused before anything is stored', () => {
  test('405: only POST', async () => {
    const r = await send(requestOf(null, { method: 'GET' }));
    expect([r.status, r.log.why, r.rows.length]).toEqual([405, 'method', 0]);
  });

  test('503: no store (server variables missing)', async () => {
    const r = await send(requestOf(body()), null);
    expect([r.status, r.log.why]).toEqual([503, 'env']);
  });

  test('401: no bearer token, or one that names no user', async () => {
    for (const request of [requestOf(body(), { token: null }), requestOf(body(), { token: 'forged' })]) {
      const r = await send(request);
      expect([r.status, r.log.why, r.rows.length]).toEqual([401, 'token', 0]);
    }
    const basic = new Request('https://observer.test/api/submit-run', { method: 'POST', headers: { authorization: `Basic ${TOKEN}` }, body: '{}' });
    expect((await send(basic)).status).toBe(401);
  });

  test('403: a user without a callsign', async () => {
    const r = await send(requestOf(body(), { token: 'token-no-callsign' }));
    expect([r.status, r.log.why, r.log.user, r.rows.length]).toEqual([403, 'profile', 'user-new', 0]);
  });

  test('413: a body of exactly 2 MiB is read, one byte more is not', async () => {
    expect(MAX_BODY).toBe(2 * 1024 * 1024);
    const json = JSON.stringify(NOT_A_RUN);
    const padded = (bytes: number) => json.slice(0, -1) + ' '.repeat(bytes - json.length) + '}';
    const atLimit = await send(requestOf(padded(MAX_BODY)));
    expect([atLimit.status, atLimit.log.why]).toEqual([400, 'format']);
    const over = await send(requestOf(padded(MAX_BODY + 1)));
    expect([over.status, over.log.why, over.rows.length]).toEqual([413, 'size', 0]);
    // Bytes, not characters: 한 is three bytes.
    const wide = await send(requestOf(`{"x":"${'한'.repeat(MAX_BODY / 3)}"}`));
    expect(wide.status).toBe(413);
  });

  test('400: a body that is not a JSON object', async () => {
    for (const text of ['not json', '[]', 'null', '"run"', '{"x":']) {
      const r = await send(requestOf(text));
      expect([r.status, r.log.why, r.rows.length], text).toEqual([400, 'json', 0]);
    }
  });

  test('429: the fourth run within 60 s; the third still goes through', async () => {
    const third = await send(requestOf(NOT_A_RUN), withRuns(0, 30_000));
    expect(third.log.why).toBe('format');
    const fourth = await send(requestOf(body()), withRuns(0, 30_000, 59_999));
    expect([fourth.status, fourth.log.why, fourth.rows.length]).toEqual([429, 'rate', 3]);
  });

  test('429: a run exactly 60 000 ms old still counts, one 60 001 ms old does not', async () => {
    expect((await send(requestOf(NOT_A_RUN), withRuns(0, 0, 60_000))).status).toBe(429);
    expect((await send(requestOf(NOT_A_RUN), withRuns(0, 0, 60_001))).log.why).toBe('format');
  });

  test('400 format: 재생 자료, 판 기록 and 임무 요약 must be of their shape', async () => {
    const good = body();
    const record = good.record as unknown as Record<string, unknown>;
    const cases: [string, unknown][] = [
      ['no replay', { ...good, replay: undefined }],
      ['replay fails validateReplay', { ...good, replay: { ...good.replay, stepMs: 40 } }],
      ['replay without inputs', { ...good, replay: { ...good.replay, inputs: undefined } }],
      ['record missing a key', { ...good, record: { ...record, score: undefined } }],
      ['record with a 24th key', { ...good, record: { ...record, bonus: 1 } }],
      ['record number not an integer', { ...good, record: { ...record, score: 1.5 } }],
      ['record number above int32', { ...good, record: { ...record, score: 2 ** 31 } }],
      ['record number below int32', { ...good, record: { ...record, score: -(2 ** 31) - 1 } }],
      ['roundsPerUnit below 0', { ...good, record: { ...record, roundsPerUnit: -0.1 } }],
      ['roundsPerUnit above int32', { ...good, record: { ...record, roundsPerUnit: 2 ** 31 } }],
      ['record enum', { ...good, record: { ...record, mode: 'easy' } }],
      ['missions not an array', { ...good, missions: {} }],
      ['a mission of another shape', { ...good, missions: [{ rounds: 1 }] }],
    ];
    for (const [name, submission] of cases) {
      const r = await send(requestOf(submission));
      expect([r.status, r.log.why, r.rows.length], name).toEqual([400, 'format', 0]);
    }
  });
});

const at = (ms: number) => () => ms;

/** Sends `s` with a fresh store; the kept row and the reply body. */
async function keep(s: Submission | object, now: () => number = at(T), terrain: SubmitDeps['terrainOf'] = terrainOf) {
  const store = fresh();
  const { response, log } = await submitRun(requestOf(s), { store, now, terrainOf: terrain });
  expect(response.status).toBe(200);
  expect(store.rows).toHaveLength(1);
  return { row: store.rows[0]!, reply: (await response.json()) as SubmitReply, log };
}
const whyOf = async (s: Submission | object, terrain?: SubmitDeps['terrainOf']) => (await keep(s, at(T), terrain)).row.unverifiedWhy;

describe('submitRun: kept with its 일일 판정 and 재생 검증', () => {
  test('the ten goldens as they are: the three ended games are verified, the seven stopped at 임무끝 are replay', async () => {
    const expected: Record<string, UnverifiedWhy | null> = {
      '0-empty.json': 'replay',
      '1-grid-eom.json': 'replay',
      '2-polar-move.json': 'replay',
      '3-time-limit.json': null,
      '4-desktop-play.json': null,
      '5-real-laser-move.json': 'replay',
      '6-real-play.json': null,
      '7-apc-grid-eom.json': 'replay',
      '8-combat.json': 'replay',
      'guns-k9.json': 'replay',
    };
    expect(goldenFiles()).toEqual(Object.keys(expected));
    for (const file of goldenFiles()) {
      const { row } = await keep(submissionOfGolden(file));
      expect([row.verified, row.unverifiedWhy], file).toEqual([expected[file] === null, expected[file]]);
    }
  }, 60_000);

  test('golden 4 on its day: verified, the day\'s game, ranked; the reply is the kept row without the inputs', async () => {
    const s = submissionOfGolden('4-desktop-play.json');
    const { row, reply } = await keep(s, at(T));
    const { inputs, ...header } = s.replay;
    expect(inputs.length).toBeGreaterThan(0);
    expect(reply).toEqual({
      callsign: CALLSIGN,
      record: s.record,
      missions: [],
      replay: header,
      createdAt: '2026-11-11T03:00:00.000Z',
      ranked: true,
      dailyOk: true,
      unverifiedWhy: null,
    });
    // The submission is kept untouched.
    expect(row).toEqual({ userId: USER, createdAt: '2026-11-11T03:00:00.000Z', record: s.record, missions: [], replay: s.replay, verified: true, dailyOk: true, unverifiedWhy: null });
  });

  test('the 일일 판정 and 재생 검증 are kept apart', async () => {
    // Verified on another day: kept, not the day's, not ranked.
    const late = await keep(submissionOfGolden('4-desktop-play.json'), at(T + 2 * 86400e3));
    expect([late.row.verified, late.row.dailyOk, late.reply.ranked]).toEqual([true, false, false]);
    // The day's game that did not end: the day's, not verified, not ranked.
    const s = submissionOfGolden('4-desktop-play.json');
    const stopped = await keep({ ...s, replay: { ...s.replay, totalTicks: 47_999, inputs: s.replay.inputs.filter((i) => i.t < 47_999) } });
    expect([stopped.row.dailyOk, stopped.row.unverifiedWhy, stopped.reply.ranked]).toEqual([true, 'replay', false]);
  });

  test('createdAt is the instant received, not after the replay', async () => {
    let t = T;
    const clock = () => (t += 10_000) - 10_000; // every read is 10 s later
    const { row, reply, log } = await keep(submissionOfGolden('3-time-limit.json'), clock);
    expect([row.createdAt, reply.createdAt]).toEqual(['2026-11-11T03:00:00.000Z', '2026-11-11T03:00:00.000Z']);
    expect(log.ms).toBeGreaterThan(0);
  });

  test('played on to the end: 실전, 연습 and 훈련 runs are verified too', async () => {
    const runs: [string, Partial<ReplayData>, string][] = [
      ['8-combat.json', {}, 'combat'],
      ['guns-k9.json', {}, 'practice'],
      ['0-empty.json', { mode: 'training' }, 'training'],
    ];
    for (const [file, header, kind] of runs) {
      const s = await finished(file, header);
      const { row, log } = await keep(s);
      expect([row.verified, log.kind], file).toEqual([true, kind]);
    }
  }, 60_000);

  test('version: another simVersion either way, an unknown scenario, 실전 자료 판 or land', async () => {
    const s = submissionOfGolden('3-time-limit.json');
    const h = s.replay;
    for (const simVersion of [SIM_VERSION - 1, SIM_VERSION + 1]) expect(await whyOf({ ...s, replay: { ...h, simVersion } }), `simVersion ${simVersion}`).toBe('version');
    expect(await whyOf({ ...s, replay: { ...h, scenario: { ...h.scenario, version: h.scenario.version + 1 } } })).toBe('version');
    expect(await whyOf({ ...s, replay: { ...h, scenario: { id: 'tutorial-mock', version: 1 } } })).toBe('version');
    const combat = submissionOfGolden('8-combat.json');
    expect(await whyOf({ ...combat, replay: { ...combat.replay, combatDataVersion: 99 } })).toBe('version');
    // The land: none on this server, or another 판 than the header's.
    expect(await whyOf(s, async () => null)).toBe('version');
    const real = submissionOfGolden('6-real-play.json');
    expect(await whyOf({ ...real, replay: { ...real.replay, terrain: { id: 'mungyeong', version: real.replay.terrain!.version + 1 } } })).toBe('version');
  }, 30_000);

  test('replay: a gun out of range, totalTicks over the time limit (the limit itself is played)', async () => {
    const s = submissionOfGolden('3-time-limit.json');
    expect(s.replay.totalTicks).toBe(48_000); // 40 min at 20 ticks a second: golden 3 is verified at the limit
    expect(await whyOf({ ...s, replay: { ...s.replay, totalTicks: 48_001 } })).toBe('replay');
    expect(await whyOf({ ...s, replay: { ...s.replay, guns: { id: 'kh178', version: 1 } } })).toBe('replay');
  }, 30_000);

  test('replay: an input removed, an input the game ignores, totalTicks shortened', async () => {
    const s = submissionOfGolden('4-desktop-play.json');
    const inputs = s.replay.inputs;
    expect(inputs[1]!.a).toBe('start');
    expect(await whyOf({ ...s, replay: { ...s.replay, inputs: inputs.filter((_, i) => i !== 1) } })).toBe('replay');
    const again = { ...inputs[1]!, t: inputs[2]!.t };
    expect(await whyOf({ ...s, replay: { ...s.replay, inputs: [...inputs.slice(0, 3), again, ...inputs.slice(3)] } })).toBe('replay');
    expect(await whyOf({ ...s, replay: { ...s.replay, totalTicks: 40_000, inputs: inputs.filter((i) => i.t < 40_000) } })).toBe('replay');
  }, 30_000);

  test('mismatch: any of the 23 fields differs from the replay', async () => {
    const s = submissionOfGolden('6-real-play.json');
    expect(s.record.roundsPerUnit).toBe(18.3); // one decimal is not a format error (OQ-2)
    expect(await whyOf({ ...s, record: { ...s.record, score: s.record.score + 1 } })).toBe('mismatch');
    expect(await whyOf({ ...s, record: { ...s.record, roundsPerUnit: 18.4 } })).toBe('mismatch');
    expect(await whyOf({ ...s, record: { ...s.record, mode: 'combat' } })).toBe('mismatch');
  }, 30_000);

  test('format edges: int32 limits pass the format check and are compared', async () => {
    const s = submissionOfGolden('3-time-limit.json');
    for (const score of [2 ** 31 - 1, -(2 ** 31)]) expect(await whyOf({ ...s, record: { ...s.record, score } }), String(score)).toBe('mismatch');
    expect(await whyOf({ ...s, record: { ...s.record, roundsPerUnit: 2 ** 31 - 1 } })).toBe('mismatch');
  }, 30_000);
});
