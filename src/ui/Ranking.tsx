// 랭킹 창 (demo lines 1496–1530, PRD 10.2): four boards and 내 기록, in the browser's own modal dialog.
// Every stored string goes in as React text, so markup in a callsign shows as characters.
import { useRef, useState } from 'react';
import type { Mode } from '@sim';
import type { Board, RankedMode, RankRow, RecordArchive, StoredRun } from '@adapters/index';
import { GUNS } from '@content/guns';
import { clock } from './clock';

const BOARDS: { board: Board; name: string; value: (r: RankRow['record']) => string }[] = [
  { board: 'total', name: '종합', value: (r) => `${r.score}점` },
  { board: 'time', name: '섬멸 시간', value: (r) => (r.clearTick === null ? '—' : clock(r.clearTick)) },
  { board: 'rounds', name: '사용 탄', value: (r) => `${r.roundsTotal}발` },
  {
    board: 'accuracy',
    name: '정확도',
    value: (r) => `${r.firstErrorAvg} m${r.reportAccuracyPct === null ? '' : ` · 보고 ${r.reportAccuracyPct}%`}`,
  },
];
const error = (m: number | null) => (m === null ? '—' : `${m} m`);
/** What the 모드 cell reads of a 배치: its scenario id, its 전장 and its name. */
type Named = { scenario: { id: string }; terrain: { id: string }; briefing: { name: string } };
/** 내 기록's 모드 cell: the 기록 종류, then only what is not the default (ADR 0021). Ids not in the lists are written as they are. */
function modeOf(r: StoredRun, placements: readonly Named[]): string {
  const { mode, seedKind } = r.record;
  const cell = [mode === 'training' ? '훈련' : seedKind === 'practice' ? '연습' : mode === 'combat' ? '실전' : '표준'];
  if (mode === 'combat' && seedKind === 'practice') cell.push('실전');
  const laid = placements.find((p) => p.scenario.id === r.replay.scenario.id);
  if (!laid) cell.push(r.replay.scenario.id);
  else if (placements.find((p) => p.terrain.id === laid.terrain.id) !== laid) cell.push(laid.briefing.name);
  if (r.replay.guns.id !== GUNS[0]!.profile.id) cell.push(GUNS.find((g) => g.profile.id === r.replay.guns.id)?.name ?? r.replay.guns.id);
  return cell.join(' · ');
}
const resultOf = (r: StoredRun) => (r.record.cleared ? '섬멸' : r.record.observerLost ? '관측반 손실' : '미완');
export type Period = 'daily' | 'all';
const PERIODS: { period: Period; name: string }[] = [
  { period: 'daily', name: '일일' },
  { period: 'all', name: '전체 기간' },
];
const MODES: { mode: RankedMode; name: string }[] = [
  { mode: 'standard', name: '표준' },
  { mode: 'combat', name: '실전' },
];
const MINE_SHOWN = 10;
const LOADING = '불러오는 중…';
const failed = (what: string) => `서버에서 ${what} 받아오지 못했습니다. 잠시 뒤 다시 열어 주세요.`;
/** A stored UTC ISO time as an ISO string in Korea time (UTC+9, no daylight saving), to be sliced for display. */
const kst = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString();
/** MM-DD from a YYYYMMDD seed date. */
const dayText = (day: number) => `${String(Math.trunc(day / 100) % 100).padStart(2, '0')}-${String(day % 100).padStart(2, '0')}`;

/** 내 기록's last cell: the first that applies (#262 §2). */
export function statusOf(r: StoredRun, remote: boolean): string {
  if (r.sent === 'failed') return '못 보냄';
  if (remote && r.sent === 'no') return '보내지 않음';
  if (r.unverifiedWhy !== null) return `검증 안 됨(${r.unverifiedWhy})`;
  if (r.ranked) return '랭킹 집계';
  if (r.record.seedKind === 'daily' && (r.record.mode === 'standard' || r.record.mode === 'combat') && !r.dailyOk) return '일일 제외';
  return '—';
}

/** The board the dialog opens on: 실전 when the game is 실전, otherwise 표준. */
export const firstMode = (m: Mode): RankedMode => (m === 'combat' ? 'combat' : 'standard');

