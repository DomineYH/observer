import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { expect, test } from 'vitest';
import { validateReplay } from '@sim';
import type { Board, RankRow, RankedMode, RecordArchive, StoredRun } from '@adapters/index';
import { mockArchive } from '@adapters/mock/records';
import { submissionOf } from '@app/records';
import { dailyCandidates } from '@app/seed';
import { PLACEMENTS } from '@content/lookup';
import { BASE } from '@content/scenarios/base';
import { BASE_MUNGYEONG } from '@content/scenarios/base-mungyeong';
import { init } from '../../tests/acceptance/init';
import { NO_ENEMY, oneMission } from '../../tests/acceptance/session';
import { memoryStorage } from '../../tests/acceptance/storage';
import { clock } from './clock';
import { createRankingLoader, firstMode, Ranking, RankingDialog, statusOf, type Period, type RankingState } from './Ranking';

const text = (el: ReactElement) =>
  renderToStaticMarkup(el)
    .replace(/<\/t[dh]>/g, ' | ')
    .replace(/<\/(tr|h2|h3|p|div)>/g, '\n')
    .replace(/<[^>]*>/g, ' ')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
/** The 표준 · `base` all-time board with one 일일 후보, mock build, loaded. */
const STANDARD_BASE = {
  period: 'all' as Period,
  onPeriod: () => {},
  day: 20261106,
  remote: false,
  mode: 'standard',
  onMode: () => {},
  scenario: 'base',
  scenarios: [BASE],
  onScenario: () => {},
} as const;
const shown = async (archive: RecordArchive, board: Board, callsign = '참새12') => (
  <Ranking board={board} rows={await archive.board('standard', 'base', board)} mine={await archive.mine()} callsign={callsign} onBoard={() => {}} placements={PLACEMENTS} {...STANDARD_BASE} />
);

test('F-31: 제출한 기록이 랭킹에 보인다 — 랭킹 창', async () => {
  const archive = mockArchive(memoryStorage(), (x) => validateReplay(x).ok);
  const g = oneMission();
  const sub = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  await archive.submit(sub);
  await archive.submit({ ...sub, record: { ...sub.record, mode: 'training' } });
  await archive.submit({ ...sub, record: { ...sub.record, seedKind: 'practice' } });
  const r = sub.record;
  const total = text(await shown(archive, 'total'));
  expect(total[0]).toBe('랭킹');
  expect(total).toContain('종합 섬멸 시간 사용 탄 정확도');
  expect(total).toContain('# | 호출부호 | 종합 | 탄 | 초탄 오차 | 일자 |');
  const err = r.firstErrorAvg === null ? '—' : `${r.firstErrorAvg} m`;
  const onBoard = (lines: string[]) => lines.slice(0, lines.findIndex((l) => l.startsWith('내 기록')));
  const mineRow = onBoard(total).filter((l) => l.includes('참새12 |'));
  expect(mineRow).toHaveLength(1); // the training and practice runs are not on it
  expect(mineRow[0]).toMatch(new RegExp(`^\\d+ \\| 참새12 \\| ${r.score}점 \\| ${r.roundsTotal} \\| ${err} \\| \\d\\d-\\d\\d \\|$`));
  expect(total).toContainEqual(expect.stringMatching(/^\d+ \| 두루미 목업 \| 1000점 \| 97 \| 40 m \| 10-11 \|$/)); // a fake row, marked
  expect(text(await shown(archive, 'time'))).toContain('1 | 황조롱이 목업 | 19:08 | 61 | 85 m | 10-21 |');
  const accuracy = text(await shown(archive, 'accuracy'));
  expect(accuracy).toContain('1 | 말똥가리 목업 | 31 m · 보고 56% | 55 | 31 m | 10-11 |');
  expect(r.firstErrorAvg).toBeNull(); // 바로 효력사 has no 초탄 오차
  expect(onBoard(accuracy).join('\n')).not.toContain('참새12 |');
  // 내 기록: every run in this browser, newest first, with its 모드 and 상태.
  const mine = total.slice(total.indexOf('일시 | 호출부호 | 모드 | 결과 | 시간 | 탄 | 초탄 오차 | 점수 | 상태 |') + 1);
  const result = r.cleared ? '섬멸' : r.observerLost ? '관측반 손실' : '미완';
  const time = r.clearTick === null ? '—' : clock(r.clearTick);
  expect(mine.map((l) => l.replace(/^\d\d-\d\d \d\d:\d\d \| /, ''))).toEqual(
    (
      [
        ['연습', '—'],
        ['훈련', '—'],
        ['표준', '랭킹 집계'],
      ] as const
    ).map(([m, status]) => `참새12 | ${m} | ${result} | ${time} | ${r.roundsTotal} | ${r.firstErrorAvg ?? '—'} | ${r.score} | ${status} |`),
  );
});

