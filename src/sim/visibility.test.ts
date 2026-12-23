import { describe, expect, test } from 'vitest';
import { presetWeather } from '@adapters/mock/weather';
import { init, START } from '../../tests/acceptance/init';
import { flatTerrain } from '../../tests/acceptance/terrain';
import { createSim } from './sim';
import type { FieldEffect, Member, SimState, Weather } from './types';
import { updateVisibility } from './visibility';

const HAZE = presetWeather('haze');
const FOG = presetWeather('fog');
const flat = flatTerrain({ n: 800 });
const OP = { x: 320, y: 320 };

/** A fresh started state: the post at OP, binoculars up, no effects. */
function state(): SimState {
  const sim = createSim(init(1, flat));
  sim.step([START]);
  const s = structuredClone(sim.state) as SimState;
  s.op = { ...OP };
  s.bino = true;
  s.effects = [];
  return s;
}

/** An effect `d` m north of the post, made at `tick`. */
const effect = (tick: number, d: number, kind: FieldEffect['kind'] = 'burst'): FieldEffect => ({
  kind, x: OP.x, y: OP.y + d, gz: 100, tick, life: 320, pid: -1, small: false, vt: false, tiny: false, vis: false,
});

/** Whether the simulation sees a new effect `d` m away. */
function seen(w: Weather, d: number, { kind = 'burst' as FieldEffect['kind'], t = flat, bino = true } = {}) {
  const s = state();
  s.bino = bino;
  s.effects = [effect(s.tick, d, kind)];
  updateVisibility(s, t, w, false);
  return s.effects[0]!.vis;
}

describe('탄착 가시 (#279)', () => {
  test('박무: 탄착은 약 4.6 km까지 보인다', () => {
    const at = [3800, 3807, 4000, 4500, 4700];
    expect(at.map((d) => seen(HAZE, d))).toEqual([true, true, true, true, false]);
  });

  test('이번 틱의 판정과 전체 재판정이 같은 한계를 쓴다', () => {
    const s = state();
    s.effects = [effect(s.tick - 1, 4500), effect(s.tick, 4500)];
    updateVisibility(s, flat, HAZE, false);
    expect(s.effects.map((e) => e.vis)).toEqual([false, true]);
    updateVisibility(s, flat, HAZE, true);
    expect(s.effects.map((e) => e.vis)).toEqual([true, true]);
  });

  test('짙은 안개(2.5 km 이하)의 한계는 그대로다', () => {
    expect([1400, 1500, 2300, 2500, 2501, 3800].map((d) => seen(FOG, d))).toEqual([true, false, false, false, false, false]);
    expect(seen({ ...FOG, visibilityM: 2501 }, 1500)).toBe(true); // just past the limit of dense fog
  });

  test('능선 뒤와 눈에 작은 탄착은 보이지 않는다', () => {
    const ridge = flatTerrain({ n: 800 });
    for (let j = 252; j < 262; j++) {
      ridge.ground.fill(300, j * ridge.n, (j + 1) * ridge.n);
      ridge.surface.fill(300, j * ridge.n, (j + 1) * ridge.n);
    }
    expect(seen(HAZE, 4500, { t: ridge })).toBe(false);
    expect(seen(HAZE, 4500, { bino: false })).toBe(false);
  });

  test('먼지·사격 연기·사람·차량은 종전 한계다', () => {
    for (const [d, want] of [[3000, true], [4000, false]] as const) {
      expect(seen(HAZE, d, { kind: 'dust' }), `dust ${d}`).toBe(want);
      expect(seen(HAZE, d, { kind: 'muzzle' }), `muzzle ${d}`).toBe(want);
      const s = state();
      const q = (kind: Member['kind']): Member => ({ ...s.platoons[0]!.members[0]!, kind, x: OP.x, y: OP.y + d, prone: false, alive: true, vis: false });
      s.platoons = [{ ...s.platoons[0]!, state: 'approach', members: [q('man'), q('veh')] }];
      s.truck = { path: [], i: 0, dirn: 1, x: OP.x, y: OP.y + d, wait: 0, moving: false, dir: 0, dustTick: 0, vis: false };
      updateVisibility(s, flat, HAZE, true);
      expect([...s.platoons[0]!.members, s.truck].map((m) => m.vis), `${d}`).toEqual([want, want, want]);
    }
    const s = state();
    s.platoons = [{ ...s.platoons[0]!, state: 'approach', members: [{ ...s.platoons[0]!.members[0]!, kind: 'tube', x: OP.x, y: OP.y + 1550, prone: false, alive: true }] }];
    updateVisibility(s, flat, FOG, true);
    expect(s.platoons[0]!.members[0]!.vis).toBe(false);
  });
});
