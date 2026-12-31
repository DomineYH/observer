import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { createSim, replay, underCanopy, validateReplay, type ReplayData, type Sim } from '@sim';
import type { StoredRun } from '@adapters/index';
import { replayOf, submissionOf } from '@app/records';
import { INF_RECON, FFE5, playOut } from '../../tests/acceptance/end';
import { CALL_ADJUST, corr, EOM, started, untilTaken } from '../../tests/acceptance/mission';
import { aimedAt, untilLanded } from '../../tests/acceptance/strike';
import { NO_ENEMY, oneMission } from '../../tests/acceptance/session';
import { init } from '../../tests/acceptance/init';
import { flatTerrain } from '../../tests/acceptance/terrain';
import { BASE } from '@content/scenarios/base';
import { landOf } from '../../tests/golden/land';
import { SCRIPTS } from '../../tests/golden/scripts';
import { clock } from './clock';
import { Debrief } from './Debrief';
import { bracket, combatLine } from './debrief';
import { postNote } from './post';
import type { LogLine } from './RadioLog';
import { HeadBand } from './HeadBand';

/** The markup as text: a line per row or heading, cells split by ' | '. */
const text = (el: ReactElement) =>
  renderToStaticMarkup(el)
    .replace(/<\/t[dh]>/g, ' | ')
    .replace(/<\/(tr|h2|h3|p|div)>/g, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&#x27;/g, "'")
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
/** The debrief as the app draws it: no saved run yet, the 재생 자료 of a game played without the session. */
const view = (sim: Sim, saved: StoredRun | 'pending' | 'failed' = 'pending', data: ReplayData = replayOf(init(0), [], sim.state.tick), remote = false) => (
  <Debrief state={sim.state} record={sim.record()} grid={flatTerrain().grid} callsign="참새12" saved={saved} replay={data} briefing={BASE.briefing} remote={remote} />
);
const debrief = (sim: Sim) => text(view(sim));
const ENTITIES: Record<string, string> = { '&quot;': '"', '&#x27;': "'", '&lt;': '<', '&gt;': '>', '&amp;': '&' };
const mils = (p: { x: number; y: number }) => (Math.round((Math.atan2(p.x - 320, p.y - 320) * 3200) / Math.PI) + 6400) % 6400;

test('F-13: 사후강평 화면', () => {
  // INF_RECON's platoon: one adjusting round 100 m off, 좌로 100 with 방향 and 효력사, reported as it is; the game ends.
  const sim = aimedAt(INF_RECON, 2, 0, CALL_ADJUST, FFE5, { x: 100, y: 0 });
  untilLanded(sim);
  untilTaken(sim, corr(mils(sim.state.platoons[0]!), 'left', 100, 'add', 0, 'ffe'));
  untilTaken(sim, EOM('neutralized'), 3000); // at the 효과 관측's first tick: the game ends 8 s after it opens
  playOut(sim);
  const p = sim.state.platoons[0]!;
  const cas = Math.round((100 * p.members.filter((m) => !m.alive).length) / p.members.length);
  expect(sim.state.phase).toBe('ended');
  expect(p.state).toBe('broken'); // seed 2: 30–60 % down
  const m = sim.state.missions[0]!;
  const r = sim.record();
  const lines = debrief(sim);
  expect(lines[0]).toBe('사후강평');
  expect(lines).toContain(`경과 ${clock(sim.state.tick)} · 사용 탄 ${r.roundsTotal}발 · 점수 ${sim.state.score} · 시드 일일 2`);
  expect(r.clearTick).toBeLessThan(r.ticks);
  expect(lines).toContainEqual(expect.stringContaining('경과는 판 종료 시각, 적 섬멸 시간은 최초 섬멸 시각입니다. 임무끝을 송신해도 판은 계속될 수 있습니다.'));
  // 적 부대: what was found of each, its losses and its fate; and where the enemy really came.
  expect(lines).toContain('적 부대 | 적정 | 사상 | 결과 |');
  expect(lines).toContain(`적 1소대 | 미탐지 | ${cas}% | 무력화 · 조기 |`);
  expect(lines).toContain('적 정찰조 | 미탐지 | 0% | 공격 계속 |');
  expect(lines).toContain('실제 배치: 적 1소대 중앙 접근로 · 적 정찰조 서측 접근로');
  // 사격 임무: one row a mission that fired.
  expect(lines).toContain('표적번호 | 경고명령 | 수정 | 탄 | 초탄 오차 | 방향 오차 | 협차 | 보고 | 실제 |  |');
  expect(lines).toContain(`AB1001 | 조정 | 1 | ${r.roundsTotal} | ${m.firstError} m | ${m.directionError} 밀 | — | 무력화 | 무력화 (${cas}%) | 일치 |`);
  const notes = lines.join('\n');
  expect(notes).toContain('포대 6문 합산');
  expect(notes).toContain('요청 발수와 다르면 사격지휘통보에서 확정한 발수');
  expect(notes).toContain('조정 1발 + 6문 × 3발 × 5회 = 91발');
  expect(notes).toContain('협차는 거리 수정량이 매번 직전의 절반 이하(+1 m 허용)인지 평가합니다.');
  expect(notes).toContain('기준을 지키면 ✓, 한 번이라도 넘으면 ✗입니다. ✗여도 적을 섬멸하고 튜토리얼을 완료할 수 있습니다.');
  expect(lines).toContain('아군 진지 없음 · 관측소 이동 0회 · 위험근접 미선언 0회 · 아군 근접 탄착 0회');
  // 기록
  expect(lines).toContain(`적 섬멸 시간 | ${clock(r.clearTick!)} |`);
  expect(lines).toContain(`사용 포탄 | ${r.roundsTotal}발 |`);
  expect(lines).toContain(`초탄 오차 평균 | ${m.firstError} m |`);
  expect(lines).toContain(`방향 오차 평균 | ${m.directionError} 밀 |`);
  expect(lines).toContain('아군 손실 | 0명 |');
  expect(lines).toContain('조기 격퇴 | 1개 소대 |');
  expect(lines).toContain('전과 보고 정확도 | 100% |');
  expect(lines).toContain(`부대당 탄 | ${r.roundsTotal} |`);
  expect(lines).toContain('격멸·제압 | 1/1 |');
  expect(lines.join('\n')).not.toContain('관측반 전투 불능');
});

test('F-13: 사후강평 화면 — 사격 없이 시간 한도까지', () => {
  // The base scenario's positions with no enemy: the game runs to the 40분 한도 and nobody fires.
  const sim = started();
  while (sim.state.phase === 'live') sim.step([]);
  const lines = debrief(sim);
  expect(lines).toContain(`경과 40:00 · 사용 탄 0발 · 점수 ${sim.state.score} · 시드 일일 7`);
  expect(lines).toContain('사격 임무 없음');
  expect(lines).toContain('아군 1소대 24/24 · 아군 2소대 24/24 · 아군 3소대 24/24 (손실 0명) · 관측소 이동 0회 · 위험근접 미선언 0회 · 아군 근접 탄착 0회');
  expect(lines).toContain('적 섬멸 시간 | 미섬멸 |');
  expect(lines).toContain('초탄 오차 평균 | — |');
  expect(lines).toContain('전과 보고 정확도 | — |');
  expect(lines).toContain('부대당 탄 | — |');
  expect(lines).toContain('격멸·제압 | 0/0 |');
}, 30000);

test('F-13: 머리띠의 경과·점수·사용 탄', () => {
  const band = (sim: Sim) =>
    text(
      <HeadBand tick={sim.state.tick} score={sim.state.score} rounds={sim.record().roundsTotal} mode="standard" speed={1} paused={false} phase={sim.state.phase} onSpeed={() => {}} onPause={() => {}} />,
    );
  const sim = aimedAt(INF_RECON, 2, 0, CALL_ADJUST, FFE5, { x: 100, y: 0 });
  expect(band(sim)).toEqual([`OBSERVER 포병 관측·목업경과 ${clock(sim.state.tick)}점수 0사용 탄 0발일시정지표준×1메뉴`]);
  untilLanded(sim);
  expect(band(sim)).toEqual([`OBSERVER 포병 관측·목업경과 ${clock(sim.state.tick)}점수 ${sim.state.score}사용 탄 1발일시정지표준×1메뉴`]);
});

test('F-13: 사후강평 화면 — 협차 준수', () => {
  // Each 사거리 수정 at most half the one before (+1 m): the bracket was kept (demo brk).
  expect(bracket([400, 200, 100, 50])).toBe('400→200→100→50 ✓');
  expect(bracket([400, 201])).toBe('400→201 ✓');
  expect(bracket([400, 202])).toBe('400→202 ✗');
  expect(bracket([200, 100, 100])).toBe('200→100→100 ✗');
  expect(bracket([200])).toBe('200');
  expect(bracket([])).toBe('—');
});

test('F-31: 미리보기는 재생 자료 형식 그대로', () => {
  // A game through the session to the 40분 한도, with one mission and the ignored presses on the way.
  const at = { ...init(20261106), scenario: NO_ENEMY };
  const g = oneMission(at);
  while (g.sim.state.phase === 'live') g.step();
  const data = replayOf(at, g.session.log, g.sim.state.tick);
  const html = renderToStaticMarkup(view(g.sim, 'pending', data));
  expect(html).toMatch(/<details><summary>전송 데이터 미리보기<\/summary><pre role="group" aria-label="전송 데이터">/);
  const shown = html.match(/<pre role="group" aria-label="전송 데이터">([^<]*)<\/pre>/)![1]!.replace(/&(quot|#x27|lt|gt|amp);/g, (e) => ENTITIES[e]!);
  const parsed: unknown = JSON.parse(shown);
  const checked = validateReplay(parsed);
  expect(checked.ok).toBe(true);
  expect(parsed).toEqual(data); // the replay data itself, no wrapper
  const again = replay(checked.ok ? checked.data : data, at.terrain, at.scenario, at.guns);
  expect(again.ignored).toBe(0);
  expect(again.record).toEqual(g.sim.record());
  expect(again.record.missions).toBe(1);
}, 30000);

test('F-30: 랭킹 자격 — 사후강평의 저장 알림', () => {
  const g = oneMission();
  const stored = (over: Partial<StoredRun['record']>, ranked: boolean): StoredRun => {
    const s = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
    const record = { ...s.record, ...over };
    return { ...s, record, createdAt: '2026-11-07T00:00:00.000Z', ranked, dailyOk: record.seedKind === 'daily', unverifiedWhy: null, sent: 'no' };
  };
  const said = (saved: StoredRun | 'pending' | 'failed') => text(view(g.sim, saved));
  expect(said('pending')).toContain('기록 — 참새12');
  expect(said('pending')).toContain('저장 중…');
  expect(said(stored({}, true))).toContain('저장했습니다 · 표준 모드 · 일일 시드: 랭킹 집계');
  expect(said(stored({ mode: 'training' }, false))).toContain('저장했습니다 · 훈련 모드를 썼으므로 랭킹에서는 제외');
  expect(said(stored({ seedKind: 'practice' }, false))).toContain('저장했습니다 · 연습 시드: 랭킹에서는 제외');
  expect(said('failed')).toContain('이 브라우저에 기록을 저장하지 못했습니다.');
});

test('랭킹: 저장 알림 — 실전', () => {
  const g = oneMission();
  const s = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  const said = (seedKind: 'daily' | 'practice', ranked: boolean) =>
    text(view(g.sim, { ...s, record: { ...s.record, mode: 'combat', seedKind }, createdAt: '2026-11-07T00:00:00.000Z', ranked, dailyOk: seedKind === 'daily', unverifiedWhy: null, sent: 'no' }));
  expect(said('daily', true)).toContain('저장했습니다 · 실전 모드 · 일일 시드: 랭킹 집계');
  expect(said('practice', false)).toContain('저장했습니다 · 연습 시드: 랭킹에서는 제외');
});

test('사후강평의 저장 줄: 제출 상태·일일 판정·검증 (#262 §3), 표의 순서대로 처음 맞는 문장', () => {
  const g = oneMission();
  const s = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  const kept = { ...s, createdAt: '2026-11-07T00:00:00.000Z', ranked: false, dailyOk: true, unverifiedWhy: null, sent: 'yes' } satisfies StoredRun;
  const run = (over: Partial<StoredRun>, record: Partial<StoredRun['record']> = {}): StoredRun => ({ ...kept, ...over, record: { ...kept.record, ...record } });
  const note = (saved: StoredRun, remote = false) => text(view(g.sim, saved, undefined, remote));
  const FAILED = '서버에 보내지 못했습니다 · 이 판은 이 브라우저에만 남았습니다.';
  const NOT_SENT = '이 브라우저에만 저장했습니다 · 호출부호를 정하지 않아 서버에 보내지 않았습니다.';
  const UNVERIFIED = '저장했습니다 · 검증되지 않아 랭킹에서는 제외';
  const NOT_DAILY = '저장했습니다 · 오늘의 일일 판으로 인정되지 않아 랭킹에서는 제외';
  // 못 보냄 comes before everything a kept run says, also before 랭킹 집계 and on the mock.
  expect(note(run({ sent: 'failed', ranked: true }))).toContain(FAILED);
  expect(note(run({ sent: 'failed', unverifiedWhy: 'version' }), true)).toContain(FAILED);
  // 보내지 않음 only on the real build: the mock never sends, and keeps its sentences.
  expect(note(run({ sent: 'no', ranked: true }), true)).toContain(NOT_SENT);
  expect(note(run({ sent: 'no', ranked: true }))).toContain('저장했습니다 · 표준 모드 · 일일 시드: 랭킹 집계');
  expect(note(run({ sent: 'no', ranked: true }))).not.toContain(NOT_SENT);
  // A 훈련 or 연습 run keeps its sentence even when the server also refused it.
  expect(note(run({ unverifiedWhy: 'replay', dailyOk: false }, { mode: 'training' }), true)).toContain('저장했습니다 · 훈련 모드를 썼으므로 랭킹에서는 제외');
  expect(note(run({ unverifiedWhy: 'replay', dailyOk: false }, { seedKind: 'practice' }), true)).toContain('저장했습니다 · 연습 시드: 랭킹에서는 제외');
  // 검증 안 됨 before 일일 판정.
  expect(note(run({ unverifiedWhy: 'mismatch', dailyOk: false }), true)).toContain(UNVERIFIED);
  expect(note(run({ dailyOk: false }), true)).toContain(NOT_DAILY);
  expect(note(run({ dailyOk: false }), true)).not.toContain(UNVERIFIED);
});

test('사후강평: 검증 안 된 이유 한 줄은 저장 줄 바로 아래, 판의 갈래와 무관하게', () => {
  const g = oneMission();
  const s = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  const kept = { ...s, createdAt: '2026-11-07T00:00:00.000Z', ranked: false, dailyOk: true, unverifiedWhy: null, sent: 'yes' } satisfies StoredRun;
  const after = (saved: StoredRun) => {
    const lines = text(view(g.sim, saved, undefined, true));
    return lines[lines.findIndex((l) => l.startsWith('기록 — ')) + 2];
  };
  const VERSION = '앱과 서버의 버전이 달라 이 판은 검증되지 않았습니다. 새로 고침하면 다음 판부터 검증됩니다.';
  expect(after({ ...kept, unverifiedWhy: 'version' })).toBe(VERSION);
  expect(after({ ...kept, unverifiedWhy: 'replay' })).toBe('서버가 다시 돌린 결과가 이 판과 달라 검증되지 않았습니다. (replay)');
  expect(after({ ...kept, unverifiedWhy: 'mismatch' })).toBe('서버가 다시 돌린 결과가 이 판과 달라 검증되지 않았습니다. (mismatch)');
  expect(after({ ...kept, unverifiedWhy: 'version', record: { ...kept.record, mode: 'training' } })).toBe(VERSION);
  // A verified run has no such line: the metrics table follows the saved line.
  expect(after(kept)).toBe('항목 | 값 |');
});

test('사후강평: 다시 보내기는 못 보낸 판에만 있고 누르면 onResend를 부른다', () => {
  const g = oneMission();
  const s = submissionOf('참새12', g.sim, { ...init(20261106), scenario: NO_ENEMY }, g.session.log);
  const kept = { ...s, createdAt: '2026-11-07T00:00:00.000Z', ranked: false, dailyOk: true, unverifiedWhy: null, sent: 'yes' } satisfies StoredRun;
  const onResend = vi.fn();
  const props = { state: g.sim.state, record: g.sim.record(), grid: flatTerrain().grid, callsign: '참새12', briefing: BASE.briefing, remote: true, onResend };
  const resend = (saved: StoredRun | 'pending' | 'failed') => findButtons(Debrief({ ...props, saved })).filter((b) => renderToStaticMarkup(b).includes('다시 보내기'));
  const [button] = resend({ ...kept, sent: 'failed' });
  expect(button).toBeDefined();
  button!.props.onClick?.();
  expect(onResend).toHaveBeenCalledTimes(1);
  expect(resend({ ...kept, sent: 'yes' })).toEqual([]);
  expect(resend({ ...kept, sent: 'no' })).toEqual([]);
  expect(resend('pending')).toEqual([]);
  expect(resend('failed')).toEqual([]);
  expect(renderToStaticMarkup(<Debrief {...props} saved="pending" />)).toContain('저장 중…');
});

test('실전: 강평의 실전 한 줄 — 쓴 레이저·틀린 복창·적 포병 사격·진지 변환을 그 판에서 일어난 대로 세고 훈련·표준 판에는 없다', async () => {
  // The 실전 각본 (the combat golden's script) played as the app plays it: the 무전 기록 holds what was said and the post's notices.
  const data = SCRIPTS.find((s) => s.file === '8-combat.json')!.replay;
  const { terrain, scenario, guns, combat } = await landOf(data);
  const sim = createSim({ ...data, scenario, guns, terrain, combat });
  const lines: LogLine[] = [];
  for (let t = 0; t < data.totalTicks; t++)
    for (const e of sim.step(data.inputs.filter((i) => i.t === t)).events) {
      if (e.type === 'radio') lines.push(e);
      if (e.type === 'post') for (const said of postNote(e, sim.state.platoons, underCanopy(terrain, sim.state.op.x, sim.state.op.y), scenario)) if (said) lines.push({ type: 'system', tick: sim.state.tick, text: said });
    }
  const limit = combat!.numbers.laserLimit;
  // What happened in that game: all five lases, one wrong 사격지휘통보 readback, one enemy barrage, one 진지 변환.
  expect(data.inputs.filter((i) => i.a === 'lase')).toHaveLength(5);
  expect(combatLine(sim.state, lines, limit)).toBe('실전: 쓴 레이저 5/5 · 틀린 복창 1회 · 적 포병 사격 1회 · 진지 변환 1회');
  const shown = text(
    <Debrief state={sim.state} record={sim.record()} grid={terrain.grid} callsign="참새12" saved="pending" replay={data} briefing={BASE.briefing} lines={lines} laserLimit={limit} />,
  );
  expect(shown).toContain('실전: 쓴 레이저 5/5 · 틀린 복창 1회 · 적 포병 사격 1회 · 진지 변환 1회');
  expect(shown.find((l) => l.includes('관측소 이동'))).toContain(`관측소 이동 ${sim.record().postMoves}회`); // stays on its own line
  expect(Object.keys(sim.record())).toHaveLength(23);
  // A wrong readback sent just before the game ends is counted though 기러기's 정정 never came; a right one is not.
  const mto = (speaker: 'fdc' | 'observer', rounds: number): LogLine => ({ type: 'radio', tick: 1, utterance: { speaker, ending: 'wait', kind: 'mto', slots: { fuze: 'quick', rounds, control: 'ready', targetNumber: 1001 } } });
  expect(combatLine(sim.state, [mto('fdc', 3), mto('observer', 1)], limit)).toContain('틀린 복창 1회');
  expect(combatLine(sim.state, [mto('fdc', 3), mto('observer', 3)], limit)).toContain('틀린 복창 0회');
  // A game where none of it happened counts zero, with the 한도 it had.
  const quiet = createSim({ ...data, scenario, guns, terrain, combat });
  expect(combatLine(quiet.state, [], limit)).toBe('실전: 쓴 레이저 0/5 · 틀린 복창 0회 · 적 포병 사격 0회 · 진지 변환 0회');
  // 훈련·표준: no such line, whatever the 무전 기록 holds.
  for (const mode of ['training', 'standard'] as const) {
    const other = started();
    expect(combatLine({ mode, combat: other.state.combat }, lines, limit), mode).toBeNull();
  }
  expect(debrief(started()).some((l) => l.startsWith('실전:'))).toBe(false);
}, 60000);

function findButtons(node: ReactNode): ReactElement<{ type?: string; onClick?: () => void; children?: ReactNode }>[] {
  const out: ReactElement<{ type?: string; onClick?: () => void; children?: ReactNode }>[] = [];
  const walk = (n: ReactNode) => {
    for (const child of Children.toArray(n)) {
      if (!isValidElement(child)) continue;
      if (child.type === 'button') out.push(child as ReactElement<{ type?: string; onClick?: () => void; children?: ReactNode }>);
      const props = child.props as { children?: ReactNode };
      if (props.children !== undefined) walk(props.children);
    }
  };
  walk(node);
  return out;
}

test('튜토리얼: 사후강평은 비저장 안내·미리보기 생략·완료/미완료 안내·다시 하기/나가기 단추를 제공하고 일반 판은 무변경이다', () => {
  const sim = started();
  const data = replayOf(init(0), [], sim.state.tick);
  const onRestart = vi.fn();
  const onExit = vi.fn();

  const completeEl = (
    <Debrief
      state={sim.state}
      record={sim.record()}
      grid={flatTerrain().grid}
      callsign="참새12"
      saved="tutorial"
      replay={data}
      gunCount={4}
      briefing={BASE.briefing}
      tutorial={{ status: 'complete', onRestart, onExit }}
    />
  );
  const completeHtml = renderToStaticMarkup(completeEl);
  expect(completeHtml).toContain('조정 1발 + 4문 × 3발 × 5회 = 61발');
  expect(completeHtml).toContain('튜토리얼 판은 기록·랭킹에 저장하지 않습니다.');
  expect(completeHtml).not.toContain('<details');
  expect(completeHtml).not.toContain('전송 데이터 미리보기');
  expect(completeHtml).toContain('튜토리얼 완료');
  expect(completeHtml).toContain('관측소 고르기부터 임무끝까지 한 판을 마쳤습니다. 사후강평을 확인하세요.');
  expect(completeHtml).not.toContain('필수 단계를 마치기 전에 판이 끝났습니다.');

  const buttons = findButtons(
    Debrief({
      state: sim.state,
      record: sim.record(),
      grid: flatTerrain().grid,
      callsign: '참새12',
      saved: 'tutorial',
      replay: data,
      briefing: BASE.briefing,
      tutorial: { status: 'complete', onRestart, onExit },
    }),
  );
  expect(buttons.map((b) => renderToStaticMarkup(b).replace(/<[^>]*>/g, '').trim())).toEqual(['다시 하기', '튜토리얼 나가기']);
  buttons[0]!.props.onClick?.();
  buttons[1]!.props.onClick?.();
  expect(onRestart).toHaveBeenCalledTimes(1);
  expect(onExit).toHaveBeenCalledTimes(1);

  const incompleteEl = (
    <Debrief
      state={sim.state}
      record={sim.record()}
      grid={flatTerrain().grid}
      callsign="참새12"
      saved="tutorial"
      briefing={BASE.briefing}
      tutorial={{ status: 'incomplete', onRestart, onExit }}
    />
  );
  const incompleteHtml = renderToStaticMarkup(incompleteEl);
  const incompleteText = text(incompleteEl).join('\n');
  expect(incompleteHtml).toContain('튜토리얼 판은 기록·랭킹에 저장하지 않습니다.');
  expect(incompleteHtml).not.toContain('<details');
  expect(incompleteHtml).not.toContain('전송 데이터 미리보기');
  expect(incompleteText).toContain('튜토리얼 미완료');
  expect(incompleteText).toContain("필수 단계를 마치기 전에 판이 끝났습니다. '다시 하기'로 같은 조건에서 다시 시작하세요.");
  expect(incompleteText).not.toContain('관측소 고르기부터 임무끝까지 한 판을 마쳤습니다.');
  expect(incompleteHtml).toContain('>다시 하기</button>');
  expect(incompleteHtml).toContain('>튜토리얼 나가기</button>');

  // 일반 판 사후강평: 전송 데이터 미리보기 유지, 튜토리얼 문구/단추 없음.
  const normalHtml = renderToStaticMarkup(view(sim, 'pending', data));
  expect(normalHtml).toContain('<details><summary>전송 데이터 미리보기</summary>');
  expect(normalHtml).not.toContain('튜토리얼 판은 기록·랭킹에 저장하지 않습니다.');
  expect(normalHtml).not.toContain('다시 하기');
  expect(normalHtml).not.toContain('튜토리얼 나가기');
});
