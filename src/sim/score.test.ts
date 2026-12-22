// 점수 변동 내역 (#284): every change of the score is logged with its reason, tick and signed points.
import { expect, test } from 'vitest';
import { init, START } from '../../tests/acceptance/init';
import { flatTerrain } from '../../tests/acceptance/terrain';
import { readGolden } from '../../tests/golden/golden';
import { landOf } from '../../tests/golden/land';
import { announceDanger } from './danger';
import { updatePlatoon } from './enemy';
import { lose } from './exposure';
import { applyId, updateIntel } from './intel';
import { atan2 } from './math';
import { judge } from './lethality';
import { enemyFire, friendlyRound, runLossAct } from './losses';
import type { Ctx } from './procedure';
import { report } from './report';
import { createStreams } from './rng';
import { createSim } from './sim';
import { EYE_HEIGHT } from './terrain';
import type { Mission, Platoon, ScoreReason, SimState } from './types';

const TICK = 1234;
const terrain = flatTerrain({ n: 256 });
const FRIEND = { x: 1280, y: 1200 };

/** A started game at tick 1234 and what the modules need beside its state. */
function game(seed = 7) {
  const sim = createSim(init(seed, terrain));
  sim.step([START]);
  const s = sim.state as SimState;
  s.tick = TICK;
  const rng = createStreams(seed);
  const ctx: Ctx = {
    ...rng,
    frontY: 0,
    mortarFrom: [],
    terrain,
    battery: { x: 0, y: 0 },
    guns: init(seed).guns,
    residual: { x: 0, y: 0 },
    say: () => {},
    landed: () => {},
    note: () => {},
    friends: [FRIEND],
  };
  return { s, ctx };
}

const logged = (reason: ScoreReason, delta: number, count?: number) => ({ tick: TICK, reason, delta, ...(count === undefined ? {} : { count }) });
const sum = (s: SimState) => s.scoreLog.reduce((a, e) => a + e.delta, 0);
/** Kills the first `share` of the unit's members. */
const kill = (p: Platoon, share: number) => p.members.forEach((q, i) => (q.alive = i >= Math.ceil(p.members.length * share)));
const men = (s: SimState) => s.friendlies.filter((q) => q.alive).length;
const infantry = (s: SimState) => {
  const pid = s.platoons.findIndex((p) => p.type === 'inf');
  const p = s.platoons[pid]!;
  p.assaultTick = -1;
  p.state = 'approach';
  return { p, pid };
};

test('점수 내역: 새 판은 비어 있다', () => {
  expect(createSim(init(7)).state.scoreLog).toEqual([]);
});

test('점수 내역: 탐지 +10, 적정 확인 +20', () => {
  const { s } = game();
  const { p } = infantry(s);
  const q = p.members[0]!;
  Object.assign(q, { x: s.op.x, y: s.op.y + 500, vis: true, prone: false });
  s.bino = true;
  s.aim = { az: 0, el: 0 };
  const el = Math.round((atan2(0.9 - EYE_HEIGHT, 500) * 32000) / Math.PI);
  expect(applyId(s, terrain, init(7).weather, [0, el])).toBe(true);
  p.intel.stage = 2;
  p.intel.prog = 1e9;
  updateIntel(s, init(7).weather);
  expect(s.scoreLog).toEqual([logged('found', 10), logged('sized', 20)]);
  expect(sum(s)).toBe(s.score);
});

test('점수 내역: 같은 틱의 적 무력화 +100 · 조기 격퇴 +50, 이어서 적 파괴 +50', () => {
  const { s } = game();
  const { p } = infantry(s);
  kill(p, 0.4);
  judge(s, p);
  expect(s.scoreLog).toEqual([logged('broken', 100), logged('early', 50)]);
  kill(p, 0.8);
  judge(s, p);
  expect(s.scoreLog.slice(2)).toEqual([logged('destroyed', 50)]);
  expect(sum(s)).toBe(s.score);
});

test('점수 내역: 무력화를 거치지 않은 적 파괴 +150', () => {
  const { s } = game();
  const { p } = infantry(s);
  p.assaultTick = 0; // already assaulting: no 조기 격퇴
  kill(p, 0.8);
  judge(s, p);
  expect(s.scoreLog).toEqual([logged('destroyed', 150)]);
});

test('점수 내역: 전과 보고 일치 +30, 불일치 -20', () => {
  const { s } = game();
  const mission = () => ({ target: 0, kills: [], score: 0 }) as unknown as Mission;
  report(s, mission(), 'ineffective'); // nobody has fallen: true
  report(s, mission(), 'destroyed');
  expect(s.scoreLog).toEqual([logged('report_right', 30), logged('report_wrong', -20)]);
  expect(sum(s)).toBe(s.score);
});

