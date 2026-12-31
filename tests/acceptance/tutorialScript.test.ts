// 튜토리얼 각본 (#234): the 10 steps of the first 판 followed on the real simulation and session, on each 전장 with its
// 튜토리얼 판 재료 — the committed 문경 지형 파일 unpacked with the app's unpackTerrain, or the mock generator at the
// tutorial seed. The player sends what a training-mode player would; the 각본 only looks at the state, the accepted
// 입력 기록 and the screen, after every tick, as the app does.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { createSim, EYE_HEIGHT, heightAt, toGrid, type Input, type TerrainData } from '@sim';
import { MIL } from '@sim/ballistics';
import { atan2 } from '@sim/math';
import { unpackTerrain } from '@adapters/terrainFile/unpack';
import { generateTerrain } from '@adapters/mock/terrain';
import { TAB_NOTES, TUTORIAL_HINTS as HINTS, TUTORIAL_STEPS, tutorialOf, type StepId } from '@content/tutorial';
import { advanceTutorial, createTutorialProgress, type TutorialUiState, type TutorialView } from '@app/tutorial';
import { createTutorialController } from '@app/tutorialController';
import { readTutorialRecord } from '@app/tutorialStore';
import { createSession } from '@app/session';
import { corrDraft, deviation, suggestion, type CorrForm } from '@ui/correction';
import { desc, EOM, FIRE, POS_SKIP } from './mission';
import { memoryStorage } from './storage';

const FIELDS = ['mungyeong', 'mock'] as const;
const IDS: StepId[] = ['pick-op', 'start-op', 'identify-target', 'lase-target', 'call-fire', 'send-loc', 'send-desc', 'send-corr', 'send-eom', 'review-debrief'];
const BINO_ON: Input = { a: 'bino', v: [1] };
const SKY: Input = { a: 'lase', v: [32000, 2000] }; // 200 mils up: nothing reflects
const DESC = desc(3, 'none', 'ready', 0, 'infantry', 'moving', 'platoon');
const DESC_AMC = desc(3, 'none', 'amc', 0, 'infantry', 'moving', 'platoon');
const COMPOSER = { kind: 'dom', key: 'composer' };
const stepInst = (id: StepId) => TUTORIAL_STEPS.find((s) => s.id === id)!.instruction;
// The 교관 띠 joins instruction and note, so where nothing can be sent the one thing to do stands alone (#311).
const WAITING = { target: { kind: 'none' }, instruction: HINTS.waitFdc, note: undefined };
const FIRE_READY = { target: { kind: 'dom', key: 'fire-btn' }, instruction: HINTS.fireReady, note: undefined };
const IN_FLIGHT = { instruction: HINTS.inFlight, note: undefined };
const FFE_FLIGHT = { target: { kind: 'none' }, instruction: HINTS.ffeFlight, note: undefined };

const terrains = new Map<string, Promise<TerrainData>>();
const terrainOf = (field: string, seed: number) => {
  if (!terrains.has(field))
    terrains.set(field, Promise.resolve(field === 'mock' ? generateTerrain(seed) : unpackTerrain(new Uint8Array(readFileSync(`src/adapters/realTerrain/${field}/terrain.bin`)))));
  return terrains.get(field)!;
};

