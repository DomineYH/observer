import { expect, test } from 'vitest';
import { createSim, validateReplay, type GameRecord, type ReplayData } from '@sim';
import { submissionOf } from '@app/records';
import type { Board, RankedMode, StoredRun, Submission } from '../index';
import { replayData } from '../../../tests/acceptance/init';
import { memoryStorage } from '../../../tests/acceptance/storage';
import { NO_ENEMY, oneMission } from '../../../tests/acceptance/session';
import { combatInit, init, START } from '../../../tests/acceptance/init';
import { ARCHIVE_CASES } from '../archiveCases';
import { RESERVED } from '../callsign';
import { browserRuns, mockArchive } from './records';

/** The sim's own format check, as the app passes it in. */
const isReplay = (x: unknown) => validateReplay(x).ok;
const BOARDS: Board[] = ['total', 'time', 'rounds', 'accuracy'];
const RECORD: GameRecord = {
  ticks: 30000, seed: 20261106, seedKind: 'daily', cleared: true, clearTick: 20000, roundsTotal: 30, missions: 3,
  adjustRounds: 4, firstErrorAvg: 20, directionErrorAvg: 5, reportAccuracyPct: 100, roundsPerUnit: 7.5, neutralized: 4,
  combatUnits: 4, earlyDefeats: 1, friendlyHits: 0, friendlyLosses: 0, dangerCloseMissed: 0, observerLost: false,
  postMoves: 0, compromised: false, score: 2000, mode: 'standard',
};
const run = (callsign: string, record: Partial<GameRecord> = {}): Submission => ({
  callsign,
  record: { ...RECORD, mode: 'standard', ...record },
  missions: [],
  replay: replayData([]),
});
/** A run as the archive kept it before M6 (six keys, the whole 재생 자료), with its own time. */
const stored = (callsign: string, record: Partial<GameRecord>, createdAt: string, ranked = true) => ({ ...run(callsign, record), createdAt, ranked });
/** How such a run reads now: the 재생 자료 header only, a daily run passing the 일일 판정, unverified by no one, not sent. */
const asKept = <R extends { replay: ReplayData }>(row: R, dailyOk: boolean) => {
  const replay: Partial<ReplayData> = { ...row.replay };
  delete replay.inputs;
  return { ...row, replay, dailyOk, unverifiedWhy: null, sent: 'no' };
};
const seeded = (runs: unknown[]) => {
  const storage = memoryStorage();
  storage.setItem('observer.runs', JSON.stringify(runs));
  return mockArchive(storage, isReplay);
};
const callsigns = async (archive: ReturnType<typeof mockArchive>, b: Board) => (await archive.board('standard', 'base', b)).map((r) => r.callsign);

test('B5: 송골매는 예약어 — mock 랭킹에 없다', async () => {
  const archive = mockArchive(memoryStorage(), isReplay);
  for (const b of BOARDS) {
    const names = await callsigns(archive, b);
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain('송골매');
    for (const n of names) expect(RESERVED.map((r) => r.toLowerCase())).not.toContain(n.toLowerCase());
  }
});

test('F-31: 제출한 기록이 랭킹에 보인다', async () => {
  const storage = memoryStorage();
  const archive = mockArchive(storage, isReplay);
  const before = new Date().toISOString();
  const stored = await archive.submit(run('참새12'));
  const after = new Date().toISOString();
  expect(stored.ranked).toBe(true);
  expect(stored.createdAt >= before && stored.createdAt <= after).toBe(true);
  const total = await archive.board('standard', 'base', 'total');
  expect(total[0]).toMatchObject({ callsign: '참새12', fake: false, createdAt: stored.createdAt, record: { score: 2000 } });
  expect(total.filter((r) => r.fake).length).toBe(total.length - 1);
  for (const b of BOARDS) expect(await callsigns(archive, b)).toContain('참새12');
  expect(await archive.mine()).toEqual([stored]);
  // Kept in this browser: a new archive over the same storage still has it.
  expect(await callsigns(mockArchive(storage, isReplay), 'total')).toContain('참새12');
});

