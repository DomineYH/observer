import { describe, expect, test } from 'vitest';
import type { NewRun } from './runStore';
import { MAX_BODY, submitRun, type SubmitDeps } from './submitRun';
import { memoryStore, type MemoryStore } from '../../tests/server/memoryStore';
import { CALLSIGN, TOKEN, USER, requestOf, submissionOfGolden, terrainOf } from '../../tests/server/runs';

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