test('점수 내역: 위험근접 미선언 -30', () => {
  const { s } = game();
  announceDanger(s, { dangerMissed: true, dangerClose: true, phase: 'adjust' } as Mission, () => {});
  expect(s.scoreLog).toEqual([logged('danger_missed', -30)]);
  expect(sum(s)).toBe(s.score);
});

test('점수 내역: 진지 돌파 -300, 적 직사화기 사격 -3', () => {
  const { s, ctx } = game();
  const { p, pid } = infantry(s);
  const goal = p.path.at(-1)!;
  Object.assign(p, { state: 'assault', assaultTick: TICK, x: goal.x, y: goal.y, wp: p.path.length - 1 });
  updatePlatoon(s, ctx, pid);
  const other = s.platoons[pid === 0 ? 1 : 0]!;
  Object.assign(other, { type: 'apc', state: 'support', nextFire: 0, t0: 0 });
  updatePlatoon(s, ctx, pid === 0 ? 1 : 0);
  expect(s.scoreLog).toEqual([logged('overrun', -300), logged('apc_fire', -3)]);
  expect(sum(s)).toBe(s.score);
});

test('점수 내역: 관측반 전투 불능 -400, 한 번만', () => {
  const { s, ctx } = game();
  lose(s, ctx, 'mortar');
  lose(s, ctx, 'mortar');
  expect(s.scoreLog).toEqual([logged('observer_lost', -400)]);
  expect(sum(s)).toBe(s.score);
});

test('점수 내역: 같은 틱의 박격포 피탄 -5 와 아군 손실', () => {
  const land = (at?: { x: number; y: number }) => {
    const { s, ctx } = game();
    if (at) for (const q of s.friendlies) Object.assign(q, at);
    s.shells.push({ pos: 0, at: TICK });
    runLossAct(s, ctx, 'shell');
    return s;
  };
  const burst = land().effects.at(-1)!; // the same seed lands on the same spot
  const before = men(land({ x: 0, y: 0 }));
  const s = land({ x: burst.x, y: burst.y });
  const k = before - men(s);
  expect(k).toBeGreaterThan(0);
  expect(s.scoreLog).toEqual([logged('mortar_shell', -5), logged('friendly_loss_mortar', -10 * k, k)]);
  expect(sum(s)).toBe(s.score);
});

test('점수 내역: 같은 틱의 아군 근접 탄착 -200 과 아군 손실, 손실이 없으면 손실 항목도 없다', () => {
  const { s, ctx } = game();
  for (const q of s.friendlies) Object.assign(q, FRIEND);
  const before = men(s);
  friendlyRound(s, ctx, FRIEND.x, FRIEND.y);
  const k = before - men(s);
  expect(k).toBeGreaterThan(0);
  expect(s.scoreLog).toEqual([logged('friendly_hit', -200), logged('friendly_loss_ours', -10 * k, k)]);
  expect(sum(s)).toBe(s.score);
  friendlyRound(s, ctx, FRIEND.x, FRIEND.y + 50); // within 70 m of the position, beyond 30 m of every man
  expect(s.scoreLog.slice(2)).toEqual([logged('friendly_hit', -200)]);
});

test('점수 내역: 적 사격의 아군 손실, 쓰러진 사람이 없으면 항목도 없다', () => {
  const { s, ctx } = game();
  const { p } = infantry(s);
  enemyFire(s, ctx.ai, p, 0, 399); // nobody falls at this range on this draw
  expect(men(s)).toBe(s.friendlies.length);
  expect(s.scoreLog).toEqual([]);
  for (let i = 0; i < 100_000 && !s.scoreLog.length; i++) enemyFire(s, ctx.ai, p, 0, 0);
  const k = s.friendlies.length - men(s);
  expect(s.scoreLog).toEqual([logged('friendly_loss_fire', -10 * k, k)]);
  expect(sum(s)).toBe(s.score);
});

test.each(['1-grid-eom.json', '2-polar-move.json', '6-real-play.json', '8-combat.json'])(
  '점수 내역: %s 을 다시 두는 내내 합이 점수와 같다',
  async (file) => {
    const { replay: data } = readGolden(file);
    const { terrain, scenario, guns, combat } = await landOf(data);
    const sim = createSim({ ...data, scenario, guns, terrain, combat: data.mode === 'combat' ? combat : undefined });
    let seen = 0;
    let total = 0;
    let i = 0;
    for (let t = 0; t < data.totalTicks; t++) {
      const from = i;
      while (data.inputs[i]?.t === t) i++;
      sim.step(data.inputs.slice(from, i));
      for (const e of sim.state.scoreLog.slice(seen)) total += e.delta;
      seen = sim.state.scoreLog.length;
      if (total !== sim.state.score) expect.fail(`tick ${sim.state.tick}: log ${total}, score ${sim.state.score}`);
    }
    expect(seen).toBeGreaterThan(0);
  },
  60_000,
);