test('F-31: 제출한 기록이 랭킹에 보인다 — 호출부호당 최고 기록 하나', async () => {
  const archive = mockArchive(memoryStorage(), isReplay);
  await archive.submit(run('참새12', { score: 1500, clearTick: 19000, roundsTotal: 40, firstErrorAvg: 30 }));
  await archive.submit(run('참새12', { score: 1900, clearTick: 25000, roundsTotal: 20, firstErrorAvg: 10 }));
  const mine = async (b: Board) => (await archive.board('standard', 'base', b)).filter((r) => r.callsign === '참새12').map((r) => r.record);
  expect(await mine('total')).toEqual([expect.objectContaining({ score: 1900 })]);
  expect(await mine('time')).toEqual([expect.objectContaining({ clearTick: 19000 })]);
  expect(await mine('rounds')).toEqual([expect.objectContaining({ roundsTotal: 20 })]);
  expect(await mine('accuracy')).toEqual([expect.objectContaining({ firstErrorAvg: 10 })]);
  // Sorted best first: score high to low, the others low to high.
  const keys = async (b: Board, k: (r: Awaited<ReturnType<typeof archive.board>>[number]['record']) => number | null) =>
    (await archive.board('standard', 'base', b)).map((r) => k(r.record));
  const sorted = (xs: (number | null)[], dir: number) => xs.every((x, i) => i === 0 || (x! - xs[i - 1]!) * dir >= 0);
  expect(sorted(await keys('total', (r) => r.score), -1)).toBe(true);
  expect(sorted(await keys('time', (r) => r.clearTick), 1)).toBe(true);
  expect(sorted(await keys('rounds', (r) => r.roundsTotal), 1)).toBe(true);
  expect(sorted(await keys('accuracy', (r) => r.firstErrorAvg), 1)).toBe(true);
  // A tie goes to the earlier record: 참매 (fake, 967 points, October) stays above a later 967.
  await archive.submit(run('참새34', { score: 967 }));
  const total = await callsigns(archive, 'total');
  expect(total.indexOf('참매')).toBe(total.indexOf('참새34') - 1);
  // The same callsign's tie shows its earlier record.
  const first = await archive.submit(run('참새56', { score: 1700 }));
  await new Promise((r) => setTimeout(r, 2));
  await archive.submit(run('참새56', { score: 1700 }));
  expect((await archive.board('standard', 'base', 'total')).find((r) => r.callsign === '참새56')!.createdAt).toBe(first.createdAt);
});

test('F-31: 제출한 기록이 랭킹에 보인다 — 보드별 자격', async () => {
  const archive = mockArchive(memoryStorage(), isReplay);
  await archive.submit(run('미섬멸', { cleared: false, clearTick: null, score: 5000 }));
  await archive.submit(run('무사격', { missions: 0, firstErrorAvg: null, score: 4000 }));
  expect((await callsigns(archive, 'total')).slice(0, 2)).toEqual(['미섬멸', '무사격']);
  expect(await callsigns(archive, 'time')).not.toContain('미섬멸');
  expect(await callsigns(archive, 'rounds')).not.toContain('미섬멸');
  expect(await callsigns(archive, 'accuracy')).toContain('미섬멸');
  expect(await callsigns(archive, 'accuracy')).not.toContain('무사격');
  expect(await callsigns(archive, 'time')).toContain('무사격');
  // At most 20 rows a board.
  for (let i = 0; i < 20; i++) await archive.submit(run(`대원${i}`));
  expect((await archive.board('standard', 'base', 'total')).length).toBe(20);
});

test('F-31: 제출한 기록이 랭킹에 보인다 — 저장 공간이 차면 오래된 기록부터 지운다', async () => {
  const one = JSON.stringify([{ ...run('참새00'), createdAt: new Date().toISOString(), ranked: true }]).length;
  const archive = mockArchive(memoryStorage(one * 3), isReplay);
  for (let i = 0; i < 5; i++) await archive.submit(run(`참새0${i}`));
  const kept = (await archive.mine()).map((r) => r.callsign);
  expect(kept[0]).toBe('참새04');
  expect(kept.length).toBeGreaterThan(1);
  expect(kept.length).toBeLessThan(5);
  expect(kept).toEqual([...kept].sort().reverse()); // the oldest went first
  // A run that does not fit even alone is refused, and nothing kept is lost.
  const tiny = mockArchive(memoryStorage(10), isReplay);
  await expect(tiny.submit(run('참새'))).rejects.toThrow();
  expect(await tiny.mine()).toEqual([]);
  // The newest 20 are kept.
  const many = mockArchive(memoryStorage(), isReplay);
  for (let i = 0; i < 22; i++) await many.submit(run(`대원${i}`));
  const mine = await many.mine();
  expect(mine.length).toBe(20);
  expect([mine[0]!.callsign, mine[19]!.callsign]).toEqual(['대원21', '대원2']);
});

