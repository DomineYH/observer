import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { validateReplay, type GameRecord } from '@sim';
import { ARCHIVE_CASES } from '../archiveCases';
import type { StoredRun, Submission } from '../index';
import { replayData } from '../../../tests/acceptance/init';
import { memoryRemote } from '../../../tests/acceptance/memoryRemote';
import { memoryStorage } from '../../../tests/acceptance/storage';
import { browserRuns } from '../mock/records';
import { supabaseArchive } from './records';

const isReplay = (x: unknown) => validateReplay(x).ok;
const LOCAL = 'observer.runs.local';
const RECORD: GameRecord = {
  ticks: 30000, seed: 20261106, seedKind: 'daily', cleared: true, clearTick: 20000, roundsTotal: 30, missions: 3,
  adjustRounds: 4, firstErrorAvg: 20, directionErrorAvg: 5, reportAccuracyPct: 100, roundsPerUnit: 7.5, neutralized: 4,
  combatUnits: 4, earlyDefeats: 1, friendlyHits: 0, friendlyLosses: 0, dangerCloseMissed: 0, observerLost: false,
  postMoves: 0, compromised: false, score: 2000, mode: 'standard',
};
const run = (score = 2000, callsign = '참새12'): Submission => ({
  callsign,
  record: { ...RECORD, score },
  missions: [],
  replay: replayData([{ t: 0, a: 'start', v: [320, 320] }]),
});
const header = () => {
  const replay: Partial<Submission['replay']> = { ...run().replay };
  delete replay.inputs;
  return replay;
};
/** A row as the server sends it back. */
const reply = (over: Record<string, unknown> = {}) => ({
  callsign: '참새12', record: RECORD, missions: [], replay: header(), createdAt: '2026-12-09T01:00:00.000+00:00',
  ranked: true, dailyOk: true, unverifiedWhy: null, ...over,
});
const BOARD_ROW = {
  callsign: '참매1', createdAt: '2026-12-09T01:00:00+00:00',
  record: { score: 900, cleared: true, clearTick: 20000, roundsTotal: 30, firstErrorAvg: 20, reportAccuracyPct: null, missions: 3 },
};

function setup(storage: Pick<Storage, 'getItem' | 'setItem'> = memoryStorage()) {
  const fake = memoryRemote();
  return { fake, storage, archive: supabaseArchive(fake.remote, fake.post, browserRuns(storage, LOCAL, isReplay), isReplay) };
}
/** Signed in, with a callsign. */
function named(storage?: Pick<Storage, 'getItem' | 'setItem'>) {
  const s = setup(storage);
  s.fake.session = 'user-1';
  s.fake.profiles.set('user-1', '참새12');
  return s;
}
const kept = (storage: Pick<Storage, 'getItem'>) => JSON.parse(storage.getItem(LOCAL) ?? '[]') as StoredRun[];
const scoresOf = (runs: StoredRun[]) => runs.map((r) => [r.record.score, r.sent]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-09T03:00:00.000Z'));
});
afterEach(() => void vi.useRealTimers());

test('실제 보관소: 보낸 판은 서버의 행에 sent yes', async () => {
  const { fake, storage, archive } = named();
  const r = await archive.submit(run());
  expect(r).toEqual({ ...reply({ createdAt: '2026-12-09T03:00:00.000Z' }), sent: 'yes' });
  expect(fake.calls).toEqual(['post']);
  expect(kept(storage)).toEqual([]);
});

test('실제 보관소: 세션이 없거나 호출부호가 없으면 보내지 않고 이 브라우저에 sent no', async () => {
  const none = setup();
  const r = await none.archive.submit(run());
  expect(r).toMatchObject({ callsign: '참새12', record: { score: 2000 }, replay: header(), sent: 'no', unverifiedWhy: null });
  expect('inputs' in r.replay).toBe(false);
  expect(none.fake.calls).toEqual([]);
  expect(scoresOf(kept(none.storage))).toEqual([[2000, 'no']]);
  // Signed in, but the claim never went through: the run carries the placeholder, which is no one's callsign.
  const unnamed = setup();
  unnamed.fake.session = 'user-1';
  expect((await unnamed.archive.submit(run(2000, '갈매기'))).sent).toBe('no');
  expect(unnamed.fake.calls).toEqual([]);
  expect(unnamed.storage.getItem('observer.runs')).toBeNull();
});

