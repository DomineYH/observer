import { describe, expect, test } from 'vitest';
import { tutorialOf } from '@content/tutorial';
import { memoryStorage } from '../../tests/acceptance/storage';
import { flatTerrain } from '../../tests/acceptance/terrain';
import { createTutorialProgress } from './tutorial';
import { createTutorialController, memoryFallbackStorage, safeLocalStorage, UNAVAILABLE_STORAGE } from './tutorialController';
import {
  createTutorialResetState,
  isTutorialSearch,
  markTutorialCompleted,
  markTutorialDismissed,
  readTutorialRecord,
  shouldLiftTutorialAutoPause,
  TUTORIAL_STORAGE_KEY,
  tutorialEntryState,
  tutorialGameInit,
  tutorialStartHref,
  writeTutorialRecord,
  type KeyValueStorage,
} from './tutorialStore';

const blockedStorage = (): KeyValueStorage => ({
  getItem() {
    throw new DOMException('blocked', 'SecurityError');
  },
  setItem() {
    throw new DOMException('blocked', 'SecurityError');
  },
});

describe('observer.tutorial 저장소', () => {
  test('저장·읽기·완료·닫기 왕복과 필드 보존', () => {
    const storage = memoryStorage();
    expect(TUTORIAL_STORAGE_KEY).toBe('observer.tutorial');
    expect(readTutorialRecord(storage)).toBeNull();

    expect(writeTutorialRecord(storage, { version: 1, dismissed: true })).toBe(true);
    expect(JSON.parse(storage.getItem('observer.tutorial')!)).toEqual({ version: 1, dismissed: true });
    expect(readTutorialRecord(storage)).toEqual({ version: 1, dismissed: true });

    const done = markTutorialCompleted(storage, 1_700_000_000_000);
    expect(done).toEqual({ version: 1, dismissed: true, completedAt: 1_700_000_000_000 });
    expect(readTutorialRecord(storage)).toEqual({ version: 1, dismissed: true, completedAt: 1_700_000_000_000 });

    const stillDone = markTutorialDismissed(storage);
    expect(stillDone).toEqual({ version: 1, dismissed: true, completedAt: 1_700_000_000_000 });
    expect(readTutorialRecord(storage)).toEqual({ version: 1, dismissed: true, completedAt: 1_700_000_000_000 });

    // 경계: completedAt === 0은 유효, 음수는 무효.
    const epochZero = memoryStorage();
    expect(writeTutorialRecord(epochZero, { version: 1, completedAt: 0 })).toBe(true);
    expect(readTutorialRecord(epochZero)).toEqual({ version: 1, completedAt: 0 });
    epochZero.setItem('observer.tutorial', JSON.stringify({ version: 1, completedAt: -1 }));
    expect(readTutorialRecord(epochZero)).toBeNull();
  });

  test('손상 JSON·잘못된 스키마·차단 저장소·용량 초과에도 예외 없이 안전 기본값', () => {
    const invalidPayloads = [
      '',
      '{not json',
      'null',
      '[]',
      '123',
      '"done"',
      JSON.stringify({ version: 0 }),
      JSON.stringify({ version: 2, completedAt: 100 }),
      JSON.stringify({ completedAt: 100 }),
      JSON.stringify({ version: 1, completedAt: '100' }),
      JSON.stringify({ version: 1, completedAt: null }),
      JSON.stringify({ version: 1, dismissed: 'true' }),
      JSON.stringify({ version: 1, dismissed: 1 }),
    ];
    for (const raw of invalidPayloads) {
      const s = memoryStorage();
      s.setItem('observer.tutorial', raw);
      expect(readTutorialRecord(s), raw).toBeNull();
    }

    const blocked = blockedStorage();
    expect(readTutorialRecord(blocked)).toBeNull();
    expect(writeTutorialRecord(blocked, { version: 1, completedAt: 1 })).toBe(false);
    expect(markTutorialCompleted(blocked, 1)).toEqual({ version: 1, completedAt: 1 });
    expect(markTutorialDismissed(blocked)).toEqual({ version: 1, dismissed: true });

    expect(readTutorialRecord(null)).toBeNull();
    expect(writeTutorialRecord(undefined, { version: 1, dismissed: true })).toBe(false);

    // Throwing localStorage getter returns null instead of aborting boot.
    const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    try {
      expect(safeLocalStorage()).toBeNull();
    } finally {
      if (prevDesc) Object.defineProperty(globalThis, 'localStorage', prevDesc);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    }

    const mem = memoryFallbackStorage();
    expect(mem.getItem('k')).toBeNull();
    mem.setItem('k', 'v');
    expect(mem.getItem('k')).toBe('v');
    expect(UNAVAILABLE_STORAGE.getItem('k')).toBeNull();
    expect(() => UNAVAILABLE_STORAGE.setItem('k', 'v')).toThrow();

    const tiny = memoryStorage(10);
    expect(writeTutorialRecord(tiny, { version: 1, completedAt: 1_700_000_000_000 })).toBe(false);
    expect(markTutorialCompleted(tiny, 1_700_000_000_000)).toEqual({ version: 1, completedAt: 1_700_000_000_000 });
    expect(markTutorialDismissed(tiny)).toEqual({ version: 1, dismissed: true });
    expect(readTutorialRecord(tiny)).toBeNull();
  });
});

