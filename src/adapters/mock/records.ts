// 기록 보관소 mock (demo lines 1457–1460, 1495–1503; PRD 10.2): this browser's runs plus fake rows, ranked by board.
import type { GameRecord } from '@sim';
import { headerOf, type Board, type RankRow, type RecordArchive, type ReplayHeader, type StoredRun } from '../index';
import { flag, isMission, isObject, isRecord, isWhy, oneOf } from '../runFormat';

const fake = (
  callsign: string,
  score: number,
  clearTick: number | null,
  roundsTotal: number,
  firstErrorAvg: number,
  reportAccuracyPct: number,
  missions: number,
  createdAt: string,
): RankRow => ({
  callsign,
  fake: true,
  createdAt,
  record: { score, cleared: clearTick !== null, clearTick, roundsTotal, firstErrorAvg, reportAccuracyPct, missions },
});

/** 가짜 순위 행: other players the mock board shows. B5: no reserved callsign (the demo's 송골매 is now 말똥가리). */
export const FAKE_RUNS: readonly RankRow[] = [
  fake('참매', 967, 35020, 56, 32, 81, 3, '2026-10-09T09:00:00.000Z'),
  fake('부엉이', 604, 25560, 105, 151, 51, 4, '2026-10-05T10:07:00.000Z'),
  fake('말똥가리', 834, null, 55, 31, 56, 5, '2026-10-11T11:14:00.000Z'),
  fake('황조롱이', 1075, 22960, 61, 85, 93, 6, '2026-10-21T12:21:00.000Z'),
  fake('두루미', 1000, 27560, 97, 40, 96, 3, '2026-10-11T13:28:00.000Z'),
  fake('백로', 823, 24880, 106, 111, 84, 4, '2026-10-13T14:35:00.000Z'),
  fake('까치', 830, 31140, 79, 67, 67, 5, '2026-10-09T15:42:00.000Z'),
  fake('제비', 667, 36040, 50, 147, 63, 6, '2026-10-06T16:49:00.000Z'),
  fake('물총새', 846, 29520, 101, 96, 96, 3, '2026-10-24T17:56:00.000Z'),
  fake('올빼미', 621, 33460, 95, 144, 74, 4, '2026-10-04T18:03:00.000Z'),
  fake('왜가리', 556, 36300, 93, 132, 61, 5, '2026-10-23T19:10:00.000Z'),
  fake('종다리', 648, 26840, 107, 122, 54, 6, '2026-10-26T20:17:00.000Z'),
];

/** Where the 가짜 순위 행 stand (#183 Q1): 표준 모드 of a 전장's 기본 시나리오. Their scores were written for those games;
 * 실전 boards and other scenarios' boards show this browser's runs only. A new 전장's 기본 시나리오 is added here. */
const FAKE_BOARDS: readonly string[] = ['base', 'base-mungyeong'];

const KEY = 'observer.runs';
const KEEP = 20; // runs kept in this browser, newest
const TOP = 20; // rows a board shows

type Row = RankRow['record'];
/** 보드: the sort key (smaller is better after `dir`) and who may be on it (demo BOARDS). */
const BOARDS: Record<Board, { key: (r: Row) => number; ok: (r: Row) => boolean }> = {
  total: { key: (r) => -r.score, ok: () => true },
  time: { key: (r) => r.clearTick!, ok: (r) => r.cleared },
  rounds: { key: (r) => r.roundsTotal, ok: (r) => r.cleared },
  accuracy: { key: (r) => r.firstErrorAvg!, ok: (r) => r.firstErrorAvg !== null && r.missions > 0 },
};

/** A run as stored: the kept shape, or a pre-M6 one (the whole 재생 자료, no status fields). */
type Stored = Omit<StoredRun, 'replay' | 'dailyOk' | 'unverifiedWhy' | 'sent'> &
  Partial<Pick<StoredRun, 'dailyOk' | 'unverifiedWhy' | 'sent'>> & { replay: ReplayHeader & { inputs?: unknown }; id?: unknown };
/** A kept run, with the id the real 기록 보관소 gives the rows it may resend; older rows have none. */
export type LocalRun = StoredRun & { id?: string };
/** Storage can be edited by hand: only an entry of a stored shape is a run. `isReplay` is the sim's 재생 자료 format
 * check (adapters take sim types only, so the assembly point passes it in); a header is checked with no inputs. */