/** A 튜토리얼 판 with the 각본 looked at after every tick. Its 자동 일시정지 stops the ticks until the player sends. */
async function tutorial(field: string, ui: Partial<TutorialUiState> = {}) {
  const setup = tutorialOf(field);
  const sc = setup.placement.scenario;
  const terrain = await terrainOf(field, setup.seed);
  const sim = createSim({ seed: setup.seed, seedKind: 'practice', scenario: sc, guns: setup.guns, weather: setup.weather, mode: 'training', terrain });
  const session = createSession(sim);
  const screen: TutorialUiState = { narrow: false, tab: 'input', debriefOpen: false, ...ui };
  let progress = createTutorialProgress();
  let paused = false;
  let pauses = 0;
  const steps: StepId[] = [];
  const look = (): TutorialView => {
    const r = advanceTutorial(progress, sim.state, session.log, screen);
    progress = r.progress;
    if (steps.at(-1) !== r.view.step) steps.push(r.view.step);
    if (r.view.shouldAutoPause) [paused, pauses] = [true, pauses + 1];
    return r.view;
  };
  let view = look();
  const tick = () => {
    if (paused) throw new Error('stepped while paused');
    session.step();
    return (view = look());
  };
  const g = {
    sim,
    session,
    sc,
    terrain,
    screen,
    steps,
    get view() {
      return view;
    },
    get paused() {
      return paused;
    },
    get pauses() {
      return pauses;
    },
    get mission() {
      return sim.state.missions.at(-1)!;
    },
    look: () => (view = look()),
    tick,
    /** 재생 단추: the player lets the clock run on without sending. */
    resume: () => void (paused = false),
    /** The player's input, next tick; sending lifts the 자동 일시정지 as the app's send does. Returns whether it was taken. */
    send(input: Input): boolean {
      const n = session.log.length;
      session.send(input);
      paused = false;
      tick();
      return session.log.length > n;
    },
    until(done: () => boolean, limit = 6000) {
      for (let k = 0; k < limit && !done(); k++) tick();
      if (!done()) throw new Error(`not reached in ${limit} ticks`);
      return view;
    },
    untilTaken(input: Input, limit = 6000) {
      for (let k = 0; k < limit; k++) if (g.send(input)) return view;
      throw new Error(`${input.a} not taken in ${limit} ticks`);
    },
    /** 조준 at a man of the platoon seen now, 0.1 mils (laser.ts and intel.ts aim the same way). */
    aim(): number[] {
      const { op } = sim.state;
      const m = sim.state.platoons[0]!.members.find((q) => q.alive && q.vis && q.kind === 'man');
      if (!m) throw new Error('no man in sight');
      const z = heightAt(terrain, m.x, m.y) + (m.prone ? 0.25 : 0.9) - heightAt(terrain, op.x, op.y) - EYE_HEIGHT;
      const k = 32000 / Math.PI;
      return [Math.round((atan2(m.x - op.x, m.y - op.y) * k + 64000) % 64000), Math.round(atan2(z, Math.hypot(m.x - op.x, m.y - op.y)) * k)];
    },
    /** The platoon's 방안 as the map shows it, `de, dn` 방안 units off. */
    grid(de = 0, dn = 0): Input {
      const p = sim.state.platoons[0]!;
      const at = toGrid(p.x, p.y, terrain.grid);
      return { a: 'loc', v: ['grid', at.e + de, at.n + dn] };
    },
    /** 극좌표 from the post 기러기 knows: 방위각 mils, 거리 m. */
    polar(): Input {
      const p = sim.state.platoons[0]!;
      const { knownOp: o } = sim.state;
      return { a: 'loc', v: ['polar', (Math.round(atan2(p.x - o.x, p.y - o.y) * MIL) + 6400) % 6400, Math.round(Math.hypot(p.x - o.x, p.y - o.y))] };
    },
    /** The 수정값 제안 of the last round, sent with `next`. */
    correction(next: CorrForm['next']): Input {
      const p = sim.state.platoons[0]!;
      const dir = (Math.round(atan2(p.x - sim.state.op.x, p.y - sim.state.op.y) * MIL) + 6400) % 6400;
      const help = suggestion(deviation(sim.state)).form!;
      return corrDraft({ ...help, direction: String(dir), next }, g.mission)!.input as Input;
    },
  };
  return g;
}
type Game = Awaited<ReturnType<typeof tutorial>>;

/** 1–2구간: the post picked at `at` (the planned one by default) and occupied, the platoon found and lased. */
function observe(g: Game, at = g.sc.plannedOp) {
  expect(g.send({ a: 'pick', v: [at.x, at.y] })).toBe(true);
  expect(g.send({ a: 'start', v: [at.x, at.y] })).toBe(true);
  g.send(BINO_ON);
  g.until(() => g.sim.state.platoons[0]!.members.some((m) => m.vis));
  expect(g.send({ a: 'id', v: g.aim() })).toBe(true);
  expect(g.send({ a: 'lase', v: g.aim() })).toBe(true);
  expect(g.view.step).toBe('call-fire');
}

/** 3구간 up to the first transmission's 기러기 answer, then 표적위치 and 표적성질 each once 기러기 takes them. */
function callFor(g: Game, call: 'adjust' | 'ffe', loc: () => Input = () => g.grid(), d: Input = DESC) {
  g.until(() => g.sim.state.radio.stage === 'idle');
  g.untilTaken({ a: 'call', v: [call] });
  g.until(() => g.sim.state.radio.stage === 'loc');
  expect(g.send(loc())).toBe(true);
  g.until(() => g.sim.state.radio.stage === 'desc');
  expect(g.send(d)).toBe(true);
}

const adjusting = (g: Game) => g.until(() => g.sim.state.radio.stage === 'adjust');

