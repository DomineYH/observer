// 튜토리얼 판 재료 (#233): the 문경 배치 and its mock 짝, each with its fixed seed, checked on its own 전장's 지형 — the
// committed 문경 지형 파일 unpacked with the app's unpackTerrain, or the mock generator at the tutorial seed (the app
// makes the mock land from the game's seed). The 판 is played as a training-mode player would: binoculars on at 작전
// 개시, the grid of the platoon as the map shows it, the 수정값 제안 sent with 다음 효력사, then 임무끝.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { createSim, toGrid, type Input, type Point, type TerrainData } from '@sim';
import { MIL } from '@sim/ballistics';
import { atan2 } from '@sim/math';
import { unpackTerrain } from '@adapters/terrainFile/unpack';
import { generateTerrain } from '@adapters/mock/terrain';
import { BASE_GUNS } from '@content/guns';
import { contentOf, PLACEMENTS } from '@content/lookup';
import { inRange } from '@content/range';
import { tutorialOf, type TutorialSetup } from '@content/tutorial';
import { dailyCandidates, dailyScenario, placementFor } from '@app/seed';
import { corrDraft, deviation, suggestion } from '@ui/correction';
import { answered, desc, EOM, untilImpact, untilSaid, untilTaken } from './mission';

const FIELDS = ['mungyeong', 'mock'] as const;
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

const terrainOf = async (field: string, seed: number): Promise<TerrainData> =>
  field === 'mock' ? generateTerrain(seed) : unpackTerrain(new Uint8Array(readFileSync(`src/adapters/realTerrain/${field}/terrain.bin`)));

/** The scripted 판: what the player sees at 작전 개시, the first mission's 비표준 조건 오차, and the state it ends in. */
async function play(setup: TutorialSetup) {
  const sc = setup.placement.scenario;
  const terrain = await terrainOf(setup.placement.terrain.id, setup.seed);
  const sim = createSim({ seed: setup.seed, seedKind: 'practice', scenario: sc, guns: setup.guns, weather: setup.weather, mode: 'training', terrain });
  const p = sim.state.platoons[0]!;
  sim.step([{ a: 'start', v: [sc.plannedOp.x, sc.plannedOp.y] }]);
  sim.step([{ a: 'bino', v: [1] }]);
  const seenAtStart = p.members.filter((m) => m.vis).length;

  untilSaid(sim, 'observer', 'radio_check_reply');
  untilTaken(sim, { a: 'call', v: ['adjust'] });
  const bias: Point = { ...sim.state.missions[0]!.bias };
  answered(sim, 'call');
  const g = toGrid(p.x, p.y, terrain.grid);
  untilTaken(sim, { a: 'loc', v: ['grid', g.e, g.n] });
  answered(sim, 'loc');
  untilTaken(sim, desc(3, 'none', 'ready', 0, 'infantry', 'moving', 'platoon'));
  answered(sim, 'desc');
  untilImpact(sim);
  const dir = (Math.round(atan2(p.x - sim.state.op.x, p.y - sim.state.op.y) * MIL) + 6400) % 6400;
  const help = suggestion(deviation(sim.state)).form!;
  untilTaken(sim, corrDraft({ ...help, direction: String(dir), next: 'ffe' }, sim.state.missions[0]!)!.input as Input);
  untilTaken(sim, EOM('neutralized'));
  for (let k = 0; k < 400 && sim.state.phase !== 'ended'; k++) sim.step([]);
  return { seenAtStart, bias, state: sim.state, limitTicks: sc.timeLimitS * 20 };
}