describe('첫 방문 3상태 판별 (tutorialEntryState)', () => {
  test('저장 흔적이 없으면 first-visit, 닫음은 dismissed, 완료는 completed', () => {
    const s = memoryStorage();
    expect(tutorialEntryState(s)).toBe('first-visit');

    markTutorialDismissed(s);
    expect(tutorialEntryState(s)).toBe('dismissed');

    markTutorialCompleted(s, 1_700_000_000_000);
    expect(tutorialEntryState(s)).toBe('completed');
  });

  test('기존 observer.runs·observer.callsign 흔적이 있으면 첫 방문 권유를 띄우지 않는다', () => {
    // observer.callsign 존재 (공백/빈 문자열 경계 잠금)
    const withCallsign = memoryStorage();
    withCallsign.setItem('observer.callsign', JSON.stringify('참새12'));
    expect(tutorialEntryState(withCallsign)).toBe('dismissed');

    for (const empty of [JSON.stringify(''), JSON.stringify('   '), 'null', '{bad']) {
      const s = memoryStorage();
      s.setItem('observer.callsign', empty);
      expect(tutorialEntryState(s), empty).toBe('first-visit');
    }

    // observer.runs 존재 (0건 vs 1건 경계 잠금)
    const emptyRuns = memoryStorage();
    emptyRuns.setItem('observer.runs', JSON.stringify([]));
    expect(tutorialEntryState(emptyRuns)).toBe('first-visit');

    const oneRun = memoryStorage();
    oneRun.setItem('observer.runs', JSON.stringify([{ callsign: '참새12' }]));
    expect(tutorialEntryState(oneRun)).toBe('dismissed');

    // callsign이 손상돼도 runs 흔적은 독립적으로 감지한다.
    const mixed = memoryStorage();
    mixed.setItem('observer.callsign', '{broken');
    mixed.setItem('observer.runs', JSON.stringify([{ callsign: '참새12' }]));
    expect(tutorialEntryState(mixed)).toBe('dismissed');

    // 완료 기록은 기존 플레이어 흔적과 dismissed보다 우선한다.
    markTutorialCompleted(withCallsign, 1_700_000_000_000);
    expect(tutorialEntryState(withCallsign)).toBe('completed');
  });

  test('차단·없음 저장소에서는 안전 기본값 first-visit', () => {
    expect(tutorialEntryState(blockedStorage())).toBe('first-visit');
    expect(tutorialEntryState(null)).toBe('first-visit');
    expect(tutorialEntryState(undefined)).toBe('first-visit');
  });
});

describe('튜토리얼 주소 판별·시작 링크', () => {
  test('isTutorialSearch는 ?tutorial=1 정확 일치만 참', () => {
    expect(isTutorialSearch('?tutorial=1')).toBe(true);
    expect(isTutorialSearch('?tutorial=1&timescale=4')).toBe(true);
    expect(isTutorialSearch('?timescale=4&tutorial=1')).toBe(true);
    for (const q of ['', '?', '?tutorial=0', '?tutorial=true', '?tutorial=', '?tutorial=11', '?seed=24']) {
      expect(isTutorialSearch(q), q).toBe(false);
    }
  });

  test('tutorialStartHref는 유효한 ?timescale=만 유지하고 나머지 쿼리는 제거한다', () => {
    expect(tutorialStartHref('')).toBe('?tutorial=1');
    expect(tutorialStartHref('?seed=20261106&scenario=base')).toBe('?tutorial=1');
    expect(tutorialStartHref('?timescale=4')).toBe('?tutorial=1&timescale=4');
    expect(tutorialStartHref('?seed=20261106&timescale=2')).toBe('?tutorial=1&timescale=2');
    expect(tutorialStartHref('?timescale=0.5')).toBe('?tutorial=1&timescale=0.5');
    expect(tutorialStartHref('?timescale=0.25')).toBe('?tutorial=1&timescale=0.25');
    expect(tutorialStartHref('?timescale=1')).toBe('?tutorial=1');
    expect(tutorialStartHref('?timescale=8')).toBe('?tutorial=1');
  });
});