describe('튜토리얼 각본 자료', () => {
  test('튜토리얼 각본: 4구간 10단계, 구간 순서대로', () => {
    expect(TUTORIAL_STEPS.map((s) => s.id)).toEqual(IDS);
    expect(TUTORIAL_STEPS.map((s) => s.section)).toEqual([1, 1, 2, 2, 3, 3, 3, 3, 3, 4]);
  });

  test('튜토리얼 각본: 교관 띠 분량 — 제목 15자, 지시 문장 한 문장 45자 이내', () => {
    for (const s of TUTORIAL_STEPS) {
      expect(s.title.length, s.id).toBeLessThanOrEqual(15);
      expect(s.instruction.length, s.id).toBeLessThanOrEqual(45);
    }
  });

  test('튜토리얼 각본: JSON으로 옮겼다 되돌려도 같다', () => {
    for (const data of [TUTORIAL_STEPS, HINTS, TAB_NOTES]) expect(JSON.parse(JSON.stringify(data))).toEqual(data);
  });

  test('튜토리얼 각본: 좁은 화면에서 필요한 탭 — 관측소 고르기는 지도, 입력기는 입력, 관측 화면은 없음', () => {
    expect(Object.fromEntries(TUTORIAL_STEPS.map((s) => [s.id, s.requiredTab ?? null]))).toEqual({
      'pick-op': 'map',
      'start-op': 'input',
      'identify-target': null,
      'lase-target': null,
      'call-fire': 'input',
      'send-loc': 'input',
      'send-desc': 'input',
      'send-corr': 'input',
      'send-eom': 'input',
      'review-debrief': null,
    });
  });
});