test('F-31: 제출한 기록이 랭킹에 보인다 — 저장된 문자열은 글자로 보인다', async () => {
  const storage = memoryStorage();
  const archive = mockArchive(storage, (x) => validateReplay(x).ok);
  const g = oneMission();
  const sub = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  await archive.submit(sub);
  // Storage edited by hand: a ranked run under a callsign the rules never let through.
  const runs = JSON.parse(storage.getItem('observer.runs')!);
  runs[0].callsign = '<img src=x onerror=alert(1)>';
  storage.setItem('observer.runs', JSON.stringify(runs));
  const html = renderToStaticMarkup(await shown(archive, 'total', '<b>x</b>'));
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  expect(html).not.toContain('<img');
  expect(html).not.toContain('<b>');
});

test('랭킹: 내 기록의 모드 칸 — 기록 종류와 기본과 다른 것', () => {
  const g = oneMission();
  const sub = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  // A 배치 list made in the test: mock's 기본 시나리오, a second mock 배치 and mungyeong's 기본 시나리오.
  const NIGHT = { ...BASE, scenario: { ...BASE.scenario, id: 'night' }, briefing: { ...BASE.briefing, name: '야간 중대' } };
  const run = (mode: 'standard' | 'combat' | 'training', seedKind: 'daily' | 'practice', scenario = 'base', guns = 'base'): StoredRun => ({
    ...sub,
    record: { ...sub.record, mode, seedKind },
    replay: { ...sub.replay, scenario: { ...sub.replay.scenario, id: scenario }, guns: { ...sub.replay.guns, id: guns } },
    createdAt: '2026-11-07T00:00:00.000Z',
    ranked: false,
    dailyOk: seedKind === 'daily',
    unverifiedWhy: null,
    sent: 'no',
  });
  const mine = [
    run('standard', 'daily'),
    run('combat', 'daily'),
    run('training', 'daily'),
    run('standard', 'practice'),
    run('combat', 'practice'),
    run('standard', 'practice', 'base', 'k9'),
    run('standard', 'daily', 'night'),
    run('standard', 'daily', 'base-mungyeong'),
    run('combat', 'practice', 'gone', 'm1'), // an old build's ids: written as they are
  ];
  const lines = text(<Ranking board="total" rows={[]} mine={mine} callsign="참새12" onBoard={() => {}} placements={[BASE, NIGHT, BASE_MUNGYEONG]} {...STANDARD_BASE} />);
  const head = lines.indexOf('일시 | 호출부호 | 모드 | 결과 | 시간 | 탄 | 초탄 오차 | 점수 | 상태 |');
  expect(head).toBeGreaterThan(0);
  expect(lines.slice(head + 1).map((l) => l.split(' | ')[2])).toEqual([
    '표준',
    '실전',
    '훈련',
    '연습',
    '연습 · 실전',
    '연습 · K9 155mm 자주포',
    '표준 · 야간 중대',
    '표준',
    '연습 · 실전 · gone · m1',
  ]);
});

