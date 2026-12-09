// 보드 사례 표 (#252 §3): one rule written twice, as the mock archive's BOARDS and as SQL `board_rows`; both run these rows.
import type { GameRecord } from '@sim';
import type { Board, RankedMode } from '@adapters/index';

/** One kept run. `who` is the player and their callsign; the defaults are a verified daily 표준 run on `apc-mungyeong`
 * (a board without 가짜 순위 행), seed 20261106, 2000 points, cleared at tick 20000 with 30 rounds and a 20 m 초탄 오차. */
export interface CaseRun {
  who: string;
  at: string;
  record?: Partial<GameRecord>;
  scenario?: string;
  verified?: boolean;
  dailyOk?: boolean;
}
export interface BoardCase {
  name: string;
  runs: CaseRun[];
  /** After the runs: a player takes a new callsign. */
  rename?: { from: string; to: string };
  ask: { mode: RankedMode; scenario: string; board: Board; day?: number };
  /** `who`, best first. */
  want: string[];
  /** Needs verified, dailyOk or a rename: the mock sees only the front half of 랭킹 자격. */
  serverOnly?: true;
}

const SCENARIO = 'apc-mungyeong';
const DAY = 20261106;
const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 0, minute)).toISOString();
const ask = (board: Board, more: Partial<BoardCase['ask']> = {}): BoardCase['ask'] => ({ mode: 'standard', scenario: SCENARIO, board, ...more });
const UNCLEARED = { cleared: false, clearTick: null } as const;
const dayRuns: CaseRun[] = [
  { who: '알파', at: at(1), record: { seed: DAY - 1, score: 3000 } },
  { who: '브라보', at: at(2), record: { seed: DAY, score: 2000 } },
  { who: '찰리', at: at(3), record: { seed: DAY + 1, score: 2500 } },
  { who: '알파', at: at(4), record: { seed: DAY, score: 1000 } },
];
const crowd = Array.from({ length: 21 }, (_, i): CaseRun => ({ who: `대원${String(i + 1).padStart(2, '0')}`, at: at(i), record: { score: 3000 - i * 10 } }));