test('F-30: 랭킹 자격', async () => {
  const archive = mockArchive(memoryStorage(), isReplay);
  const training = await archive.submit(run('훈련병', { mode: 'training', score: 9000 }));
  const practice = await archive.submit(run('연습생', { seedKind: 'practice', score: 9000 }));
  expect([training.ranked, practice.ranked]).toEqual([false, false]);
  expect((await archive.mine()).map((r) => r.callsign)).toEqual(['연습생', '훈련병']);
  for (const b of BOARDS) {
    expect(await callsigns(archive, b)).not.toContain('훈련병');
    expect(await callsigns(archive, b)).not.toContain('연습생');
  }
  // A caller's flag is not trusted.
  const forged = await archive.submit({ ...run('위조', { mode: 'training' }), ranked: true } as Submission);
  expect(forged.ranked).toBe(false);
  expect(await callsigns(archive, 'total')).not.toContain('위조');
  // Nor a stored one: the board reads the record's 모드 and 시드 종류.
  const edited = seeded([
    stored('훈련병', { mode: 'training' }, '2026-11-01T00:00:00.000Z', true),
    stored('연습생', { seedKind: 'practice' }, '2026-11-01T00:00:00.000Z', true),
    stored('표준병', {}, '2026-11-01T00:00:00.000Z', false),
  ]);
  for (const b of BOARDS) expect((await edited.board('standard', 'base', b)).filter((r) => !r.fake).map((r) => r.callsign)).toEqual(['표준병']);
});

test('F-31: 제출한 기록이 랭킹에 보인다 — 동점은 그 기록을 먼저 낸 쪽이 위', async () => {
  // A's best (2000) came after B's (2000): B is above, whenever A's first, weaker run was.
  const archive = seeded([
    stored('에이', { score: 1000 }, '2026-01-01T00:00:00.000Z'),
    stored('비이', { score: 2000 }, '2026-01-02T00:00:00.000Z'),
    stored('에이', { score: 2000 }, '2026-01-03T00:00:00.000Z'),
  ]);
  expect((await callsigns(archive, 'total')).slice(0, 2)).toEqual(['비이', '에이']);
  const time = seeded([
    stored('에이', { clearTick: 30000 }, '2026-01-01T00:00:00.000Z'),
    stored('비이', { clearTick: 15000 }, '2026-01-02T00:00:00.000Z'),
    stored('에이', { clearTick: 15000 }, '2026-01-03T00:00:00.000Z'),
  ]);
  expect((await callsigns(time, 'time')).slice(0, 2)).toEqual(['비이', '에이']);
});

test('F-31: 제출한 기록이 랭킹에 보인다 — 저장소가 깨져 있으면 빈 기록', async () => {
  const storage = memoryStorage();
  storage.setItem('observer.runs', '{broken');
  expect(await mockArchive(storage, isReplay).mine()).toEqual([]);
  storage.setItem('observer.runs', JSON.stringify({ callsign: 'x' }));
  expect(await mockArchive(storage, isReplay).mine()).toEqual([]);
});

const MISSION = { targetNumber: 1001, corrections: 1, rounds: 19, firstError: 73, directionError: null, rangeCorrections: [60], report: 'ineffective' };