test('랭킹: 랭킹 창 — 모드와 시나리오를 고르는 자리', async () => {
  const archive = mockArchive(memoryStorage(), (x) => validateReplay(x).ok);
  // A 배치 list made in the test: mock's 기본 시나리오, a daily 배치 from 20261201, a practice-only one and a later one.
  const at = (id: string, name: string, dailyFrom?: number) => ({
    ...BASE,
    scenario: { ...BASE.scenario, id },
    briefing: { ...BASE.briefing, name },
    ...(dailyFrom === undefined ? {} : { dailyFrom }),
  });
  const LIST = [BASE, at('night', '야간 중대', 20261201), at('drill', '연습 중대'), at('later', '나중 중대', 20270101)];
  expect(dailyCandidates(20261130, 'mock', LIST).map((p) => p.scenario.id)).toEqual(['base']);
  expect(dailyCandidates(20261201, 'mock', LIST).map((p) => p.scenario.id)).toEqual(['base', 'night']);
  // The first board: 실전 when the game is 실전, otherwise 표준.
  expect([firstMode('combat'), firstMode('standard'), firstMode('training')]).toEqual(['combat', 'standard', 'standard']);
  const view = async (mode: 'standard' | 'combat', scenario: string, scenarios: typeof LIST) => {
    const el = (
      <Ranking
        period="all"
        onPeriod={() => {}}
        day={20261106}
        remote={false}
        board="total"
        rows={await archive.board(mode, scenario, 'total')}
        mine={[]}
        callsign="참새12"
        onBoard={() => {}}
        placements={LIST}
        mode={mode}
        onMode={() => {}}
        scenario={scenario}
        scenarios={scenarios}
        onScenario={() => {}}
      />
    );
    return { lines: text(el), pressed: [...renderToStaticMarkup(el).matchAll(/aria-pressed="true"[^>]*>([^<]*)</g)].map((m) => m[1]) };
  };
  const one = await view('standard', 'base', dailyCandidates(20261130, 'mock', LIST));
  expect(one.lines.slice(0, 6)).toEqual([
    '랭킹',
    '표준 모드·일일 시드 기록만 집계 · 호출부호당 최고 기록 1개 · 목업 표시는 가상의 예시 데이터입니다.',
    '일일 전체 기간',
    '표준 실전',
    '종합 섬멸 시간 사용 탄 정확도',
    '# | 호출부호 | 종합 | 탄 | 초탄 오차 | 일자 |',
  ]);
  expect(one.pressed).toEqual(['전체 기간', '표준', '종합']);
  expect(one.lines).toContainEqual(expect.stringMatching(/^\d+ \| 두루미 목업 \| 1000점 \| 97 \| 40 m \| 10-11 \|$/));
  const two = await view('combat', 'night', dailyCandidates(20261201, 'mock', LIST));
  expect(two.lines.slice(0, 7)).toEqual([
    '랭킹',
    '실전 모드·일일 시드 기록만 집계 · 호출부호당 최고 기록 1개',
    '일일 전체 기간',
    '표준 실전',
    '보병 중대 야간 중대',
    '종합 섬멸 시간 사용 탄 정확도',
    '# | 호출부호 | 종합 | 탄 | 초탄 오차 | 일자 |',
  ]);
  expect(two.pressed).toEqual(['전체 기간', '실전', '야간 중대', '종합']);
  // 가짜 순위 행 stand on the 표준 board of the 기본 시나리오 only (#183): this one has no run yet and says so.
  expect(two.lines.filter((l) => l.includes('목업 |'))).toEqual([]);
  expect(two.lines).toContain('아직 기록이 없습니다');
  expect(one.lines).not.toContain('아직 기록이 없습니다');
});

test('랭킹: 일자와 일시는 한국 시각 (#208)', () => {
  const g = oneMission();
  const sub = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  const createdAt = '2026-11-24T15:30:00.000Z'; // 2026-11-25 00:30 in Korea
  const rows = [{ callsign: '참새12', fake: false, createdAt, record: sub.record }];
  const lines = text(<Ranking board="total" rows={rows} mine={[{ ...sub, createdAt, ranked: true, dailyOk: true, unverifiedWhy: null, sent: 'no' }]} callsign="참새12" onBoard={() => {}} placements={PLACEMENTS} {...STANDARD_BASE} />);
  expect(lines).toContainEqual(expect.stringMatching(/^1 \| 참새12 \| .* \| 11-25 \|$/));
  expect(lines).toContainEqual(expect.stringMatching(/^11-25 00:30 \| 참새12 \| /));
});