test('실제 보관소: 보내기가 실패하면 이 브라우저에 sent failed', async () => {
  const bad = [
    reply({ callsign: '관측' }), reply({ callsign: '<b>x</b>' }), reply({ record: { ...RECORD, score: '2000' } }),
    reply({ missions: [{}] }), reply({ replay: { ...header(), seed: 'x' } }), reply({ createdAt: 'yesterday' }),
    reply({ ranked: 1 }), reply({ dailyOk: undefined }), reply({ unverifiedWhy: 'late' }), {}, null, [], 'ok',
  ];
  const answers: { status: number; body: unknown }[] = [
    ...[400, 401, 403, 413, 429, 500, 503].map((status) => ({ status, body: reply() })),
    ...bad.map((body) => ({ status: 200, body })),
  ];
  for (const answer of [...answers, 'offline' as const]) {
    const { fake, storage, archive } = named();
    if (answer === 'offline') fake.failing.add('post');
    else fake.answer = answer;
    const r = await archive.submit(run());
    expect(r, JSON.stringify(answer)).toMatchObject({ callsign: '참새12', record: { score: 2000 }, replay: header(), sent: 'failed' });
    expect(scoresOf(kept(storage)), JSON.stringify(answer)).toEqual([[2000, 'failed']]);
  }
});

test('실제 보관소: 토큰을 얻지 못하면 호출부호가 있는 판은 sent failed (다시 보낼 수 있다)', async () => {
  const { fake, storage, archive } = named();
  fake.failing.add('token');
  expect((await archive.submit(run())).sent).toBe('failed');
  expect(fake.calls).toEqual([]);
  expect(scoresOf(kept(storage))).toEqual([[2000, 'failed']]);
});

test('실제 보관소: 제출은 토큰 얻기를 포함해 30초까지 기다린다', async () => {
  for (const [tokenMs, postMs, sent] of [
    [0, 29_999, 'yes'],
    [0, 30_000, 'failed'],
    [10_000, 19_999, 'yes'],
    [10_000, 20_000, 'failed'],
    [30_000, 0, 'failed'],
  ] as const) {
    const { fake, archive } = named();
    fake.delayMs.token = tokenMs;
    fake.delayMs.post = postMs;
    const r = archive.submit(run());
    await vi.advanceTimersByTimeAsync(30_000);
    expect((await r).sent, `${tokenMs} + ${postMs}`).toBe(sent);
  }
});

test('실제 보관소: 다시 보내기가 성공하면 그 판의 로컬 행만 지운다', async () => {
  const { fake, storage, archive } = named();
  const at = (t: string) => vi.setSystemTime(new Date(t));
  fake.session = null;
  await archive.submit(run(1000)); // not sent: never resent, so it stays
  fake.session = 'user-1';
  fake.failing.add('post');
  at('2026-12-09T03:01:00.000Z');
  await archive.submit(run(1000));
  at('2026-12-09T03:02:00.000Z');
  await archive.submit(run(1500));
  at('2026-12-09T03:03:00.000Z');
  const resent = run(1000); // another game with the same record as the 03:01 one
  await archive.submit(resent);
  fake.failing.clear();
  at('2026-12-09T03:04:00.000Z');
  expect((await archive.submit(resent)).sent).toBe('yes');
  // The resent game's row is gone; the other game with its record, the other run and the unsent one stay.
  expect(kept(storage).map((r) => [r.record.score, r.sent, r.createdAt.slice(11, 16)])).toEqual([
    [1000, 'no', '03:00'],
    [1000, 'failed', '03:01'],
    [1500, 'failed', '03:02'],
  ]);
});

test('실제 보관소: 유일한 못 보낸 판을 다시 보내면 이 브라우저의 행이 비워진다', async () => {
  const { fake, storage, archive } = named();
  const s = run();
  fake.failing.add('post');
  await archive.submit(s);
  expect(scoresOf(kept(storage))).toEqual([[2000, 'failed']]);
  fake.failing.clear();
  expect((await archive.submit(s)).sent).toBe('yes');
  expect(kept(storage)).toEqual([]);
});