test('F-31: 제출한 기록이 랭킹에 보인다 — 저장된 기록의 모양이 틀리면 버린다', async () => {
  const good = { ...stored('<b>x</b>', {}, '2026-11-01T09:00:00.000Z'), missions: [MISSION, { ...MISSION, targetNumber: null, report: null, rangeCorrections: [] }] };
  const { record } = good;
  const bad: unknown[] = [
    { callsign: 'x', record: {} },
    null,
    3,
    'run',
    [],
    { ...good, callsign: 3 },
    { ...good, createdAt: undefined },
    { ...good, createdAt: 'yesterday' },
    { ...good, ranked: 'yes' },
    { ...good, missions: {} },
    { ...good, replay: null },
    { ...good, record: { ...record, score: '5000' } },
    { ...good, record: { ...record, score: null } }, // NaN and Infinity come back from JSON as null
    { ...good, record: { ...record, clearTick: 'soon' } },
    { ...good, record: { ...record, cleared: 1 } },
    { ...good, record: { ...record, mode: 'expert' } },
    { ...good, record: { ...record, seedKind: 'custom' } },
    { ...good, record: { ...record, firstErrorAvg: undefined } },
    { ...good, record: Object.fromEntries(Object.entries(record).filter(([k]) => k !== 'roundsTotal')) },
    // 임무 요약 and 재생 자료 are checked too, not only that they are there.
    { ...good, missions: [null] },
    { ...good, missions: [{ ...MISSION, corrections: '1' }] },
    { ...good, missions: [{ ...MISSION, firstError: undefined }] },
    { ...good, missions: [{ ...MISSION, rangeCorrections: [60, 'x'] }] },
    { ...good, missions: [{ ...MISSION, rangeCorrections: 60 }] },
    { ...good, missions: [{ ...MISSION, report: 'great' }] },
    { ...good, missions: [MISSION, { ...MISSION, targetNumber: '1001' }] },
    { ...good, replay: {} },
    { ...good, replay: { ...good.replay, format: 2 } },
    { ...good, replay: { ...good.replay, seedKind: 'custom' } },
    { ...good, replay: { ...good.replay, inputs: [{ t: 0, a: 'start', v: ['x'] }] } },
    // The fields M6 added: absent on a pre-M6 row, of their type when there.
    { ...asKept(good, true), dailyOk: 'yes' },
    { ...asKept(good, true), unverifiedWhy: 'late' },
    { ...asKept(good, true), sent: true },
    { ...asKept(good, true), replay: { ...asKept(good, true).replay, seedKind: 'custom' } },
  ];
  const archive = seeded([...bad, good]);
  expect(await archive.mine()).toEqual([asKept(good, true)]);
  for (const b of BOARDS) expect((await archive.board('standard', 'base', b)).filter((r) => !r.fake).map((r) => r.callsign)).toEqual(['<b>x</b>']);
  // A new submission keeps the valid runs and drops the rest from storage.
  await archive.submit(run('참새12'));
  expect((await archive.mine()).map((r) => r.callsign)).toEqual(['참새12', '<b>x</b>']);
});

test('F-31: 제출한 기록이 랭킹에 보인다 — 시뮬레이션에서 온 기록은 저장하고 다시 읽어도 그대로', async () => {
  const g = oneMission();
  const submission = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  expect(submission.missions).toHaveLength(1);
  expect(submission.replay.inputs.length).toBeGreaterThan(1);
  const storage = memoryStorage();
  const kept = await mockArchive(storage, isReplay).submit(submission);
  // Read back from storage by a new archive: the same run, replay and 임무 요약 included.
  expect(await mockArchive(storage, isReplay).mine()).toEqual([kept]);
  expect(validateReplay({ ...(await mockArchive(storage, isReplay).mine())[0]!.replay, inputs: [] }).ok).toBe(true);
  // The next save keeps it as it was.
  await mockArchive(storage, isReplay).submit(run('참새34'));
  expect((await mockArchive(storage, isReplay).mine())[1]).toEqual(kept);
});

test('F-31: 제출한 기록이 랭킹에 보인다 — 문자열이 아닌 보고는 버리고 이웃 기록은 남긴다', async () => {
  const good = { ...stored('참새56', {}, '2026-11-01T09:00:00.000Z'), missions: [MISSION] };
  // `["destroyed"]` passes as "destroyed" if coerced to a key; `{ toString: null }` throws if coerced.
  for (const report of [['destroyed'], { toString: null }]) {
    const storage = memoryStorage();
    const bad = { ...stored('참새78', {}, '2026-11-02T09:00:00.000Z'), missions: [{ ...MISSION, report }] };
    storage.setItem('observer.runs', JSON.stringify([good, bad]));
    const archive = mockArchive(storage, isReplay);
    expect(await archive.mine()).toEqual([asKept(good, true)]);
    await archive.submit(run('참새12'));
    expect((JSON.parse(storage.getItem('observer.runs')!) as { callsign: string }[]).map((r) => r.callsign)).toEqual(['참새56', '참새12']);
  }
});