test('랭킹: 내 기록의 상태 칸 — 우선순위와 실제·mock 구분 (#262 §2)', () => {
  const g = oneMission();
  const sub = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  const { inputs: _inputs, ...header } = sub.replay;
  void _inputs;
  const run = (
    overrides: Partial<Omit<StoredRun, 'record'>> & { record?: Partial<StoredRun['record']> } = {},
  ): StoredRun => ({
    callsign: sub.callsign,
    missions: sub.missions,
    replay: header,
    createdAt: '2026-11-06T03:00:00.000Z',
    ranked: false,
    dailyOk: true,
    unverifiedWhy: null,
    sent: 'yes',
    ...overrides,
    record: { ...sub.record, mode: 'standard', seedKind: 'daily', ...overrides.record },
  });

  // Table order (#262 §2): 못 보냄 -> 보내지 않음 -> 검증 안 됨(이유) -> 랭킹 집계 -> 일일 제외 -> —.
  expect(statusOf(run({ sent: 'failed' }), true)).toBe('못 보냄');
  expect(statusOf(run({ sent: 'failed' }), false)).toBe('못 보냄');

  expect(statusOf(run({ sent: 'no', ranked: true }), true)).toBe('보내지 않음');
  expect(statusOf(run({ sent: 'no', ranked: true }), false)).toBe('랭킹 집계');

  expect(statusOf(run({ unverifiedWhy: 'version' }), true)).toBe('검증 안 됨(version)');
  expect(statusOf(run({ unverifiedWhy: 'replay' }), true)).toBe('검증 안 됨(replay)');
  expect(statusOf(run({ unverifiedWhy: 'mismatch' }), false)).toBe('검증 안 됨(mismatch)');

  expect(statusOf(run({ ranked: true }), true)).toBe('랭킹 집계');

  expect(statusOf(run({ dailyOk: false }), true)).toBe('일일 제외');
  expect(statusOf(run({ dailyOk: false, record: { mode: 'combat', seedKind: 'daily' } }), true)).toBe('일일 제외');

  // 훈련·연습 are excluded from 일일 제외 and fall through to —.
  expect(statusOf(run({ dailyOk: false, record: { mode: 'training', seedKind: 'daily' } }), true)).toBe('—');
  expect(statusOf(run({ dailyOk: false, record: { mode: 'standard', seedKind: 'practice' } }), true)).toBe('—');
  expect(statusOf(run({ dailyOk: false, record: { mode: 'combat', seedKind: 'practice' } }), true)).toBe('—');
  expect(statusOf(run({ sent: 'no', record: { mode: 'training', seedKind: 'daily' } }), false)).toBe('—');
  expect(statusOf(run({ sent: 'no', record: { mode: 'standard', seedKind: 'practice' } }), false)).toBe('—');

  // Priority when multiple conditions match at once: earlier row wins.
  expect(statusOf(run({ sent: 'failed', unverifiedWhy: 'version', ranked: true, dailyOk: false }), true)).toBe('못 보냄');
  expect(statusOf(run({ sent: 'no', unverifiedWhy: 'replay', ranked: true, dailyOk: false }), true)).toBe('보내지 않음');
  expect(statusOf(run({ sent: 'yes', unverifiedWhy: 'mismatch', ranked: true, dailyOk: false }), true)).toBe('검증 안 됨(mismatch)');
  expect(statusOf(run({ sent: 'yes', unverifiedWhy: null, ranked: true, dailyOk: false }), true)).toBe('랭킹 집계');
});