test('실제 보관소: 한 판을 몇 번 다시 보내도 이 브라우저의 행은 하나, 성공하면 남지 않는다', async () => {
  const { fake, storage, archive } = named();
  const other = run(1500);
  fake.failing.add('post');
  await archive.submit(other);
  const s = run(1000);
  for (const t of ['03:01', '03:02', '03:03']) {
    vi.setSystemTime(new Date(`2026-12-09T${t}:00.000Z`));
    expect((await archive.submit(s)).sent, t).toBe('failed');
  }
  expect(kept(storage).map((r) => [r.record.score, r.sent, r.createdAt.slice(11, 16)])).toEqual([
    [1500, 'failed', '03:00'],
    [1000, 'failed', '03:01'],
  ]);
  fake.failing.clear();
  expect((await archive.submit(s)).sent).toBe('yes');
  expect(scoresOf(kept(storage))).toEqual([[1500, 'failed']]);
});

test('실제 보관소: 저장소를 함께 쓰는 두 탭의 같은 꼴·같은 시각 판도 다시 보내기가 서로의 행을 건드리지 않는다', async () => {
  const storage = memoryStorage();
  const a = named(storage);
  const b = named(storage);
  a.fake.failing.add('post');
  b.fake.failing.add('post');
  await a.archive.submit(run(2000, '참새12'));
  const s = run(2000, '참새13');
  await b.archive.submit(s);
  await b.archive.submit(s);
  expect(kept(storage).map((r) => [r.callsign, r.sent])).toEqual([['참새12', 'failed'], ['참새13', 'failed']]);
  b.fake.failing.clear();
  expect((await b.archive.submit(s)).sent).toBe('yes');
  expect(kept(storage).map((r) => [r.callsign, r.sent])).toEqual([['참새12', 'failed']]);
  expect((await a.archive.mine()).filter((r) => 'id' in r)).toEqual([]); // the row id stays this browser's
});

test('실제 보관소: 행 번호가 없는 예전 행은 읽히고, 다시 보내기가 지우지 않는다', async () => {
  const storage = memoryStorage();
  const legacy: StoredRun = {
    callsign: '참새12', record: RECORD, missions: [], replay: header() as StoredRun['replay'], createdAt: '2026-12-09T03:00:00.000Z',
    ranked: false, dailyOk: false, unverifiedWhy: null, sent: 'failed',
  };
  storage.setItem(LOCAL, JSON.stringify([legacy]));
  const { fake, archive } = named(storage);
  const s = run();
  fake.failing.add('post');
  await archive.submit(s);
  fake.failing.clear();
  expect((await archive.submit(s)).sent).toBe('yes');
  expect(kept(storage).map(({ callsign, createdAt, sent }) => ({ callsign, createdAt, sent }))).toEqual([
    { callsign: '참새12', createdAt: legacy.createdAt, sent: 'failed' },
  ]);
  fake.runs = [];
  expect(await archive.mine()).toEqual([legacy]);
});

test('실제 보관소: 서버가 받은 판은 이 브라우저의 행을 지우지 못해도 sent yes', async () => {
  const storage = memoryStorage();
  let readOnly = false;
  const { fake, archive } = named({
    getItem: storage.getItem,
    setItem(k, v) {
      if (readOnly) throw new DOMException('read-only', 'SecurityError');
      storage.setItem(k, v);
    },
  });
  const s = run();
  fake.failing.add('post');
  expect((await archive.submit(s)).sent).toBe('failed');
  readOnly = true;
  fake.failing.clear();
  expect((await archive.submit(s)).sent).toBe('yes');
});

test('실제 보관소: 저장도 못 하면 던진다', async () => {
  const full = { getItem: () => null, setItem: () => { throw new DOMException('quota', 'QuotaExceededError'); } };
  await expect(setup(full).archive.submit(run())).rejects.toThrow();
  // A run the server kept needs no room here.
  expect((await named(full).archive.submit(run())).sent).toBe('yes');
});

test('실제 보관소: 내 기록은 서버의 행과 이 브라우저의 행을 합쳐 최신 20개', async () => {
  const { fake, archive } = named();
  fake.failing.add('post');
  vi.setSystemTime(new Date('2026-12-09T02:30:00.000Z'));
  await archive.submit(run(1));
  vi.setSystemTime(new Date('2026-12-09T04:00:00.000Z'));
  await archive.submit(run(2));
  fake.runs = Array.from({ length: 25 }, (_, i) => reply({ record: { ...RECORD, score: 100 + i }, createdAt: `2026-12-09T03:${String(59 - i).padStart(2, '0')}:00.000000+00:00` }));
  const mine = await archive.mine();
  expect(mine).toHaveLength(20);
  expect(scoresOf(mine.slice(0, 3))).toEqual([[2, 'failed'], [100, 'yes'], [101, 'yes']]);
  expect(mine.at(-1)!.record.score).toBe(118);
  expect(mine.every((r) => !('inputs' in r.replay))).toBe(true);
  // The server read fails or is late: this browser's rows still read.
  fake.failing.add('runs');
  expect(scoresOf(await archive.mine())).toEqual([[2, 'failed'], [1, 'failed']]);
});