test('F-31: 제출한 기록이 랭킹에 보인다 — 검사 중에 던지는 기록은 그것만 버린다', async () => {
  const good = stored('참새56', {}, '2026-11-01T09:00:00.000Z');
  const odd = { ...stored('참새78', {}, '2026-11-02T09:00:00.000Z'), replay: replayData([], 10, 1) };
  const storage = memoryStorage();
  storage.setItem('observer.runs', JSON.stringify([good, odd]));
  const throwsOnOdd = (x: unknown) => {
    if ((x as { seed: unknown }).seed === 1) throw new TypeError('hostile entry');
    return isReplay(x);
  };
  const archive = mockArchive(storage, throwsOnOdd);
  expect(await archive.mine()).toEqual([asKept(good, true)]);
  await archive.submit(run('참새12'));
  expect((JSON.parse(storage.getItem('observer.runs')!) as { callsign: string }[]).map((r) => r.callsign)).toEqual(['참새56', '참새12']);
});

/** Real (not fake) callsigns on one board. */
const players = async (archive: ReturnType<typeof mockArchive>, mode: RankedMode, scenario: string, b: Board) =>
  (await archive.board(mode, scenario, b)).filter((r) => !r.fake).map((r) => r.callsign);

test('랭킹: 실전으로 끝낸 일일 판은 실전 보드에만 오른다', async () => {
  const archive = mockArchive(memoryStorage(), isReplay);
  const combat = await archive.submit(run('실전병', { mode: 'combat' }));
  const uncleared = await archive.submit(run('실전미섬멸', { mode: 'combat', cleared: false, clearTick: null }));
  await archive.submit(run('표준병'));
  const practice = await archive.submit(run('실전연습', { mode: 'combat', seedKind: 'practice' }));
  await archive.submit(run('훈련병', { mode: 'training' }));
  expect([combat.ranked, uncleared.ranked, practice.ranked]).toEqual([true, true, false]);
  // 기준별 자격 as on the standard boards: time and rounds only for a cleared game.
  expect(await players(archive, 'combat', 'base', 'total')).toEqual(['실전병', '실전미섬멸']);
  expect(await players(archive, 'combat', 'base', 'time')).toEqual(['실전병']);
  expect(await players(archive, 'combat', 'base', 'rounds')).toEqual(['실전병']);
  expect(await players(archive, 'combat', 'base', 'accuracy')).toEqual(['실전병', '실전미섬멸']);
  for (const b of BOARDS) expect(await players(archive, 'standard', 'base', b)).toEqual(['표준병']);
  // Kept in this browser: the combat runs read back from storage (the 모드 check takes combat).
  expect((await archive.mine()).map((r) => r.callsign)).toEqual(['훈련병', '실전연습', '표준병', '실전미섬멸', '실전병']);
  // Nor a stored flag: the board reads the record's 모드 and 시드 종류.
  const edited = seeded([
    stored('실전병', { mode: 'combat' }, '2026-11-01T00:00:00.000Z', false),
    stored('실전연습', { mode: 'combat', seedKind: 'practice' }, '2026-11-01T00:00:00.000Z', true),
    stored('훈련병', { mode: 'training' }, '2026-11-01T00:00:00.000Z', true),
  ]);
  for (const b of BOARDS) {
    expect(await players(edited, 'combat', 'base', b)).toEqual(['실전병']);
    expect(await players(edited, 'standard', 'base', b)).toEqual([]);
  }
});