test('랭킹: 일일·전체 기간 단추, 설명 줄, 예시 안내, 빈 보드·불러오는 중·내 기록 제목과 10줄 제한 (#262 §1–§2)', () => {
  const g = oneMission();
  const sub = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  const { inputs: _inputs, ...header } = sub.replay;
  void _inputs;
  const NIGHT = { ...BASE, scenario: { ...BASE.scenario, id: 'night' }, briefing: { ...BASE.briefing, name: '야간 중대' } };
  const realRow = { callsign: '참새12', fake: false, createdAt: '2026-11-06T03:00:00.000Z', record: sub.record };
  const fakeRow = { callsign: '두루미', fake: true, createdAt: '2026-10-11T13:28:00.000Z', record: sub.record };
  const pressedOf = (el: ReactElement) => [...renderToStaticMarkup(el).matchAll(/aria-pressed="true"[^>]*>([^<]*)</g)].map((m) => m[1]);

  // 일일: period buttons sit above mode buttons; scenario buttons hidden even with two candidates; MM-DD zero-padded; no mock notice without fake rows.
  const dailyEl = (
    <Ranking
      {...STANDARD_BASE}
      period="daily"
      day={20260305}
      scenarios={[BASE, NIGHT]}
      board="total"
      rows={[realRow]}
      mine={[]}
      callsign="참새12"
      onBoard={() => {}}
      placements={[BASE, NIGHT]}
    />
  );
  expect(text(dailyEl).slice(0, 6)).toEqual([
    '랭킹',
    '표준 모드 · 03-05 일일 시드 기록만 집계 · 호출부호당 최고 기록 1개',
    '일일 전체 기간',
    '표준 실전',
    '종합 섬멸 시간 사용 탄 정확도',
    '# | 호출부호 | 종합 | 탄 | 초탄 오차 | 일자 |',
  ]);
  expect(pressedOf(dailyEl)).toEqual(['일일', '표준', '종합']);
  expect(text(dailyEl)).not.toContain('보병 중대 야간 중대');

  // Mock notice depends strictly on a visible fake row, not on mode === 'standard'.
  const realStandard = text(
    <Ranking {...STANDARD_BASE} period="all" mode="standard" board="total" rows={[realRow]} mine={[]} callsign="참새12" onBoard={() => {}} placements={PLACEMENTS} />,
  );
  expect(realStandard[1]).toBe('표준 모드·일일 시드 기록만 집계 · 호출부호당 최고 기록 1개');
  const fakeCombat = text(
    <Ranking {...STANDARD_BASE} period="all" mode="combat" board="total" rows={[fakeRow]} mine={[]} callsign="참새12" onBoard={() => {}} placements={PLACEMENTS} />,
  );
  expect(fakeCombat[1]).toBe('실전 모드·일일 시드 기록만 집계 · 호출부호당 최고 기록 1개 · 목업 표시는 가상의 예시 데이터입니다.');

  // Empty board text & 내 기록 heading: mock vs real.
  const emptyMock = text(
    <Ranking {...STANDARD_BASE} period="daily" day={20261106} remote={false} board="total" rows={[]} mine={[]} callsign="참새12" onBoard={() => {}} placements={PLACEMENTS} />,
  );
  expect(emptyMock).toContain('아직 기록이 없습니다');
  expect(emptyMock).toContain('아직 내 기록이 없습니다');
  expect(emptyMock).toContain('내 기록 (이 브라우저에 저장됨 · 훈련 모드와 연습 시드는 랭킹 제외)');

  const emptyReal = text(
    <Ranking {...STANDARD_BASE} period="daily" day={20261106} remote={true} board="total" rows={[]} mine={[]} callsign="참새12" onBoard={() => {}} placements={PLACEMENTS} />,
  );
  expect(emptyReal).toContain('아직 기록이 없습니다');
  expect(emptyReal).toContain('아직 내 기록이 없습니다');
  expect(emptyReal).toContain('내 기록 (최근 10개 · 못 보낸 판은 이 브라우저에만 있음 · 훈련 모드와 연습 시드는 랭킹 제외)');

  // Loading state: <p role="status">불러오는 중…</p> replaces the board table and empty text, and hides the mock notice.
  const loadingEl = (
    <Ranking {...STANDARD_BASE} period="daily" day={20261106} remote={true} board="total" rows={null} mine={[]} callsign="참새12" onBoard={() => {}} placements={PLACEMENTS} />
  );
  const loadingHtml = renderToStaticMarkup(loadingEl);
  expect(loadingHtml).toContain('<p role="status">불러오는 중…</p>');
  const loadingLines = text(loadingEl);
  expect(loadingLines[1]).toBe('표준 모드 · 11-06 일일 시드 기록만 집계 · 호출부호당 최고 기록 1개');
  expect(loadingLines).not.toContain('# | 호출부호 | 종합 | 탄 | 초탄 오차 | 일자 |');
  expect(loadingLines).not.toContain('아직 기록이 없습니다');

  // 내 기록: 11 runs render only the latest 10, with every status cell in the last column.
  const runAt = (i: number, overrides: Partial<Omit<StoredRun, 'record'>> & { record?: Partial<StoredRun['record']> } = {}): StoredRun => ({
    callsign: `유저${i}`,
    missions: sub.missions,
    replay: header,
    createdAt: `2026-11-${String(10 + i).padStart(2, '0')}T03:00:00.000Z`,
    ranked: false,
    dailyOk: true,
    unverifiedWhy: null,
    sent: 'yes',
    ...overrides,
    record: { ...sub.record, mode: 'standard', seedKind: 'daily', ...overrides.record },
  });
  const eleven: StoredRun[] = [
    runAt(1, { sent: 'failed' }),
    runAt(2, { sent: 'no', ranked: true }),
    runAt(3, { unverifiedWhy: 'version' }),
    runAt(4, { unverifiedWhy: 'replay' }),
    runAt(5, { unverifiedWhy: 'mismatch' }),
    runAt(6, { ranked: true }),
    runAt(7, { dailyOk: false }),
    runAt(8, { record: { mode: 'training' } }),
    runAt(9, { record: { seedKind: 'practice' } }),
    runAt(10, { ranked: true }),
    runAt(11, { ranked: true }),
  ];
  const mineLines = text(
    <Ranking {...STANDARD_BASE} remote={true} board="total" rows={[]} mine={eleven} callsign="참새12" onBoard={() => {}} placements={PLACEMENTS} />,
  );
  const mineHead = mineLines.indexOf('일시 | 호출부호 | 모드 | 결과 | 시간 | 탄 | 초탄 오차 | 점수 | 상태 |');
  expect(mineHead).toBeGreaterThan(0);
  const mineRows = mineLines.slice(mineHead + 1);
  expect(mineRows).toHaveLength(10);
  const cols = mineRows.map((l) => l.replace(/ \|$/, '').split(' | '));
  expect(cols.every((c) => c.length === 9)).toBe(true);
  expect(cols.map((c) => c[1])).toEqual(['유저1', '유저2', '유저3', '유저4', '유저5', '유저6', '유저7', '유저8', '유저9', '유저10']);
  expect(cols.map((c) => c[8])).toEqual([
    '못 보냄',
    '보내지 않음',
    '검증 안 됨(version)',
    '검증 안 됨(replay)',
    '검증 안 됨(mismatch)',
    '랭킹 집계',
    '일일 제외',
    '—',
    '—',
    '랭킹 집계',
  ]);
});

