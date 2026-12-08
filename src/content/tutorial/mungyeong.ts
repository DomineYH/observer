import type { Point } from '@sim';
import type { Placement } from '../placement';

const line = (...xy: [number, number][]): Point[] => xy.map(([x, y]) => ({ x, y }));

/** 튜토리얼 배치 on 문경 지형 2판: `base-mungyeong`'s ground (posts in the 벌채 원, battery, 고정점, 전선, 아군 진지, 보급
 * 도로) with one 적 보병 소대 from the start, no mortar and no 증원. Its B is `base-mungyeong`'s 중앙 접근로 from (5600,
 * 4680) on, 1.7 km: the first point the planned post sees a standing man on (the 1.3 km before it lie out of sight). The
 * planned post lies 3.4 km behind the 전선, past three 발각 반경, so the post is never found or fired on. Outside the
 * 배치 목록. */
export const TUTORIAL_MUNGYEONG: Placement = {
  scenario: {
    id: 'tutorial-mungyeong',
    version: 1,
    plannedOp: { x: 6340, y: 660 }, // 1번 고지
    reserveOps: line([5400, 1380], [8010, 870]),
    battery: { x: 5420, y: -5740 },
    fixedPoint: { x: 6220, y: 4360 },
    frontY: 4050,
    friends: line([4580, 3250], [6490, 3410], [7180, 3800]),
    supplyRoad: 28,
    routes: {
      B: line([5600, 4680], [5640, 4610], [5690, 4330], [5880, 4330], [5960, 4100], [6040, 3940], [6200, 3700], [6220, 3600], [6250, 3510], [6490, 3410]),
    },
    nais: [{ x: 5600, y: 4680, r: 250, conf: 'high' }], // where the platoon sets off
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
    nais: ['중앙 접근로 북쪽 — 적 보병 소대 출발 지점'],
    routes: { B: '중앙 접근로' },
    conf: { high: '높음', medium: '보통', low: '낮음' },
    mission: '1번 고지에 관측소를 점령하고, 접근하는 적 보병 소대를 찾아 화력을 유도한다.',
    caution: '파란 점선은 아군 전선(이동 한계선). 1번 고지에서는 적에게 발각되지 않는다.',
  },
  terrain: { id: 'mungyeong', version: 2 },
};
