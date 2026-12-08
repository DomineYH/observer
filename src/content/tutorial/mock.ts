import type { Placement } from '../placement';

/** 튜토리얼 배치 on the mock 전장, the 문경 배치's 짝: `base`'s ground (1번 고지, battery, 고정점, 전선, 아군 진지, 중앙
 * 접근로 B) with one 적 보병 소대 on B from the start, no mortar and no 증원. Outside the 배치 목록. */
export const TUTORIAL_MOCK: Placement = {
  scenario: {
    id: 'tutorial-mock',
    version: 1,
    plannedOp: { x: 5120, y: 1800 }, // 1번 고지
    battery: { x: 4200, y: -4600 },
    fixedPoint: { x: 5000, y: 5500 },
    frontY: 3650,
    friends: [
      { x: 4350, y: 3380 },
      { x: 5150, y: 3460 },
      { x: 5950, y: 3380 },
    ],
    supplyRoad: 1,
    routes: {
      B: [{ x: 5050, y: 6600 }, { x: 5000, y: 5000 }, { x: 5150, y: 3460 }],
    },
    nais: [{ x: 5050, y: 6150, r: 450, conf: 'high' }],
    intelRoutes: [{ route: 'B', conf: 'high' }],
    timeLimitS: 2400, // 40분
    units: [{ type: 'inf', route: 'B', t0: 0 }], // 적 1소대
    reinforcements: [],
  },
  briefing: {
    name: '튜토리얼',
    blurb: '한 접근로. 보병 1개 소대. 40분.',
    plannedOp: '1번 고지',
    enemy: '적 보병 1개 소대가 중앙 접근로를 따라 아군 2소대 진지 방향으로 이동 중.',
    nais: ['중앙 안부 — 적 보병 소대 출발 지점'],
    routes: { B: '중앙 접근로' },
    conf: { high: '높음', medium: '보통', low: '낮음' },
    mission: '1번 고지에 관측소를 점령하고, 접근하는 적 보병 소대를 찾아 화력을 유도한다.',
    caution: '파란 점선은 아군 전선(이동 한계선). 1번 고지에서는 적에게 발각되지 않는다.',
  },
  terrain: { id: 'mock', version: 1 },
};