test('랭킹: 창을 먼저 열어 불러오는 중을 보이고, 보드와 내 기록을 함께 부르며 늦게 온 옛 답을 버린다 (#262 §1)', async () => {
  const g = oneMission();
  const sub = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  const { inputs: _inputs, ...header } = sub.replay;
  void _inputs;
  const makeRow = (callsign: string, fake = false): RankRow => ({
    callsign,
    fake,
    createdAt: '2026-11-06T03:00:00.000Z',
    record: sub.record,
  });
  const makeRun = (callsign: string): StoredRun => ({
    callsign,
    record: sub.record,
    missions: sub.missions,
    replay: header,
    createdAt: '2026-11-06T03:00:00.000Z',
    ranked: true,
    dailyOk: true,
    unverifiedWhy: null,
    sent: 'yes',
  });
  const deferred = <T,>() => {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => (resolve = r));
    return { promise, resolve };
  };

  const events: string[] = [];
  const boardReqs: { mode: RankedMode; scenario: string; board: Board; day: number | undefined; args: number; settle: (rows: RankRow[]) => void }[] = [];
  const mineReqs: { settle: (runs: StoredRun[]) => void }[] = [];
  const archive: RecordArchive = {
    submit: () => Promise.reject(new Error('unused')),
    board(...args) {
      const [mode, scenario, board, day] = args;
      const d = deferred<RankRow[]>();
      events.push('board');
      boardReqs.push({ mode, scenario, board, day, args: args.length, settle: d.resolve });
      return d.promise;
    },
    mine() {
      const d = deferred<StoredRun[]>();
      events.push('mine');
      mineReqs.push({ settle: d.resolve });
      return d.promise;
    },
  };

  const snapshots: RankingState[] = [];
  const loader = createRankingLoader(archive, 'base', 20261106, (s) => snapshots.push(s));

  // 1. Opening calls showModal first, enters loading immediately, and requests board + mine together before either resolves.
  const firstOpen = loader.open('standard', () => events.push('showModal'));
  expect(events).toEqual(['showModal', 'board', 'mine']);
  expect(boardReqs).toHaveLength(1);
  expect(mineReqs).toHaveLength(1);
  expect(boardReqs[0]).toMatchObject({ mode: 'standard', scenario: 'base', board: 'total', day: 20261106, args: 4 });
  expect(loader.state).toEqual({ period: 'daily', mode: 'standard', scenario: 'base', board: 'total', rows: null, mine: null });
  expect(
    renderToStaticMarkup(
      <Ranking
        period={loader.state!.period}
        onPeriod={() => {}}
        day={20261106}
        remote={true}
        board={loader.state!.board}
        rows={loader.state!.rows}
        mine={loader.state!.mine}
        callsign="참새12"
        onBoard={() => {}}
        placements={PLACEMENTS}
        mode={loader.state!.mode}
        onMode={() => {}}
        scenario={loader.state!.scenario}
        scenarios={[BASE]}
        onScenario={() => {}}
      />,
    ),
  ).toContain('<p role="status">불러오는 중…</p>');

  // 2. Switch to 전체 기간 before the first answer returns: no day passed; newer resolves first, then stale older answer is discarded.
  const switchAll = loader.pick({ period: 'all' });
  expect(boardReqs).toHaveLength(2);
  expect(mineReqs).toHaveLength(2);
  expect(boardReqs[1]).toMatchObject({ mode: 'standard', scenario: 'base', board: 'total', day: undefined, args: 3 });

  const allRows = [makeRow('전체병')];
  const allMine = [makeRun('전체병')];
  boardReqs[1]!.settle(allRows);
  mineReqs[1]!.settle(allMine);
  await switchAll;
  expect(loader.state).toEqual({ period: 'all', mode: 'standard', scenario: 'base', board: 'total', rows: allRows, mine: allMine });
  const countAfterNewer = snapshots.length;

  boardReqs[0]!.settle([makeRow('옛일일병')]);
  mineReqs[0]!.settle([makeRun('옛일일병')]);
  await firstOpen;
  expect(loader.state).toEqual({ period: 'all', mode: 'standard', scenario: 'base', board: 'total', rows: allRows, mine: allMine });
  expect(snapshots).toHaveLength(countAfterNewer);

  // 3. Stale older answer resolving WHILE a newer request is still pending does not overwrite loading state.
  const pickCombat = loader.pick({ mode: 'combat' });
  const pickTime = loader.pick({ board: 'time' });
  expect(loader.state!.rows).toBeNull();
  boardReqs[2]!.settle([makeRow('옛실전병')]);
  mineReqs[2]!.settle([makeRun('옛실전병')]);
  await pickCombat;
  expect(loader.state).toMatchObject({ period: 'all', mode: 'combat', board: 'time', rows: null });
  const timeRows = [makeRow('최신시간병')];
  const timeMine = [makeRun('최신시간병')];
  boardReqs[3]!.settle(timeRows);
  mineReqs[3]!.settle(timeMine);
  await pickTime;
  expect(loader.state).toMatchObject({ period: 'all', mode: 'combat', board: 'time', rows: timeRows, mine: timeMine });

  // 4. Choosing a non-today scenario on 전체 기간, then switching back to 일일 always asks for today's daily scenario with day.
  const pickNight = loader.pick({ scenario: 'night' });
  expect(boardReqs[4]).toMatchObject({ mode: 'combat', scenario: 'night', board: 'time', day: undefined, args: 3 });
  boardReqs[4]!.settle([]);
  mineReqs[4]!.settle([]);
  await pickNight;

  const backDaily = loader.pick({ period: 'daily' });
  expect(boardReqs[5]).toMatchObject({ mode: 'combat', scenario: 'base', board: 'time', day: 20261106, args: 4 });
  boardReqs[5]!.settle([]);
  mineReqs[5]!.settle([]);
  await backDaily;

  const backAll = loader.pick({ period: 'all' });
  expect(boardReqs[6]).toMatchObject({ mode: 'combat', scenario: 'night', board: 'time', day: undefined, args: 3 });
  boardReqs[6]!.settle([]);
  mineReqs[6]!.settle([]);
  await backAll;

  // 5. Reopening from a training game resets to daily + standard + today + total.
  const reopen = loader.open('training', () => {});
  expect(boardReqs[7]).toMatchObject({ mode: 'standard', scenario: 'base', board: 'total', day: 20261106, args: 4 });
  boardReqs[7]!.settle([]);
  mineReqs[7]!.settle([]);
  await reopen;

  // 6. RankingDialog accepts seedDay and remote props and renders its opener and modal dialog.
  const dialogHtml = renderToStaticMarkup(
    <RankingDialog archive={archive} callsign="참새12" mode="combat" dailyScenarioId="base" seedDay={20261106} remote={true} scenarios={[BASE]} placements={PLACEMENTS} />,
  );
  expect(dialogHtml).toContain('<button type="button">랭킹</button>');
  expect(dialogHtml).toContain('<dialog aria-labelledby="ranking-title">');
});