test('랭킹: 보드는 재생 자료 머리의 시나리오 식별자로 갈린다', async () => {
  const header = (scenario: { id: string; version: number }, more: Partial<ReplayData> = {}): ReplayData => ({ ...replayData([]), scenario, ...more });
  const archive = mockArchive(memoryStorage(), isReplay);
  await archive.submit(run('엑스', { mode: 'combat' }));
  await archive.submit({ ...run('와이'), replay: header({ id: 'base-mungyeong', version: 2 }) });
  await archive.submit({ ...run('와이실전', { mode: 'combat' }), replay: header({ id: 'base-mungyeong', version: 2 }) });
  // Another scenario version and simVersion: the same board, versions are not looked at.
  await archive.submit({ ...run('옛판'), replay: header({ id: 'base', version: 9 }, { simVersion: 15 }) });
  // Not the 기본 포 on a daily game: kept on the board (the check is M6's).
  await archive.submit({ ...run('다른포'), replay: header({ id: 'base', version: 1 }, { guns: { id: 'k9', version: 1 } }) });
  for (const b of BOARDS) {
    expect(await players(archive, 'standard', 'base', b)).toEqual(['옛판', '다른포']);
    expect(await players(archive, 'combat', 'base', b)).toEqual(['엑스']);
    expect(await players(archive, 'standard', 'base-mungyeong', b)).toEqual(['와이']);
    expect(await players(archive, 'combat', 'base-mungyeong', b)).toEqual(['와이실전']);
  }
});

test('랭킹: 판 기록은 23개 항목이고 시나리오와 포가 없다', async () => {
  const KEYS = [
    'ticks', 'seed', 'seedKind', 'cleared', 'clearTick', 'roundsTotal', 'missions', 'adjustRounds', 'firstErrorAvg',
    'directionErrorAvg', 'reportAccuracyPct', 'roundsPerUnit', 'neutralized', 'combatUnits', 'earlyDefeats', 'friendlyHits',
    'friendlyLosses', 'dangerCloseMissed', 'observerLost', 'postMoves', 'compromised', 'score', 'mode',
  ];
  expect(KEYS.length).toBe(23);
  const storage = memoryStorage();
  const archive = mockArchive(storage, isReplay);
  for (const sim of [createSim(init(20261106)), createSim(combatInit(20261106))]) {
    sim.step([START]);
    const record = sim.record();
    expect(Object.keys(record).sort()).toEqual([...KEYS].sort());
    await archive.submit({ ...run('참새12'), record });
  }
  expect((await archive.mine()).map((r) => r.record.mode)).toEqual(['combat', 'standard']);
  const ROW = ['callsign', 'record', 'missions', 'replay', 'createdAt', 'ranked', 'dailyOk', 'unverifiedWhy', 'sent'];
  for (const r of await archive.mine()) expect(Object.keys(r).sort()).toEqual([...ROW].sort());
  for (const r of JSON.parse(storage.getItem('observer.runs')!) as object[]) expect(Object.keys(r).sort()).toEqual([...ROW].sort());
});

test('랭킹: 가짜 순위 행은 표준 모드의 기본 시나리오 보드에만 선다', async () => {
  const archive = mockArchive(memoryStorage(), isReplay);
  const fakes = async (mode: RankedMode, scenario: string, b: Board) => (await archive.board(mode, scenario, b)).filter((r) => r.fake).length;
  // 표준 · 기본 시나리오 (mock base, 문경 base-mungyeong): the board as before.
  for (const scenario of ['base', 'base-mungyeong']) expect(await fakes('standard', scenario, 'total'), scenario).toBe(12);
  // 실전 boards and another scenario's boards: no 가짜 순위 행, so with no run of this browser they are empty.
  const OTHERS: [RankedMode, string][] = [['combat', 'base'], ['combat', 'base-mungyeong'], ['standard', 'apc-mungyeong'], ['combat', 'apc-mungyeong'], ['standard', 'night']];
  for (const [mode, scenario] of OTHERS) for (const b of BOARDS) expect(await archive.board(mode, scenario, b), `${mode} ${scenario} ${b}`).toEqual([]);
  // This browser's runs stand there alone, ranked as before.
  await archive.submit(run('실전병', { mode: 'combat', score: 300 }));
  await archive.submit(run('실전둘', { mode: 'combat', score: 900 }));
  expect((await archive.board('combat', 'base', 'total')).map((r) => [r.callsign, r.fake])).toEqual([['실전둘', false], ['실전병', false]]);
  expect(await fakes('standard', 'base', 'total')).toBe(12);
});