for (const field of FIELDS) {
  const setup = tutorialOf(field);
  const sc = setup.placement.scenario;
  const played = play(setup);

  describe(`튜토리얼 판 재료 ${field}`, () => {
    test('튜토리얼: 무풍·15 °C 맑은 기상, 기본 포, 시작 배속 ×1', () => {
      expect(setup.weather).toMatchObject({ windSpeedTenthMs: 0, tempTenthC: 150, visibilityM: 24000 });
      expect(setup.guns).toBe(BASE_GUNS);
      expect(setup.initialSpeed).toBe(1);
      expect(Number.isInteger(setup.seed)).toBe(true);
      expect(setup.placement.terrain.id).toBe(field);
    });

    test('튜토리얼: 한 접근로의 적 보병 1소대뿐, 박격포·증원 없음, 40분', () => {
      expect(sc.units).toEqual([{ type: 'inf', route: expect.any(String), t0: 0 }]);
      expect(sc.reinforcements).toEqual([]);
      expect(sc.timeLimitS).toBe(2400);
    });

    test('튜토리얼: JSON으로 옮겼다 되돌려도 같다', () => {
      expect(JSON.parse(JSON.stringify(setup))).toEqual(setup);
    });

    test('튜토리얼: 판 전 사거리 검사 — 기본 포의 사거리 안', () => {
      expect(inRange(sc, BASE_GUNS)).toBe(true);
    });

    test('튜토리얼: 작전 개시 직후 계획 관측소에서 적 보병이 보인다', async () => {
      expect((await played).seenAtStart).toBeGreaterThan(0);
    }, 30_000);

    test('튜토리얼: 첫 사격 임무의 비표준 조건 오차는 55–85 m', async () => {
      const { x, y } = (await played).bias;
      expect(Math.hypot(x, y)).toBeGreaterThan(55);
      expect(Math.hypot(x, y)).toBeLessThan(85);
    }, 30_000);

    test('튜토리얼: 표준 각본 입력으로 발각 없이 사후강평까지 간다', async () => {
      const { state, limitTicks } = await played;
      expect(state.phase).toBe('ended');
      expect(state.tick).toBeLessThan(limitTicks); // ended by the platoon down, not by the 작전 시간 한도
      expect(['broken', 'destroyed']).toContain(state.platoons[0]!.state);
      expect(state.compromised).toBe(-1);
    }, 30_000);
  });
}

test('튜토리얼: 문경 관측소는 모두 지금의 벌채 원 안', () => {
  const { scenario } = tutorialOf('mungyeong').placement;
  const posts = [scenario.plannedOp, ...(scenario.reserveOps ?? [])];
  expect(scenario.plannedOp).toEqual({ x: 6340, y: 660 });
  for (const file of ['terrain/mungyeong/header.json', 'terrain/mungyeong/config.json']) {
    const clearings: { x: number; y: number; r: number }[] = json(file).clearings;
    for (const p of posts) expect(clearings.some((c) => Math.hypot(p.x - c.x, p.y - c.y) <= c.r), `${file} (${p.x}, ${p.y})`).toBe(true);
  }
});

test('튜토리얼: 재료가 없는 전장은 이름을 대며 거부한다', () => {
  expect(() => tutorialOf('nowhere')).toThrow('tutorial nowhere: unknown battlefield');
  expect(() => tutorialOf('constructor')).toThrow('tutorial constructor: unknown battlefield');
});

describe('튜토리얼 배치는 일반 작전에 끼어들지 않는다', () => {
  const tutorials = FIELDS.map((f) => tutorialOf(f).placement);
  const ids = tutorials.map((p) => p.scenario.id);
  // 2026-11-25 (apc-mungyeong's 일일 시작일) to a day well past M5
  const dates = [20261124, 20261125, 20261126, 20261208, 20270101, 20301231];

  test('튜토리얼: 배치 목록(판 정보 카드의 시나리오 고르기)에 없다', () => {
    for (const p of tutorials) expect(PLACEMENTS).not.toContain(p);
    for (const id of ids) expect(PLACEMENTS.map((p) => p.scenario.id)).not.toContain(id);
  });

  test('튜토리얼: 찾기 함수는 튜토리얼 시나리오를 모른다', () => {
    for (const p of tutorials) expect(() => contentOf({ scenario: p.scenario, guns: BASE_GUNS })).toThrow(`scenario ${p.scenario.id}: unknown id`);
  });

  test('튜토리얼: 일일 후보(보드의 시나리오 탭)와 일일 시나리오에 들지 않는다', () => {
    for (const field of FIELDS)
      for (const date of dates) {
        const candidates = dailyCandidates(date, field, PLACEMENTS).map((p) => p.scenario.id);
        for (const id of ids) expect(candidates).not.toContain(id);
        expect(ids).not.toContain(dailyScenario(date, field, PLACEMENTS).scenario.id);
      }
  });

  test('튜토리얼: ?scenario=로 고를 수 없다', () => {
    for (const field of FIELDS) {
      const first = PLACEMENTS.find((p) => p.terrain.id === field)!;
      for (const id of ids) expect(placementFor(`?scenario=${id}`, 7, 'practice', field, PLACEMENTS)).toBe(first);
    }
  });
});