const BOARD_FAILED = '서버에서 보드를 받아오지 못했습니다. 잠시 뒤 다시 열어 주세요.';
const MINE_FAILED = '서버에서 내 기록을 받아오지 못했습니다. 잠시 뒤 다시 열어 주세요.';
const BOARD_EMPTY = '아직 기록이 없습니다';
const MINE_EMPTY = '아직 내 기록이 없습니다';
const BOARD_HEAD = '# | 호출부호 | 종합 | 탄 | 초탄 오차 | 일자 |';
const MINE_HEAD = '일시 | 호출부호 | 모드 | 결과 | 시간 | 탄 | 초탄 오차 | 점수 | 상태 |';
const someRun = (callsign: string): StoredRun => {
  const g = oneMission();
  const sub = submissionOf(callsign, g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  return { ...sub, createdAt: '2026-11-06T03:00:00.000Z', ranked: true, dailyOk: true, unverifiedWhy: null, sent: 'yes' };
};

test('랭킹: 보드와 내 기록은 불러오는 중·빈 것·받지 못한 것을 따로 말한다 (#290)', () => {
  const view = (rows: RankingState['rows'], mine: RankingState['mine']) => {
    const el = <Ranking {...STANDARD_BASE} remote={true} board="total" rows={rows} mine={mine} callsign="참새12" onBoard={() => {}} placements={PLACEMENTS} />;
    const lines = text(el);
    const at = lines.findIndex((l) => l.startsWith('내 기록'));
    const status = [...renderToStaticMarkup(el).matchAll(/<p role="status">([^<]*)<\/p>/g)].map((m) => m[1]);
    return { board: lines.slice(5, at), mine: lines.slice(at + 1), status };
  };
  expect(view(null, null)).toEqual({ board: ['불러오는 중…'], mine: ['불러오는 중…'], status: ['불러오는 중…', '불러오는 중…'] });
  expect(view([], [])).toEqual({ board: [BOARD_HEAD, BOARD_EMPTY], mine: [MINE_HEAD, MINE_EMPTY], status: [] });
  expect(view('failed', 'failed')).toEqual({ board: [BOARD_FAILED], mine: [MINE_FAILED], status: [BOARD_FAILED, MINE_FAILED] });
  // A failed or loading board hides nothing of 내 기록.
  for (const rows of ['failed', null] as const) {
    const { mine } = view(rows, [someRun('참새12')]);
    expect(mine).toHaveLength(2);
    expect(mine[1]).toContain('참새12 |');
  }
});

test('랭킹: 보드와 내 기록은 따로 끝나고, 늦게 온 옛 실패는 화면을 바꾸지 않는다 (#290)', async () => {
  const deferred = <T,>() => {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((yes, no) => ((resolve = yes), (reject = no)));
    return { promise, resolve, reject };
  };
  const boards: ReturnType<typeof deferred<RankRow[]>>[] = [];
  const mines: ReturnType<typeof deferred<StoredRun[]>>[] = [];
  const archive: RecordArchive = {
    submit: () => Promise.reject(new Error('unused')),
    board: () => (boards.push(deferred()), boards.at(-1)!.promise),
    mine: () => (mines.push(deferred()), mines.at(-1)!.promise),
  };
  const loader = createRankingLoader(archive, 'base', 20261106);
  const now = () => ({ rows: loader.state!.rows, mine: loader.state!.mine });
  const settled = () => new Promise((r) => setTimeout(r));
  const runs = [someRun('참새12')];

  // 내 기록 shows while the board still loads; then the board fails and the rows stay.
  const first = loader.open('standard', () => {});
  mines[0]!.resolve(runs);
  await settled();
  expect(now()).toEqual({ rows: null, mine: runs });
  boards[0]!.reject(new Error('board'));
  await first;
  expect(now()).toEqual({ rows: 'failed', mine: runs });

  // A new pick loads the board again and keeps the list; a failed re-read does not take it away.
  const second = loader.pick({ board: 'time' });
  expect(now()).toEqual({ rows: null, mine: runs });
  mines[1]!.reject(new Error('mine'));
  await settled();
  expect(now()).toEqual({ rows: null, mine: runs });

  // An old failure while the newer read is loading, and another after it settled.
  const third = loader.pick({ board: 'rounds' });
  const fourth = loader.pick({ board: 'total' });
  boards[1]!.reject(new Error('old'));
  await second;
  expect(now()).toEqual({ rows: null, mine: runs });
  boards[3]!.resolve([]);
  mines[3]!.resolve(runs);
  await fourth;
  boards[2]!.reject(new Error('old'));
  mines[2]!.reject(new Error('old'));
  await third;
  expect(now()).toEqual({ rows: [], mine: runs });

  // Reopened, both fail; the next pick asks for both again from loading.
  const reopened = loader.open('standard', () => {});
  boards[4]!.reject(new Error('board'));
  mines[4]!.reject(new Error('mine'));
  await reopened;
  expect(now()).toEqual({ rows: 'failed', mine: 'failed' });
  const retry = loader.pick({ board: 'time' });
  expect(now()).toEqual({ rows: null, mine: null });
  boards[5]!.resolve([]);
  mines[5]!.resolve([]);
  await retry;
  expect(now()).toEqual({ rows: [], mine: [] });
});