for (const field of FIELDS) {
  describe(`튜토리얼 각본 ${field}`, () => {
    test('튜토리얼 각본: 4구간 10단계 완주 — 무관·거부 입력에 머물고, 효과 관측에서 멈췄다 임무끝으로 강평까지', async () => {
      const g = await tutorial(field);
      expect(g.view).toMatchObject({ step: 'pick-op', stepIndex: 0, stepCount: 10, section: 1, status: 'active', target: { kind: 'map-point', at: 'planned-op' } });
      expect([g.view.title, g.view.instruction]).toEqual([TUTORIAL_STEPS[0]!.title, TUTORIAL_STEPS[0]!.instruction]);
      expect(g.send({ a: 'lase', v: [0, 0] })).toBe(false); // refused before 작전 개시
      expect(g.view.step).toBe('pick-op');
      const p = g.sc.plannedOp;
      expect(g.send({ a: 'pick', v: [p.x, p.y] })).toBe(true);
      expect(g.view).toMatchObject({ step: 'start-op', target: { kind: 'dom', key: 'start-btn' } });
      expect(g.send({ a: 'start', v: [p.x, p.y] })).toBe(true);
      expect(g.view).toMatchObject({ step: 'identify-target', section: 2, target: { kind: 'view-point', at: 'target' } });
      expect(g.send({ a: 'cam', v: [0, 0] })).toBe(true); // looking elsewhere: not this step's
      expect(g.view.step).toBe('identify-target');
      g.send(BINO_ON);
      g.until(() => g.sim.state.platoons[0]!.members.some((m) => m.vis));
      expect(g.send({ a: 'id', v: g.aim() })).toBe(true);
      expect(g.view).toMatchObject({ step: 'lase-target', target: { kind: 'dom', key: 'lase-btn' }, note: undefined });
      expect(g.send(SKY)).toBe(true); // 반사 없음: try again
      expect(g.view).toMatchObject({ step: 'lase-target', note: HINTS.noReturn });
      expect(g.send({ a: 'lase', v: g.aim() })).toBe(true);
      expect(g.view).toMatchObject({ step: 'call-fire', section: 3, target: COMPOSER });

      expect(g.sim.state.radio.stage).toBe('off');
      expect(g.view.note).toBe(HINTS.radioCheck);
      expect(g.send({ a: 'call', v: ['adjust'] })).toBe(false); // the radio is not open yet
      expect(g.view.step).toBe('call-fire');
      g.until(() => g.sim.state.radio.stage === 'idle');
      expect(g.view.note).toBeUndefined();
      expect(g.send({ a: 'call', v: ['adjust'] })).toBe(true);
      expect(g.view).toMatchObject({ step: 'send-loc', target: COMPOSER, note: HINTS.waitFdc });
      g.until(() => g.sim.state.radio.stage === 'loc');
      expect(g.view.note).toBeUndefined();
      expect(g.send(DESC)).toBe(false); // 표적성질 before 표적위치
      expect(g.view.step).toBe('send-loc');
      expect(g.send(g.grid())).toBe(true);
      expect(g.view).toMatchObject({ step: 'send-desc', ...WAITING });
      g.until(() => g.sim.state.radio.stage === 'desc');
      expect(g.send(DESC)).toBe(true);
      expect(g.sim.state.radio.stage).toBe('wait');
      expect(g.view).toMatchObject({ step: 'send-corr', ...WAITING });
      g.until(() => g.sim.state.radio.stage !== 'wait');
      expect(g.sim.state.radio.stage).toBe('ready'); // 준비되는 대로: goes off by itself
      expect(g.view).toMatchObject({ step: 'send-corr', target: { kind: 'none' }, ...IN_FLIGHT });
      g.until(() => g.mission.impacts.length > 0);
      expect(g.view).toMatchObject({ step: 'send-corr', target: { kind: 'view-point', at: 'last-impact' }, ...IN_FLIGHT });
      adjusting(g);
      expect(g.view).toMatchObject({ step: 'send-corr', target: COMPOSER, instruction: stepInst('send-corr'), note: undefined });
      expect(g.send(g.correction('ffe'))).toBe(true);
      expect(g.view).toMatchObject({ step: 'send-eom', ...WAITING });
      g.until(() => g.sim.state.radio.stage === 'flight');
      expect(g.view).toMatchObject({ step: 'send-eom', ...FFE_FLIGHT });

      g.until(() => g.paused);
      expect(g.sim.state.radio.stage).toBe('effect');
      expect(g.sim.state.endAt).toBeGreaterThanOrEqual(0);
      expect(g.view).toMatchObject({ step: 'send-eom', target: COMPOSER, note: HINTS.paused });
      expect(g.view.instruction).toMatch(/효과를 고르고.*'임무끝'.*'송신'/);
      expect(g.pauses).toBe(1);
      expect(g.send(EOM('neutralized'))).toBe(true);
      expect(g.view).toMatchObject({ step: 'review-debrief', section: 4, status: 'active', shouldAutoPause: false, target: { kind: 'none' } });
      g.until(() => g.sim.state.phase === 'ended');
      expect(g.view).toMatchObject({ step: 'review-debrief', status: 'active', completedNow: false, hideStrip: false });
      g.screen.debriefOpen = true;
      expect(g.look()).toMatchObject({ step: 'review-debrief', status: 'complete', completedNow: true, hideStrip: true });
      expect(g.look()).toMatchObject({ status: 'complete', completedNow: false });
      expect(g.steps).toEqual(IDS);
      expect(g.pauses).toBe(1);
    }, 60_000);

    test('튜토리얼 각본: 필수 단계 전에 판이 끝나면 곧바로 미완료', async () => {
      const g = await tutorial(field);
      observe(g);
      callFor(g, 'adjust');
      adjusting(g);
      g.send(g.correction('ffe'));
      g.until(() => g.paused);
      g.resume(); // no 임무끝: the 8 s run out
      g.until(() => g.sim.state.phase === 'ended');
      expect(g.view).toMatchObject({ step: 'send-eom', status: 'incomplete', target: { kind: 'none' }, note: HINTS.incomplete, shouldAutoPause: false });
      g.screen.narrow = true;
      g.screen.tab = 'map';
      expect(g.look()).toMatchObject({ step: 'send-eom', status: 'incomplete', target: { kind: 'none' }, hiddenTabNote: undefined });
      g.screen.debriefOpen = true;
      expect(g.look()).toMatchObject({ step: 'send-eom', status: 'incomplete', target: { kind: 'none' }, completedNow: false });
    }, 60_000);

    test('튜토리얼 각본: 우회 1 — 계획 관측소와 50 m 넘게 떨어지면 위치 보고를 안내하고 경고명령으로 돌아온다', async () => {
      const g = await tutorial(field);
      const p = g.sc.plannedOp;
      observe(g, { x: p.x + 60, y: p.y });
      expect(g.sim.state.reportDue).toBe(true);
      expect(g.sim.state.radio.stage).toBe('off');
      // PositionForm is not mounted while radio is still checking in ('off'): wait note first, composer target.
      expect(g.view).toMatchObject({ step: 'call-fire', target: COMPOSER, note: HINTS.radioCheck });
      g.until(() => g.sim.state.radio.stage === 'idle');
      expect(g.view).toMatchObject({ step: 'call-fire', target: { kind: 'dom', key: 'pos-report' }, note: HINTS.reportDue });
      expect(g.send({ a: 'call', v: ['adjust'] })).toBe(false); // no 사격요구 before the report
      expect(g.view).toMatchObject({ step: 'call-fire', target: { kind: 'dom', key: 'pos-report' } });
      expect(g.send(POS_SKIP)).toBe(true);
      expect(g.view).toMatchObject({ step: 'call-fire', target: COMPOSER, note: undefined });
      expect(g.send({ a: 'call', v: ['adjust'] })).toBe(true);
      expect(g.view.step).toBe('send-loc');
    }, 60_000);

    test('튜토리얼 각본: 우회 1(위치 보고 송신) — 복창 대기(wait) 중에는 pos-report 대신 대기 안내를 보여준다', async () => {
      const g = await tutorial(field);
      const p = g.sc.plannedOp;
      const moved = { x: p.x + 60, y: p.y };
      observe(g, moved);
      g.until(() => g.sim.state.radio.stage === 'idle');
      expect(g.view).toMatchObject({ step: 'call-fire', target: { kind: 'dom', key: 'pos-report' }, note: HINTS.reportDue });
      const at = toGrid(moved.x, moved.y, g.terrain.grid);
      expect(g.send({ a: 'pos', v: [at.e, at.n] })).toBe(true);
      expect(g.sim.state.radio.stage).toBe('wait');
      expect(g.sim.state.reportDue).toBe(true);
      expect(g.view).toMatchObject({ step: 'call-fire', target: COMPOSER, note: HINTS.waitFdc });
      g.until(() => g.sim.state.radio.stage === 'idle');
      expect(g.sim.state.reportDue).toBe(false);
      expect(g.view).toMatchObject({ step: 'call-fire', target: COMPOSER, note: undefined });
    }, 60_000);

    test('튜토리얼 각본: 지도 클릭 없이 곧바로 작전 개시해도 1단계에서 잠기지 않고 표적 식별로 진행한다', async () => {
      const g = await tutorial(field);
      const p = g.sc.plannedOp;
      expect(g.view.step).toBe('pick-op');
      expect(g.send({ a: 'start', v: [p.x, p.y] })).toBe(true);
      expect(g.sim.state.picked).toBe(false);
      expect(g.sim.state.phase).toBe('live');
      expect(g.view).toMatchObject({ step: 'identify-target', section: 2, status: 'active', target: { kind: 'view-point', at: 'target' } });
    }, 60_000);

    test('튜토리얼 각본: send-eom은 effect 단계에서 실제 섬멸(clearTick >= 0)과 endAt >= 0일 때만 일시정지 문구와 자동 일시정지를 낸다', async () => {
      const g = await tutorial(field);
      observe(g);
      callFor(g, 'ffe', () => g.grid(60, 0));
      g.until(() => g.sim.state.radio.stage === 'effect');
      expect(g.view.step).toBe('send-eom');

      // endAt >= 0 outside effect (e.g. follow-up adjust round neutralized enemy while radio.stage === 'adjust'):
      // clock is not paused and EffectForm is unmounted, so HINTS.paused must NOT be emitted.
      const base = g.sim.state;
      const inAdjust = advanceTutorial(
        { step: 'send-eom', status: 'active', autoPausedForEom: false },
        { ...base, clearTick: 0, endAt: 100, radio: { ...base.radio, stage: 'adjust' } },
        [],
        g.screen,
      );
      expect(inAdjust.view.shouldAutoPause).toBe(false);
      expect(inAdjust.view.note).not.toBe(HINTS.paused);

      // Boundary: effect stage at endAt === -1 (not paused, alive hint) vs endAt === 0 with clearTick === 0 (paused, HINTS.paused).
      const effectAlive = advanceTutorial(
        { step: 'send-eom', status: 'active', autoPausedForEom: false },
        { ...base, clearTick: 0, endAt: -1, radio: { ...base.radio, stage: 'effect' } },
        [],
        g.screen,
      );
      expect(effectAlive.view.shouldAutoPause).toBe(false);
      expect(effectAlive.view.note).toBe(HINTS.alive);

      // Boundary: overrun countdown (clearTick === -1, endAt === 0) must NOT auto-pause or emit HINTS.paused.
      const effectOverran = advanceTutorial(
        { step: 'send-eom', status: 'active', autoPausedForEom: false },
        { ...base, clearTick: -1, endAt: 0, radio: { ...base.radio, stage: 'effect' } },
        [],
        g.screen,
      );
      expect(effectOverran.view.shouldAutoPause).toBe(false);
      expect(effectOverran.view.note).not.toBe(HINTS.paused);

      const effectPaused = advanceTutorial(
        { step: 'send-eom', status: 'active', autoPausedForEom: false },
        { ...base, clearTick: 0, endAt: 0, radio: { ...base.radio, stage: 'effect' } },
        [],
        g.screen,
      );
      expect(effectPaused.view.shouldAutoPause).toBe(true);
      expect(effectPaused.view.note).toBe(HINTS.paused);
    }, 60_000);

    test('튜토리얼 각본: 우회 2 — 바로 효력사를 부르면 대기 중에는 send-desc에 머물고 effect 도달 시 수정 단계를 건너뛴다', async () => {
      const g = await tutorial(field);
      observe(g);
      callFor(g, 'ffe');
      expect(g.sim.state.radio.stage).toBe('wait');
      expect(g.view).toMatchObject({ step: 'send-desc', ...WAITING });
      g.until(() => g.sim.state.radio.stage === 'flight');
      expect(g.view).toMatchObject({ step: 'send-desc', ...FFE_FLIGHT });
      g.until(() => g.sim.state.radio.stage === 'effect' || g.paused);
      expect(g.sim.state.radio.stage).toBe('effect');
      expect(g.view).toMatchObject({ step: 'send-eom', target: COMPOSER });
      expect(g.steps).toEqual(IDS.filter((id) => id !== 'send-corr' && id !== 'review-debrief'));
    }, 60_000);

    test('튜토리얼 각본: 우회 2(두 번째 바로 효력사) — 관측 완료 전 조기 임무끝 뒤 연 두 번째 바로 효력사도 effect 전에는 send-desc에 머문다', async () => {
      const g = await tutorial(field);
      const p = g.sc.plannedOp;
      expect(g.send({ a: 'pick', v: [p.x, p.y] })).toBe(true);
      expect(g.send({ a: 'start', v: [p.x, p.y] })).toBe(true);
      expect(g.view.step).toBe('identify-target');

      // Mission 1: deliberate miss and early ineffective 임무끝 before observation steps are done.
      callFor(g, 'ffe', () => g.grid(60, 0));
      g.until(() => g.sim.state.radio.stage === 'effect');
      expect(g.send(EOM('ineffective'))).toBe(true);
      expect(g.sim.state.missions.length).toBe(1);

      // Mission 2: second direct 효력사 call; complete identify + lase while Mission 2 is still in wait.
      callFor(g, 'ffe');
      expect(g.sim.state.missions.length).toBe(2);
      expect(g.sim.state.radio.stage).toBe('wait');
      g.send(BINO_ON);
      g.until(() => g.sim.state.platoons[0]!.members.some((m) => m.vis));
      expect(g.send({ a: 'id', v: g.aim() })).toBe(true);
      expect(g.send({ a: 'lase', v: g.aim() })).toBe(true);
      expect(g.sim.state.radio.stage).toBe('wait');
      expect(g.view).toMatchObject({ step: 'send-desc', ...WAITING });

      g.until(() => g.sim.state.radio.stage === 'flight');
      expect(g.view).toMatchObject({ step: 'send-desc', ...FFE_FLIGHT });

      g.until(() => g.sim.state.radio.stage === 'effect' || g.paused);
      expect(g.sim.state.radio.stage).toBe('effect');
      expect(g.view).toMatchObject({ step: 'send-eom', target: COMPOSER });
      expect(g.steps).toEqual(['pick-op', 'start-op', 'identify-target', 'lase-target', 'send-desc', 'send-eom']);
    }, 60_000);

    test('튜토리얼 각본: 우회 3 — 극좌표 표적위치를 받고, 지명사는 준비 쏴를 가리킨다', async () => {
      const g = await tutorial(field);
      observe(g);
      callFor(g, 'adjust', () => g.polar(), DESC_AMC);
      expect(g.mission.location).toMatchObject({ method: 'polar' });
      g.until(() => g.sim.state.radio.stage === 'ready');
      expect(g.view).toMatchObject({ step: 'send-corr', ...FIRE_READY });
      g.tick();
      expect(g.sim.state.radio.stage).toBe('ready'); // 지명사 waits for the player
      expect(g.send(FIRE)).toBe(true);
      g.until(() => g.sim.state.radio.stage === 'flight');
      expect(g.view).toMatchObject({ step: 'send-corr', target: { kind: 'none' }, ...IN_FLIGHT });
    }, 60_000);

    test('튜토리얼 각본: 우회 4 — 다음을 조정으로 보낸 수정은 수정 단계에 머물며 효력사로 바꾸라고 다시 안내한다', async () => {
      const g = await tutorial(field);
      observe(g);
      callFor(g, 'adjust');
      adjusting(g);
      expect(g.view.note).toBeUndefined();
      expect(g.send(g.correction('adjust'))).toBe(true);
      expect(g.view.step).toBe('send-corr');
      adjusting(g);
      expect(g.view).toMatchObject({ step: 'send-corr', target: COMPOSER, note: HINTS.readjust });
      expect(g.send(g.correction('ffe'))).toBe(true);
      expect(g.view.step).toBe('send-eom');
    }, 60_000);

    for (const step of ['send-corr', 'send-eom'] as const)
      test(`튜토리얼 각본: ${step} 조정 — 대기·준비 쏴·비행·수정, 재조정까지 지금 할 일 하나만 안내한다`, async () => {
        const g = await tutorial(field);
        observe(g);
        if (step === 'send-eom') {
          callFor(g, 'ffe', () => g.grid(60, 0)); // 600 m off: the enemy lives, so a second mission is needed
          g.until(() => g.sim.state.radio.stage === 'effect');
          expect(g.send(EOM('ineffective'))).toBe(true);
        }
        callFor(g, 'adjust', () => g.grid(), DESC_AMC);
        const stage = () => g.sim.state.radio.stage;
        /** From the send just taken to the next one: 대기, 준비 쏴, 대기, 비행. */
        const round = () => {
          expect(stage()).toBe('wait');
          expect(g.view).toMatchObject({ step, ...WAITING });
          g.until(() => stage() !== 'wait');
          expect(stage()).toBe('ready');
          expect(g.view).toMatchObject({ step, ...FIRE_READY });
          expect(g.send(FIRE)).toBe(true);
          expect(stage()).toBe('wait');
          expect(g.view).toMatchObject({ step, ...WAITING });
          g.until(() => stage() !== 'wait');
          expect(stage()).toBe('flight');
        };
        round();
        expect(g.view).toMatchObject({ step, ...IN_FLIGHT });
        adjusting(g);
        expect(g.view).toMatchObject({ step, target: COMPOSER, instruction: stepInst('send-corr'), note: undefined });
        expect(g.send(g.correction('adjust'))).toBe(true);
        round();
        expect(g.view).toMatchObject({ step, ...IN_FLIGHT });
        adjusting(g);
        expect(g.view).toMatchObject({ step, target: COMPOSER, instruction: stepInst('send-corr'), note: HINTS.readjust });
        expect(g.send(g.correction('ffe'))).toBe(true);
        expect(g.view.step).toBe('send-eom');
      }, 60_000);

    test('튜토리얼 각본: 우회 2(지명사) — 바로 효력사의 준비 쏴는 표적성질 송신과 섞이지 않는다', async () => {
      const g = await tutorial(field);
      observe(g);
      callFor(g, 'ffe', () => g.grid(), DESC_AMC);
      g.until(() => g.sim.state.radio.stage === 'ready');
      expect(g.view).toMatchObject({ step: 'send-desc', ...FIRE_READY });
    }, 60_000);

    test('튜토리얼 각본: 우회 5 — 효력사로 적이 살아 있으면 멈추지 않고 마무리 사격을 안내하며, 조기 임무끝 뒤에는 현재 무전 단계에 맞는 조작을 안내한다', async () => {
      const g = await tutorial(field);
      observe(g);
      callFor(g, 'ffe', () => g.grid(60, 0)); // 600 m east of the platoon
      g.until(() => g.sim.state.radio.stage === 'effect');
      expect(g.sim.state.endAt).toBe(-1);
      expect([g.paused, g.pauses]).toEqual([false, 0]);
      expect(g.view).toMatchObject({ step: 'send-eom', target: COMPOSER });
      const guidance = [g.view.instruction, g.view.note].join(' ');
      expect(guidance).not.toContain('임무끝');
      expect(guidance).toMatch(/재효력사.*수정 후 효력사.*송신/);
      g.tick(); // the clock runs on
      expect(g.send(EOM('ineffective'))).toBe(true); // 임무끝 with the platoon still up -> radio returns to idle
      expect(g.sim.state.radio.stage).toBe('idle');
      expect(g.view).toMatchObject({ step: 'send-eom', status: 'active', target: COMPOSER, instruction: stepInst('call-fire'), note: HINTS.newMission });
      // 마무리 사격: follow the recovery instructions through call -> loc -> desc -> adjust -> ffe while keeping step monotonic.
      expect(g.send({ a: 'call', v: ['adjust'] })).toBe(true);
      expect(g.view).toMatchObject({ step: 'send-eom', ...WAITING });
      g.until(() => g.sim.state.radio.stage === 'loc');
      expect(g.view).toMatchObject({ step: 'send-eom', target: COMPOSER, instruction: stepInst('send-loc'), note: undefined });
      expect(g.send(g.grid())).toBe(true);
      g.until(() => g.sim.state.radio.stage === 'desc');
      expect(g.view).toMatchObject({ step: 'send-eom', target: COMPOSER, instruction: stepInst('send-desc'), note: undefined });
      expect(g.send(DESC)).toBe(true);
      g.until(() => g.sim.state.radio.stage === 'flight');
      expect(g.view).toMatchObject({ step: 'send-eom', ...IN_FLIGHT });
      adjusting(g);
      expect(g.view).toMatchObject({ step: 'send-eom', target: COMPOSER, instruction: stepInst('send-corr'), note: undefined });
      expect(g.send(g.correction('ffe'))).toBe(true);
      g.until(() => g.paused);
      expect(g.view).toMatchObject({ step: 'send-eom', target: COMPOSER, note: HINTS.paused });
      expect(g.send(EOM('neutralized'))).toBe(true);
      expect(g.view.step).toBe('review-debrief');
    }, 60_000);

    test('튜토리얼 각본: 우회 5(진지 돌파 패배) — 미무력화 임무끝 뒤 적이 아군 진지를 돌파하면 미완료로 끝나고 완료 기록을 남기지 않는다', async () => {
      const storage = memoryStorage();
      const setup = tutorialOf(field);
      const ctrl = createTutorialController({
        isTutorial: true,
        setup,
        storage,
        isNarrow: () => false,
        notify: () => {},
        onAutoPause: () => {},
        onExit: () => {},
      });
      const g = await tutorial(field);
      const syncCtrl = (debriefOpen = false) => ctrl.sync(g.sim.state, g.session.log, debriefOpen);
      observe(g);
      callFor(g, 'ffe', () => g.grid(60, 0)); // deliberate miss
      g.until(() => g.sim.state.radio.stage === 'effect');
      expect(g.send(EOM('ineffective'))).toBe(true);
      syncCtrl(false);
      // Let the intact platoon march to the end of its route and overrun without neutralizing it.
      for (let k = 0; k < 50_000 && g.sim.state.phase !== 'ended'; k++) {
        g.tick();
        syncCtrl(false);
      }
      expect(g.sim.state.phase).toBe('ended');
      expect(g.sim.state.platoons[0]!.state).toBe('overran');
      expect(g.sim.state.clearTick).toBe(-1);
      expect(g.view).toMatchObject({ step: 'send-eom', status: 'incomplete', completedNow: false, note: HINTS.incomplete });
      g.screen.debriefOpen = true;
      expect(g.look()).toMatchObject({ step: 'send-eom', status: 'incomplete', completedNow: false });
      syncCtrl(true);
      expect(ctrl.view).toMatchObject({ step: 'send-eom', status: 'incomplete', completedNow: false });
      expect(readTutorialRecord(storage)).toBeNull();
    }, 60_000);

    test('튜토리얼 각본: 좁은 화면 — 숨은 아래 탭 안의 대상은 그 탭 단추로 바꿔 가리킨다', async () => {
      const g = await tutorial(field, { narrow: true, tab: 'input' });
      expect(g.view).toMatchObject({ step: 'pick-op', target: { kind: 'dom', key: 'tab-map' }, hiddenTabNote: TAB_NOTES.map });
      g.screen.tab = 'map';
      expect(g.look()).toMatchObject({ target: { kind: 'map-point', at: 'planned-op' }, hiddenTabNote: undefined });
      const p = g.sc.plannedOp;
      g.send({ a: 'pick', v: [p.x, p.y] });
      expect(g.view).toMatchObject({ step: 'start-op', target: { kind: 'dom', key: 'tab-input' }, hiddenTabNote: TAB_NOTES.input });
      g.screen.narrow = false; // a wide screen shows every panel
      expect(g.look()).toMatchObject({ target: { kind: 'dom', key: 'start-btn' }, hiddenTabNote: undefined });
      g.screen.narrow = true;
      g.screen.tab = 'input';
      expect(g.look()).toMatchObject({ target: { kind: 'dom', key: 'start-btn' }, hiddenTabNote: undefined });
      g.send({ a: 'start', v: [p.x, p.y] });
      g.screen.tab = 'log'; // the 관측 화면 is above the tabs: no tab to ask for
      expect(g.look()).toMatchObject({ step: 'identify-target', target: { kind: 'view-point', at: 'target' }, hiddenTabNote: undefined });
      g.send(BINO_ON);
      g.until(() => g.sim.state.platoons[0]!.members.some((m) => m.vis));
      g.send({ a: 'id', v: g.aim() });
      expect(g.view).toMatchObject({ step: 'lase-target', target: { kind: 'dom', key: 'lase-btn' }, hiddenTabNote: undefined });
      g.send({ a: 'lase', v: g.aim() });
      expect(g.view).toMatchObject({ step: 'call-fire', target: { kind: 'dom', key: 'tab-input' }, hiddenTabNote: TAB_NOTES.input });
    }, 60_000);
  });
}