interface Props {
  period: Period;
  onPeriod: (p: Period) => void;
  day: number;
  remote: boolean;
  board: Board;
  rows: readonly RankRow[] | 'failed' | null; // null: loading
  mine: readonly StoredRun[] | 'failed' | null;
  callsign: string;
  onBoard: (b: Board) => void;
  placements: readonly Named[]; // 배치 목록: names the 배치 in 내 기록
  mode: RankedMode;
  onMode: (m: RankedMode) => void;
  scenario: string;
  scenarios: readonly Named[]; // today's 일일 후보 on this 전장: buttons only when there are two or more
  onScenario: (id: string) => void;
}

/** The dialog's content: the chosen board, its tabs and this browser's runs. */
export function Ranking({ period, onPeriod, day, remote, board, rows, mine, callsign, onBoard, placements, mode, onMode, scenario, scenarios, onScenario }: Props) {
  const shown = BOARDS.find((b) => b.board === board)!;
  const modeName = MODES.find((m) => m.mode === mode)!.name;
  const scope = period === 'daily' ? `${modeName} 모드 · ${dayText(day)} 일일 시드 기록만 집계` : `${modeName} 모드·일일 시드 기록만 집계`;
  return (
    <>
      <h2 id="ranking-title">랭킹</h2>
      <p>
        {scope} · 호출부호당 최고 기록 1개{Array.isArray(rows) && rows.some((r) => r.fake) && ' · 목업 표시는 가상의 예시 데이터입니다.'}
      </p>
      <div>
        {PERIODS.map((p) => (
          <button key={p.period} type="button" aria-pressed={p.period === period} onClick={() => onPeriod(p.period)}>
            {p.name}
          </button>
        ))}
      </div>
      <div>
        {MODES.map((m) => (
          <button key={m.mode} type="button" aria-pressed={m.mode === mode} onClick={() => onMode(m.mode)}>
            {m.name}
          </button>
        ))}
      </div>
      {period === 'all' && scenarios.length > 1 && (
        <div>
          {scenarios.map((p) => (
            <button key={p.scenario.id} type="button" aria-pressed={p.scenario.id === scenario} onClick={() => onScenario(p.scenario.id)}>
              {p.briefing.name}
            </button>
          ))}
        </div>
      )}
      <div>
        {BOARDS.map((b) => (
          <button key={b.board} type="button" aria-pressed={b.board === board} onClick={() => onBoard(b.board)}>
            {b.name}
          </button>
        ))}
      </div>
      {rows === null || rows === 'failed' ? (
        <p role="status">{rows === null ? LOADING : failed('보드를')}</p>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                {['#', '호출부호', shown.name, '탄', '초탄 오차', '일자'].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.callsign}-${r.createdAt}`} aria-current={!r.fake && r.callsign === callsign ? 'true' : undefined}>
                  <td>{i + 1}</td>
                  <td>
                    {r.callsign}
                    {r.fake && <small> 목업</small>}
                  </td>
                  <td>{shown.value(r.record)}</td>
                  <td>{r.record.roundsTotal}</td>
                  <td>{error(r.record.firstErrorAvg)}</td>
                  <td>{kst(r.createdAt).slice(5, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p>아직 기록이 없습니다</p>}
        </>
      )}
      {board !== 'total' && <p>섬멸 시간·사용 탄은 모든 전투부대를 격멸·제압하고 관측반이 살아남은 기록만 오릅니다. 정확도 = 사격 임무별 초탄 오차 평균 (작을수록 좋음).</p>}
      <h3>
        {remote
          ? '내 기록 (최근 10개 · 못 보낸 판은 이 브라우저에만 있음 · 훈련 모드와 연습 시드는 랭킹 제외)'
          : '내 기록 (이 브라우저에 저장됨 · 훈련 모드와 연습 시드는 랭킹 제외)'}
      </h3>
      {mine === null || mine === 'failed' ? (
        <p role="status">{mine === null ? LOADING : failed('내 기록을')}</p>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                {['일시', '호출부호', '모드', '결과', '시간', '탄', '초탄 오차', '점수', '상태'].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {mine.slice(0, MINE_SHOWN).map((r, i) => (
                <tr key={`${r.createdAt}-${i}`}>
                  <td>{kst(r.createdAt).slice(5, 16).replace('T', ' ')}</td>
                  <td>{r.callsign}</td>
                  <td>{modeOf(r, placements)}</td>
                  <td>{resultOf(r)}</td>
                  <td>{r.record.clearTick === null ? '—' : clock(r.record.clearTick)}</td>
                  <td>{r.record.roundsTotal}</td>
                  <td>{r.record.firstErrorAvg ?? '—'}</td>
                  <td>{r.record.score}</td>
                  <td>{statusOf(r, remote)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!mine.length && <p>아직 내 기록이 없습니다</p>}
        </>
      )}
    </>
  );
}

export type RankingPick = { period: Period; mode: RankedMode; scenario: string; board: Board };
export type RankingState = RankingPick & { rows: RankRow[] | 'failed' | null; mine: StoredRun[] | 'failed' | null };

/** Asks for one board and 내 기록 together and shows each as it settles, discarding any answer or failure overtaken by a
 * newer selection. */
export function createRankingLoader(
  archive: RecordArchive,
  dailyScenarioId: string,
  seedDay: number,
  onChange: (state: RankingState) => void = () => {},
) {
  let req = 0;
  let state: RankingState | null = null;
  const set = (next: RankingState) => {
    state = next;
    onChange(next);
  };
  const load = (p: RankingPick, fresh = false): Promise<void> => {
    const id = ++req;
    set({ ...p, rows: null, mine: !fresh && Array.isArray(state?.mine) ? state.mine : null });
    const board = p.period === 'daily' ? archive.board(p.mode, dailyScenarioId, p.board, seedDay) : archive.board(p.mode, p.scenario, p.board);
    const mine = archive.mine();
    const answer = (patch: Partial<RankingState>) => {
      if (id === req) set({ ...state!, ...patch });
    };
    return Promise.all([
      board.then(
        (rows) => answer({ rows }),
        () => answer({ rows: 'failed' }),
      ),
      // A failed re-read keeps the list already read.
      mine.then(
        (runs) => answer({ mine: runs }),
        () => answer({ mine: Array.isArray(state!.mine) ? state!.mine : 'failed' }),
      ),
    ]).then(() => {});
  };
  return {
    get state() {
      return state;
    },
    open(mode: Mode, showModal: () => void): Promise<void> {
      showModal();
      return load({ period: 'daily', mode: firstMode(mode), scenario: dailyScenarioId, board: 'total' }, true);
    },
    pick(patch: Partial<RankingPick>): Promise<void> {
      if (!state) return Promise.resolve();
      const { period, mode, scenario, board } = state;
      return load({ period, mode, scenario, board, ...patch });
    },
  };
}

/** The 랭킹 button and its modal dialog; opens at once with 불러오는 중…, then loads 일일, the game's mode
 * (`firstMode`), today's 일일 시나리오 and 종합 from 기록 보관소. */
export function RankingDialog(props: {
  archive: RecordArchive;
  callsign: string;
  mode: Mode; // the game's
  dailyScenarioId: string; // today's 일일 시나리오 id
  seedDay: number; // the page's 일일 시드 (YYYYMMDD)
  remote: boolean;
  scenarios: readonly Named[]; // today's 일일 후보
  placements: readonly Named[];
}) {
  const { archive, callsign, dailyScenarioId, seedDay, remote } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState<RankingState | null>(null);
  const [loader] = useState(() => createRankingLoader(archive, dailyScenarioId, seedDay, setShown));
  return (
    <>
      <button type="button" onClick={() => void loader.open(props.mode, () => dialog.current?.showModal())}>
        랭킹
      </button>
      <dialog ref={dialog} aria-labelledby="ranking-title">
        {shown && (
          <Ranking
            period={shown.period}
            mode={shown.mode}
            scenario={shown.scenario}
            board={shown.board}
            day={seedDay}
            remote={remote}
            rows={shown.rows}
            mine={shown.mine}
            callsign={callsign}
            placements={props.placements}
            scenarios={props.scenarios}
            onPeriod={(period) => void loader.pick({ period })}
            onBoard={(board) => void loader.pick({ board })}
            onMode={(mode) => void loader.pick({ mode })}
            onScenario={(scenario) => void loader.pick({ scenario })}
          />
        )}
        <form method="dialog">
          <button>닫기</button>
        </form>
      </dialog>
    </>
  );
}