export const BOARD_CASES: readonly BoardCase[] = [
  {
    name: '종합: 점수 큰 순, 섬멸하지 못한 판도 선다',
    runs: [
      { who: '알파', at: at(1), record: { score: 1000 } },
      { who: '브라보', at: at(2), record: { score: 3000 } },
      { who: '찰리', at: at(3), record: { score: 2500, ...UNCLEARED } },
      { who: '델타', at: at(4), record: { score: 2000 } },
    ],
    ask: ask('total'),
    want: ['브라보', '찰리', '델타', '알파'],
  },
  {
    name: '섬멸 시간: 작은 순, 섬멸한 판만',
    runs: [
      { who: '알파', at: at(1), record: { clearTick: 20000 } },
      { who: '브라보', at: at(2), record: { clearTick: 15000 } },
      { who: '찰리', at: at(3), record: UNCLEARED },
      { who: '델타', at: at(4), record: { clearTick: 25000 } },
    ],
    ask: ask('time'),
    want: ['브라보', '알파', '델타'],
  },
  {
    name: '사용 탄: 적은 순, 섬멸한 판만',
    runs: [
      { who: '알파', at: at(1), record: { roundsTotal: 30 } },
      { who: '브라보', at: at(2), record: { roundsTotal: 50 } },
      { who: '찰리', at: at(3), record: { roundsTotal: 10, ...UNCLEARED } },
    ],
    ask: ask('rounds'),
    want: ['알파', '브라보'],
  },
  {
    name: '정확도: 초탄 오차 작은 순, 값이 있고 사격한 임무가 있는 판만',
    runs: [
      { who: '알파', at: at(1), record: { firstErrorAvg: 30 } },
      { who: '브라보', at: at(2), record: { firstErrorAvg: null, missions: 1 } },
      { who: '찰리', at: at(3), record: { firstErrorAvg: 5, missions: 0 } },
      { who: '델타', at: at(4), record: { firstErrorAvg: 10 } },
      { who: '에코', at: at(5), record: { firstErrorAvg: 20, ...UNCLEARED } },
    ],
    ask: ask('accuracy'),
    want: ['델타', '에코', '알파'],
  },
  {
    name: '사람마다 최고 한 판(종합)',
    runs: [
      { who: '알파', at: at(1), record: { score: 1000 } },
      { who: '브라보', at: at(2), record: { score: 2000 } },
      { who: '알파', at: at(3), record: { score: 2500 } },
    ],
    ask: ask('total'),
    want: ['알파', '브라보'],
  },
  {
    name: '사람마다 최고 한 판은 보드마다 따로 고른다(섬멸 시간)',
    runs: [
      { who: '알파', at: at(1), record: { score: 3000, clearTick: 30000 } },
      { who: '알파', at: at(2), record: { score: 1000, clearTick: 10000 } },
      { who: '브라보', at: at(3), record: { clearTick: 20000 } },
    ],
    ask: ask('time'),
    want: ['알파', '브라보'],
  },
  {
    name: '동점은 먼저 낸 기록이 위',
    runs: [
      { who: '알파', at: at(5) },
      { who: '브라보', at: at(3) },
      { who: '찰리', at: at(4) },
    ],
    ask: ask('total'),
    want: ['브라보', '찰리', '알파'],
  },
  {
    name: '같은 시각의 동점은 먼저 들어온 기록이 위',
    runs: [
      { who: '찰리', at: at(1) },
      { who: '알파', at: at(1) },
      { who: '브라보', at: at(1) },
    ],
    ask: ask('total'),
    want: ['찰리', '알파', '브라보'],
  },
  { name: '일일 보드: 그날 시드의 판만, 사람마다 그날의 최고', runs: dayRuns, ask: ask('total', { day: DAY }), want: ['브라보', '알파'] },
  { name: '전체 기간 보드: 사람마다 모든 날의 최고', runs: dayRuns, ask: ask('total'), want: ['알파', '찰리', '브라보'] },
  {
    name: '다른 모드·다른 시나리오의 판은 서지 않는다',
    runs: [
      { who: '알파', at: at(1), record: { score: 1000 } },
      { who: '브라보', at: at(2), record: { mode: 'combat', score: 3000 } },
      { who: '찰리', at: at(3), record: { score: 3000 }, scenario: 'base-mungyeong' },
    ],
    ask: ask('total'),
    want: ['알파'],
  },
  {
    name: '실전 보드',
    runs: [
      { who: '알파', at: at(1), record: { mode: 'combat', score: 1500 }, scenario: 'base' },
      { who: '브라보', at: at(2), record: { score: 3000 }, scenario: 'base' },
      { who: '찰리', at: at(3), record: { mode: 'combat', score: 2000 } },
    ],
    ask: ask('total', { mode: 'combat', scenario: 'base' }),
    want: ['알파'],
  },
  {
    name: '훈련 판과 연습 시드의 판은 서지 않는다',
    runs: [
      { who: '알파', at: at(1), record: { mode: 'training', score: 9000 } },
      { who: '브라보', at: at(2), record: { seedKind: 'practice', score: 9000 } },
      { who: '찰리', at: at(3), record: { score: 1000 } },
    ],
    ask: ask('total'),
    want: ['찰리'],
  },
  { name: '한 보드는 위에서 20줄', runs: crowd, ask: ask('total'), want: crowd.slice(0, 20).map((r) => r.who) },
  {
    name: '미검증 판은 서지 않는다',
    runs: [
      { who: '알파', at: at(1), record: { score: 3000 }, verified: false },
      { who: '브라보', at: at(2) },
    ],
    ask: ask('total'),
    want: ['브라보'],
    serverOnly: true,
  },
  {
    name: '일일 판정에 떨어진 판은 서지 않는다',
    runs: [
      { who: '알파', at: at(1), record: { score: 3000 }, dailyOk: false },
      { who: '브라보', at: at(2) },
    ],
    ask: ask('total'),
    want: ['브라보'],
    serverOnly: true,
  },
  {
    name: '호출부호를 바꾼 사람은 지금 이름으로 한 번 선다',
    runs: [
      { who: '알파', at: at(1), record: { score: 3000 } },
      { who: '브라보', at: at(2) },
      { who: '알파', at: at(3), record: { score: 1000 } },
    ],
    rename: { from: '알파', to: '오메가' },
    ask: ask('total'),
    want: ['오메가', '브라보'],
    serverOnly: true,
  },
];
