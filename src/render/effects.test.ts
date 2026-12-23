import { describe, expect, test } from 'vitest';
import type { FieldEffect, ReadonlySimState } from '@sim';
import { presetWeather } from '@adapters/mock/weather';
import { flatTerrain } from '../../tests/acceptance/terrain';
import { drawEffects } from './effects';
import { eyeAt, focalOf } from './projection';
import { atmosphere } from './shade';
import { createViewBuffers } from './voxel';

const W = 640;
const HAZE = { ...presetWeather('haze'), windSpeedTenthMs: 0 };
const BG = atmosphere(HAZE).fog[0];
const eye = eyeAt(flatTerrain({ n: 800 }), { x: 320, y: 320 });

/** The red channel's extremes after drawing a burst `d` m north, `ticks` after it was made, on a fog-coloured view. */
function red(d: number, ticks: number, over: Partial<FieldEffect> = {}) {
  const buf = createViewBuffers(W);
  const fog = atmosphere(HAZE).fog;
  for (let i = 0; i < buf.pix.length; i++) buf.pix[i] = fog[i % 4] ?? 255;
  const e: FieldEffect = { kind: 'burst', x: 320, y: 320 + d, gz: 100, tick: 0, life: 320, pid: -1, small: false, vt: false, tiny: false, vis: true, ...over };
  const s = { tick: ticks, effects: [e] } as unknown as ReadonlySimState;
  drawEffects(buf, { eye, h: 0, focal: focalOf(W, true), cx: W / 2, hor: (W * 9) / 32 }, s, HAZE);
  const reds = buf.pix.filter((_, i) => i % 4 === 0);
  return { max: reds.reduce((a, b) => Math.max(a, b)), min: reds.reduce((a, b) => Math.min(a, b)) };
}

describe('박무 속 먼 탄착 (#279)', () => {
  for (const vt of [false, true])
    for (const d of [3800, 4500])
      test(`${d} m${vt ? ' 접근신관' : ''}: 섬광과 연기가 안개 배경과 구별된다`, () => {
        expect.soft(red(d, 0, { vt }).max - BG, 'flash').toBeGreaterThan(40);
        for (const ticks of [30, 60, 80]) expect.soft(BG - red(d, ticks, { vt }).min, `${ticks}`).toBeGreaterThan(18);
      });

  test('보지 못한 탄착은 그리지 않는다', () => {
    for (const ticks of [0, 30]) expect(red(4500, ticks, { vis: false })).toEqual({ max: BG, min: BG });
  });
});