test('실제 보관소: 서버 읽기가 실패하고 이 브라우저에 남은 판도 없으면 내 기록은 거절한다', async () => {
  const { fake, archive } = named();
  expect(await archive.mine()).toEqual([]); // a read that worked and found nothing
  fake.failing.add('runs');
  await expect(archive.mine()).rejects.toThrow();
});

test('실제 보관소: 내 기록 읽기는 8초까지', async () => {
  for (const [ms, n] of [
    [7999, 1],
    [8000, 'rejected'],
  ] as const) {
    const { fake, archive } = named();
    fake.runs = [reply()];
    fake.delayMs.runs = ms;
    const mine = archive.mine().then((r) => r.length, () => 'rejected');
    await vi.advanceTimersByTimeAsync(8000);
    expect(await mine, String(ms)).toBe(n);
  }
});

test('실제 보관소: 내 기록의 틀린 행은 그것만 버리고, 모르는 식별자는 그대로 둔다', async () => {
  const { fake, archive } = named();
  const unknown = { ...header(), scenario: { id: 'nowhere', version: 9 }, guns: { id: 'nogun', version: 3 } };
  fake.runs = [
    reply({ callsign: '관측' }), reply({ record: { ...RECORD, mode: 'chess' } }), reply({ replay: { ...header(), stepMs: 'x' } }),
    reply({ createdAt: '' }), reply({ missions: null }), reply({ unverifiedWhy: 'replay', replay: unknown }), null, 7,
  ];
  const mine = await archive.mine();
  expect(mine).toEqual([{ ...reply({ unverifiedWhy: 'replay', replay: unknown }), sent: 'yes' }]);
});

test('실제 보관소: 보드는 서버의 행, 틀린 행은 그것만 버린다', async () => {
  const { fake, archive } = named();
  fake.boardRows = [
    BOARD_ROW,
    { ...BOARD_ROW, callsign: '<img src=x>' },
    { ...BOARD_ROW, callsign: '관측' },
    { ...BOARD_ROW, callsign: '두루미', record: { ...BOARD_ROW.record, score: null } },
    { ...BOARD_ROW, callsign: '백로', createdAt: 'x' },
    { ...BOARD_ROW, callsign: '제비', record: { ...BOARD_ROW.record, clearTick: null, cleared: false } },
    null,
  ];
  expect(await archive.board('combat', 'base-mungyeong', 'time', 20261209)).toEqual([
    { ...BOARD_ROW, fake: false },
    { ...BOARD_ROW, callsign: '제비', fake: false, record: { ...BOARD_ROW.record, clearTick: null, cleared: false } },
  ]);
  expect(fake.boardAsked).toEqual(['combat', 'base-mungyeong', 'time', 20261209]);
  // A failed read and an answer that is no list are not an empty board.
  fake.boardRows = {} as unknown[];
  await expect(archive.board('standard', 'base', 'total')).rejects.toThrow();
  fake.boardRows = [];
  expect(await archive.board('standard', 'base', 'total')).toEqual([]);
  fake.failing.add('board');
  await expect(archive.board('standard', 'base', 'total')).rejects.toThrow();
});

test('실제 보관소: 보드 읽기는 8초까지', async () => {
  for (const [ms, n] of [
    [7999, 1],
    [8000, 'rejected'],
  ] as const) {
    const { fake, archive } = named();
    fake.boardRows = [BOARD_ROW];
    fake.delayMs.board = ms;
    const board = archive.board('standard', 'base', 'total').then((r) => r.length, () => 'rejected');
    await vi.advanceTimersByTimeAsync(8000);
    expect(await board, String(ms)).toBe(n);
  }
});

test('기록 보관소 계약 사례: 메모리 Remote 위의 실제 보관소', async () => {
  for (const c of ARCHIVE_CASES) expect(await c.act(named().archive, run()), c.name).toEqual(c.want);
});