describe('튜토리얼 부팅·인페이지 다시 하기·자동 일시정지 해제 보조', () => {
  test('tutorialGameInit은 setup 시드·기본 포·무풍 기상·훈련 모드로 같은 지형을 사용한다', () => {
    const setup = tutorialOf('mock');
    const terrain = flatTerrain();
    const init = tutorialGameInit(setup, terrain);
    expect(init).toEqual({
      seed: setup.seed,
      seedKind: 'practice',
      scenario: setup.placement.scenario,
      guns: setup.guns,
      weather: setup.weather,
      mode: 'training',
      terrain,
    });
    expect(init.terrain).toBe(terrain);
    expect(Object.hasOwn(init, 'combat')).toBe(false);
  });

  test('shouldLiftTutorialAutoPause는 자동 일시정지 중 eom·repeat·corr 송신에서만 참', () => {
    for (const a of ['eom', 'repeat', 'corr'] as const) {
      expect(shouldLiftTutorialAutoPause(true, { a }), a).toBe(true);
      expect(shouldLiftTutorialAutoPause(false, { a }), `not-paused:${a}`).toBe(false);
    }
    for (const a of ['pick', 'start', 'cam', 'bino', 'lase', 'id', 'call', 'loc', 'desc', 'fire', 'pos', 'move', 'shift', 'mode', 'readback'] as const) {
      expect(shouldLiftTutorialAutoPause(true, { a }), a).toBe(false);
    }
  });

  test('createTutorialResetState는 지형 참조를 유지한 채 판·배속·로그·화면 상태·각본을 모두 초기화한다', () => {
    const setup = tutorialOf('mock');
    const terrain = flatTerrain();
    const reset = createTutorialResetState(setup, terrain, 3);
    expect(reset.game.init.terrain).toBe(terrain);
    expect(reset.game.init.seed).toBe(setup.seed);
    expect(reset.game.init.mode).toBe('training');
    expect(reset.game.sim.state.phase).toBe('prep');
    expect(reset.game.sim.state.tick).toBe(0);
    expect(reset.game.sim.state.picked).toBe(false);
    expect(reset.game.session.log).toEqual([]);
    expect(reset.games).toBe(4);
    expect(reset.result).toBeNull();
    expect(reset.pace).toEqual({ speed: 1, paused: false });
    expect(reset.autoPaused).toBe(false);
    expect(reset.log).toEqual([]);
    expect(reset.started).toBe(false);
    expect(reset.pin).toBeNull();
    expect(reset.transfer).toBeNull();
    expect(reset.held).toBeNull();
    expect(reset.lastHit).toBeUndefined();
    expect(reset.tab).toBe('input');
    expect(reset.progress).toEqual(createTutorialProgress());
  });

  test('createTutorialController는 진입 상태·탭 동기화·다시 하기 스냅샷·자동 일시정지 해제를 일관되게 관리한다', () => {
    const storage = memoryStorage();
    let notified = 0;
    let exited = 0;
    const normal = createTutorialController({
      isTutorial: false,
      setup: null,
      storage,
      isNarrow: () => false,
      notify: () => notified++,
      onAutoPause: () => {},
      onExit: () => exited++,
    });
    expect(normal.active).toBe(false);
    expect(normal.entryState).toBe('first-visit');
    normal.dismissEntry();
    expect(normal.entryState).toBe('dismissed');
    expect(notified).toBe(1);
    expect(readTutorialRecord(storage)).toEqual({ version: 1, dismissed: true });

    const setup = tutorialOf('mock');
    const terrain = flatTerrain();
    let narrow = true;
    const tut = createTutorialController({
      isTutorial: true,
      setup,
      storage,
      isNarrow: () => narrow,
      notify: () => notified++,
      onAutoPause: () => {},
      onExit: () => exited++,
    });
    const reset1 = tut.restart(terrain, 0);
    expect(reset1).not.toBeNull();
    expect(tut.reset.count).toBe(1);
    expect(tut.reset.state).toBe(reset1);
    tut.sync(reset1!.game.sim.state, reset1!.game.session.log, false);
    expect(tut.view).toMatchObject({ step: 'pick-op', target: { kind: 'dom', key: 'tab-map' } });

    tut.setTab('map', reset1!.game.sim.state, reset1!.game.session.log, false);
    expect(tut.view).toMatchObject({ step: 'pick-op', target: { kind: 'map-point', at: 'planned-op' } });
    // Before 작전 개시 nobody is seen: the ring falls back to the platoon's centre (seen members: tutorialController.test.ts).
    expect(reset1!.game.sim.state.platoons[0]!.members.some((m) => m.vis)).toBe(false);
    expect(tut.targetWorld(reset1!.game.sim.state)).toEqual({
      x: reset1!.game.sim.state.platoons[0]!.x,
      y: reset1!.game.sim.state.platoons[0]!.y,
      seen: false,
    });
    expect(tut.lastImpactWorld(reset1!.game.sim.state)).toBeNull();

    narrow = false;
    const reset2 = tut.restart(terrain, reset1!.games);
    expect(tut.reset.count).toBe(2);
    expect(tut.reset.state).toBe(reset2);
    expect(reset2!.games).toBe(2);
    tut.exit();
    expect(exited).toBe(1);
  });
});