test('기록 보관소: 제출하면 재생 자료 머리와 새 상태 값이 돌아온다', async () => {
  const storage = memoryStorage();
  const archive = mockArchive(storage, isReplay);
  const daily = await archive.submit(run('참새12'));
  const practice = await archive.submit(run('연습생', { seedKind: 'practice' }));
  expect('inputs' in daily.replay).toBe(false);
  expect(daily).toMatchObject({ dailyOk: true, unverifiedWhy: null, sent: 'no' });
  expect(practice).toMatchObject({ dailyOk: false, unverifiedWhy: null, sent: 'no' });
  expect(await archive.mine()).toEqual([practice, daily]);
  // The 입력 기록 is not kept.
  for (const r of JSON.parse(storage.getItem('observer.runs')!) as object[]) expect(r).not.toHaveProperty('replay.inputs');
});

test('기록 보관소: 예전에 저장한 기록도 읽고, 다음 저장 때 새 모양으로 쓴다', async () => {
  const daily = stored('참새56', {}, '2026-11-01T09:00:00.000Z', true);
  const practice = stored('연습생', { seedKind: 'practice' }, '2026-11-02T09:00:00.000Z', false);
  const storage = memoryStorage();
  storage.setItem('observer.runs', JSON.stringify([daily, practice]));
  const archive = mockArchive(storage, isReplay);
  expect(await archive.mine()).toEqual([asKept(practice, false), asKept(daily, true)]);
  await archive.submit(run('참새12'));
  const raw = JSON.parse(storage.getItem('observer.runs')!) as StoredRun[];
  expect(raw.slice(0, 2)).toEqual([asKept(daily, true), asKept(practice, false)]);
});

test('기록 보관소: 다른 키의 기록은 서로 보지 않는다', async () => {
  const storage = memoryStorage();
  await mockArchive(storage, isReplay).submit(run('참새12'));
  const local = browserRuns(storage, 'observer.runs.local', isReplay);
  expect(local.load()).toEqual([]);
  const kept = (await mockArchive(storage, isReplay).mine())[0]!;
  local.save([{ ...kept, callsign: '다른키' }]);
  expect(local.load().map((r) => r.callsign)).toEqual(['다른키']);
  expect((await mockArchive(storage, isReplay).mine()).map((r) => r.callsign)).toEqual(['참새12']);
});

test('랭킹: 일일 보드는 그 시드 날짜의 기록만, 가짜 순위 행 없이', async () => {
  const archive = mockArchive(memoryStorage(), isReplay);
  await archive.submit(run('어제', { seed: 20261105 }));
  await archive.submit(run('오늘', { seed: 20261106 }));
  await archive.submit(run('내일', { seed: 20261107 }));
  for (const b of BOARDS) expect((await archive.board('standard', 'base', b, 20261106)).map((r) => r.callsign), b).toEqual(['오늘']);
  // Without a day: 전체 기간, as before.
  const all = await archive.board('standard', 'base', 'total');
  expect(all.filter((r) => !r.fake).map((r) => r.callsign).sort()).toEqual(['내일', '어제', '오늘']);
  expect(all.filter((r) => r.fake)).toHaveLength(12);
});

test('기록 보관소: 빈 목록을 저장하면 그 키를 비운다', async () => {
  const storage = memoryStorage();
  const local = browserRuns(storage, 'observer.runs.local', isReplay);
  const kept = await mockArchive(memoryStorage(), isReplay).submit(run('참새12'));
  local.save([kept]);
  expect(local.load()).toHaveLength(1);
  local.save([]);
  expect(local.load()).toEqual([]);
  expect(storage.getItem('observer.runs.local')).toBe('[]');
  // A run that does not fit even alone is still refused.
  expect(() => browserRuns(memoryStorage(10), 'observer.runs.local', isReplay).save([kept])).toThrow();
});

test('기록 보관소 계약 사례: mock 보관소', async () => {
  for (const c of ARCHIVE_CASES) expect(await c.act(mockArchive(memoryStorage(), isReplay), run('참새12')), c.name).toEqual(c.want);
});