const isRun = (r: unknown, isReplay: (x: unknown) => boolean): r is Stored =>
  isObject(r) &&
  typeof r.callsign === 'string' &&
  typeof r.createdAt === 'string' &&
  !Number.isNaN(Date.parse(r.createdAt)) &&
  flag(r.ranked) &&
  Array.isArray(r.missions) &&
  r.missions.every(isMission) &&
  isObject(r.replay) &&
  ('inputs' in r.replay ? isReplay(r.replay) : isReplay({ ...r.replay, inputs: [] })) &&
  isRecord(r.record) &&
  (r.dailyOk === undefined || flag(r.dailyOk)) &&
  (r.unverifiedWhy === undefined || isWhy(r.unverifiedWhy)) &&
  (r.sent === undefined || oneOf('yes', 'no', 'failed')(r.sent));
/** 랭킹 자격 (PRD 10.2, ADR 0021): 일일 시드 ended in 표준 or 실전, read off the record itself. */
const rankable = (r: GameRecord) => (r.mode === 'standard' || r.mode === 'combat') && r.seedKind === 'daily';
const byTime = (a: RankRow, z: RankRow) => (a.createdAt < z.createdAt ? -1 : a.createdAt > z.createdAt ? 1 : 0);
/** A stored run in the kept shape; a pre-M6 one gets the status a mock run has. */
const keptOf = (r: Stored): LocalRun => ({
  callsign: r.callsign,
  record: r.record,
  missions: r.missions,
  replay: headerOf(r.replay),
  createdAt: r.createdAt,
  ranked: r.ranked,
  dailyOk: r.dailyOk ?? r.record.seedKind === 'daily',
  unverifiedWhy: r.unverifiedWhy ?? null,
  sent: r.sent ?? 'no',
  ...(typeof r.id === 'string' ? { id: r.id } : {}),
});

/** This browser's kept runs under one key. load: oldest first, runs of a stored shape only, each in the kept shape.
 * save: the newest 20 (none empties the key); a full storage drops the oldest first; a run that does not fit alone throws. */
export function browserRuns(storage: Pick<Storage, 'getItem' | 'setItem'>, key: string, isReplay: (x: unknown) => boolean) {
  // Each run alone: one that fails or throws while checked is dropped without emptying the archive.
  const valid = (r: unknown): r is Stored => {
    try {
      return isRun(r, isReplay);
    } catch {
      return false;
    }
  };
  return {
    load(): LocalRun[] {
      try {
        const v: unknown = JSON.parse(storage.getItem(key) ?? '[]');
        return Array.isArray(v) ? v.filter(valid).map(keptOf) : [];
      } catch {
        return [];
      }
    },
    save(runs: LocalRun[]): void {
      const kept = runs.slice(-KEEP);
      if (kept.length === 0) return storage.setItem(key, '[]');
      for (let from = 0; from < kept.length; from++) {
        try {
          return storage.setItem(key, JSON.stringify(kept.slice(from)));
        } catch {
          // try again without the oldest
        }
      }
      throw new Error('기록을 저장할 공간이 없다');
    },
  };
}

export function mockArchive(storage: Pick<Storage, 'getItem' | 'setItem'>, isReplay: (x: unknown) => boolean): RecordArchive {
  const { load, save } = browserRuns(storage, KEY, isReplay);
  return {
    async submit(s) {
      const { record } = s;
      const run: StoredRun = {
        callsign: s.callsign,
        record,
        missions: s.missions,
        replay: headerOf(s.replay),
        createdAt: new Date().toISOString(), // the archive stamps the time
        ranked: rankable(record),
        dailyOk: record.seedKind === 'daily',
        unverifiedWhy: null,
        sent: 'no',
      };
      save([...load(), run]);
      return run;
    },
    async board(mode, scenario, b, day) {
      const { key, ok } = BOARDS[b];
      const mine = load()
        // Not the stored flag (storage can be edited); the mode from the 판 기록, the scenario from the 재생 자료 header.
        .filter((r) => rankable(r.record) && r.record.mode === mode && r.replay.scenario.id === scenario)
        .filter((r) => day === undefined || r.record.seed === day)
        .map((r): RankRow => ({ callsign: r.callsign, fake: false, createdAt: r.createdAt, record: r.record }));
      // Each callsign's best run (the earlier of a tie), then best first and, on a tie, the earlier run first.
      const best = new Map<string, RankRow>();
      const fakes = day === undefined && mode === 'standard' && FAKE_BOARDS.includes(scenario) ? FAKE_RUNS : [];
      for (const r of [...fakes, ...mine].filter((r) => ok(r.record)).sort(byTime)) {
        const held = best.get(r.callsign);
        if (!held || key(r.record) < key(held.record)) best.set(r.callsign, r);
      }
      return [...best.values()].sort((a, z) => key(a.record) - key(z.record) || byTime(a, z)).slice(0, TOP);
    },
    mine: async () => load().reverse(),
  };
}
