import { describe, expect, test } from 'vitest';
import type { ReadonlySimState, Weather } from '@sim';
import { presetWeather } from '@adapters/mock/weather';
import { flatTerrain } from '../../tests/acceptance/terrain';
import { eyeAt, focalOf } from './projection';
import { atmosphere } from './shade';
import { drawSprites, spritesOf, type SpriteContext } from './sprites';

const flat = flatTerrain({ n: 800 });
const eye = eyeAt(flat, { x: 320, y: 320 });
const HAZE = presetWeather('haze');
const FOG = presetWeather('fog');

/** The sprites of one vehicle `d` m north of the post. */
function veh(d: number, w: Weather, vis = true) {
  const q = { kind: 'veh', x: 320, y: 320 + d, ph: 0, prone: false, vis };
  const s = { tick: 0, friendlies: [], truck: null, platoons: [{ type: 'apc', state: 'approach', moving: false, dir: 0, members: [q] }] };
  return spritesOf(s as unknown as ReadonlySimState, { eye, h: 0, focal: focalOf(640, true), cx: 320, hor: 180 }, flat, w);
}
const exp = (d: number, w: Weather) => 1 - Math.exp((-3.912 / w.visibilityM) * d);

describe('안개 속 물체의 윤곽 (#279)', () => {
  test('박무 3807 m의 차량은 안개색 70%까지만 섞여 배경과 구별된다', () => {
    const list = veh(3807, HAZE);
    expect(list).toHaveLength(1);
    expect(list[0]!.fz).toBeCloseTo(0.7, 5);
    const fills: string[] = [];
    const c: SpriteContext = {
      fillStyle: '', strokeStyle: '', lineWidth: 1,
      fillRect: () => void fills.push(c.fillStyle as string),
      beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {}, arc: () => {}, fill: () => {},
    };
    const fog = atmosphere(HAZE).fog;
    drawSprites(c, list, 1, true, 1, fog);
    const body = Number(/\d+/.exec(fills[0]!)![0]);
    expect(fog[0] - body).toBeGreaterThanOrEqual(30);
  });

  test('상한에 닿지 않는 거리는 그대로이고 안 보이는 차량은 없다', () => {
    expect(veh(3807, presetWeather('clear'))[0]!.fz).toBeCloseTo(exp(3807, presetWeather('clear')), 5);
    expect(veh(600, FOG)[0]!.fz).toBeCloseTo(exp(600, FOG), 5);
    expect(veh(1400, FOG)[0]!.fz).toBeCloseTo(0.7, 5);
    expect(veh(3807, HAZE, false)).toEqual([]);
  });
});
