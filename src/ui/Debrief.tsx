// 사후강평 (demo lines 1354–1366, 1531–1550): drawn once the game has ended, from its state and its 판 기록.
import type { GameRecord, GridRef, ReadonlySimState, ReplayData } from '@sim';
import type { StoredRun } from '@adapters/index';
import type { Briefing } from '@content/placement';
import { TUTORIAL_HINTS, TUTORIAL_STEPS } from '@content/tutorial';
import { gridOf } from '@render/mapView';
import { clock } from './clock';
import { combatLine, missionRow, unitName, unitRow } from './debrief';
import type { LogLine } from './RadioLog';
import { RoundsRule } from './RoundsLog';
import { gridLabel } from './radio/readings';

const UNIT_HEAD = ['적 부대', '적정', '사상', '결과'];
const MISSION_HEAD = ['표적번호', '경고명령', '수정', '탄', '초탄 오차', '방향 오차', '협차', '보고', '실제', ''];
const MEN = 24; // per position
const COMPLETE_STEP = TUTORIAL_STEPS.find((step) => step.id === 'review-debrief')!;

export type DebriefSaved = StoredRun | 'pending' | 'failed' | 'tutorial';

export interface TutorialDebrief {
  status: 'complete' | 'incomplete';
  onRestart: () => void;
  onExit: () => void;
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <table>
      <thead>
        <tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

/** What 기록 보관소 made of the submission (demo recordHTML's note; #262 §3): the first that holds, in this order. */
function savedNote(saved: DebriefSaved, remote: boolean): string {
  if (saved === 'tutorial') return '튜토리얼 판은 기록·랭킹에 저장하지 않습니다.';
  if (saved === 'pending') return '저장 중…';
  if (saved === 'failed') return '이 브라우저에 기록을 저장하지 못했습니다.';
  if (saved.sent === 'failed') return '서버에 보내지 못했습니다 · 이 판은 이 브라우저에만 남았습니다.';
  if (remote && saved.sent === 'no') return '이 브라우저에만 저장했습니다 · 호출부호를 정하지 않아 서버에 보내지 않았습니다.';
  if (saved.ranked) return `저장했습니다 · ${saved.record.mode === 'combat' ? '실전' : '표준'} 모드 · 일일 시드: 랭킹 집계`;
  if (saved.record.mode === 'training') return '저장했습니다 · 훈련 모드를 썼으므로 랭킹에서는 제외';
  if (saved.record.seedKind === 'practice') return '저장했습니다 · 연습 시드: 랭킹에서는 제외';
  if (saved.unverifiedWhy) return '저장했습니다 · 검증되지 않아 랭킹에서는 제외';
  return '저장했습니다 · 오늘의 일일 판으로 인정되지 않아 랭킹에서는 제외';
}

/** Why the server did not verify the run, whatever the run's kind: a 훈련 판 still learns to reload. */
function whyNote(saved: DebriefSaved): string | null {
  if (typeof saved === 'string' || !saved.unverifiedWhy) return null;
  if (saved.unverifiedWhy === 'version') return '앱과 서버의 버전이 달라 이 판은 검증되지 않았습니다. 새로 고침하면 다음 판부터 검증됩니다.';
  return `서버가 다시 돌린 결과가 이 판과 달라 검증되지 않았습니다. (${saved.unverifiedWhy})`;
}

interface Props {
  state: ReadonlySimState;
  record: GameRecord;
  grid: GridRef;
  callsign: string;
  saved: DebriefSaved;
  replay?: ReplayData;
  briefing: Briefing; // the chosen 배치's 작전 준비 글: names the 접근로
  /** The real build (#262 §0): a run kept without a callsign was not sent. */
  remote?: boolean;
  /** Sends the just-ended game's submission again; absent once it is no longer in memory. */
  onResend?: () => void;
  /** A combat game's 무전 기록 and 레이저 한도: the 실전 한 줄 is counted from them. */
  lines?: readonly LogLine[];
  laserLimit?: number;
  gunCount?: number;
  /** 튜토리얼 강평 안내 및 액션 (#226, #230): present only for tutorial runs. */
  tutorial?: TutorialDebrief;
}

export function Debrief({ state: s, record: r, grid, callsign, saved, replay, briefing, remote = false, onResend, lines = [], laserLimit = 0, gunCount = 6, tutorial }: Props) {
  const combat = combatLine(s, lines, laserLimit);
  const why = whyNote(saved);
  const fired = s.missions.filter((m) => m.impacts.length + m.flights.length > 0);
  const where = s.platoons
    .map((p, pid) => `${unitName(s.platoons, pid)} ${p.route ? briefing.routes[p.route] : gridLabel(grid.letters, gridOf(grid, p))}`)
    .join(' · ');
  const positions = s.shelledUntil.map((_, pos) => `아군 ${pos + 1}소대 ${s.friendlies.filter((q) => q.pos === pos && q.alive).length}/${MEN}`);
  const avg = (x: number | null, unit: string) => (x === null ? '—' : `${x}${unit}`);
  const metrics: [string, string][] = [
    ['적 섬멸 시간', r.clearTick === null ? '미섬멸' : clock(r.clearTick)],
    ['사용 포탄', `${r.roundsTotal}발`],
    ['초탄 오차 평균', avg(r.firstErrorAvg, ' m')],
    ['방향 오차 평균', avg(r.directionErrorAvg, ' 밀')],
    ['아군 손실', `${r.friendlyLosses}명`],
    ['조기 격퇴', `${r.earlyDefeats}개 소대`],
    ['전과 보고 정확도', avg(r.reportAccuracyPct, '%')],
    ['부대당 탄', avg(r.roundsPerUnit, '')],
    ['격멸·제압', `${r.neutralized}/${r.combatUnits}`],
  ];
  return (
    <section aria-label="사후강평">
      <h2>사후강평</h2>
      {tutorial && (
        <div className="tutorial-debrief" data-status={tutorial.status}>
          <p className="tutorial-debrief-copy">
            <strong>{tutorial.status === 'complete' ? COMPLETE_STEP.title : '튜토리얼 미완료'}</strong>{' '}
            {tutorial.status === 'complete' ? COMPLETE_STEP.instruction : TUTORIAL_HINTS.incomplete}
          </p>
          <div className="tutorial-debrief-actions">
            <button type="button" className="tutorial-entry-primary" onClick={tutorial.onRestart}>
              다시 하기
            </button>
            <button type="button" onClick={tutorial.onExit}>
              튜토리얼 나가기
            </button>
          </div>
        </div>
      )}
      {r.observerLost && <p>관측반 전투 불능으로 임무 종료.</p>}
      <p>
        경과 {clock(r.ticks)} · 사용 탄 {r.roundsTotal}발 · 점수 {r.score} · 시드 {r.seedKind === 'daily' ? '일일' : '연습'} {r.seed}
      </p>
      <p>작전 개시를 기준으로 경과는 판 종료 시각, 적 섬멸 시간은 최초 섬멸 시각입니다. 임무끝을 송신해도 판은 계속될 수 있습니다.</p>
      <h3>적 부대</h3>
      <Table head={UNIT_HEAD} rows={s.platoons.map((_, pid) => unitRow(s.platoons, pid))} />
      <p>실제 배치: {where}</p>
      <h3>사격 임무</h3>
      {fired.length ? <Table head={MISSION_HEAD} rows={fired.map(missionRow)} /> : <p>사격 임무 없음</p>}
      <RoundsRule gunCount={gunCount} />
      {fired.length > 0 && (
        <p>
          협차는 거리 수정량이 매번 직전의 절반 이하(+1 m 허용)인지 평가합니다. 기준을 지키면 ✓, 한 번이라도 넘으면 ✗입니다.
          ✗여도 적을 섬멸하고 튜토리얼을 완료할 수 있습니다.
        </p>
      )}
      <p>
        {positions.length ? `${positions.join(' · ')} (손실 ${r.friendlyLosses}명)` : '아군 진지 없음'} · 관측소 이동 {r.postMoves}회 · 위험근접 미선언{' '}
        {r.dangerCloseMissed}회 · 아군 근접 탄착 {r.friendlyHits}회
      </p>
      {combat && <p>{combat}</p>}
      <h3>기록 — {callsign}</h3>
      <p>
        {savedNote(saved, remote)}
        {onResend && typeof saved !== 'string' && saved.sent === 'failed' && (
          <>
            {' '}
            <button type="button" onClick={onResend}>
              다시 보내기
            </button>
          </>
        )}
      </p>
      {why && <p>{why}</p>}
      <Table head={['항목', '값']} rows={metrics} />
      {saved !== 'tutorial' && (
        <details>
          <summary>전송 데이터 미리보기</summary>
          {/* The 재생 자료 as it is: 사람 검수 takes it out as a golden record. */}
          <pre role="group" aria-label="전송 데이터">{JSON.stringify(replay, null, 2)}</pre>
        </details>
      )}
    </section>
  );
}
