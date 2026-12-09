import { describe, expect, test } from 'vitest';
import type { ReplayData } from '@sim';
import { mockWeather } from '@adapters/mock/weather';
import { dailyOk } from './daily';
import { readGolden } from '../../tests/golden/golden';

/** Epoch ms of a KST wall-clock time. */
const kst = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0) => Date.UTC(y, m - 1, d, h - 9, min, s, ms);

// Goldens 4 (mock land, 20261111) and 6 (문경, 20261112) carry their date's 일일 시나리오, the 기본 포 and that day's weather.
const G4 = readGolden('4-desktop-play.json').replay;
const G6 = readGolden('6-real-play.json').replay;

describe('dailyOk: 일일 판정 at the instant received (KST)', () => {
  test('its own day, from 00:00 to the end of the day', async () => {
    expect(await dailyOk(G4, kst(2026, 11, 11, 0, 0, 0, 0))).toBe(true);
    expect(await dailyOk(G4, kst(2026, 11, 11, 12))).toBe(true);
    expect(await dailyOk(G6, kst(2026, 11, 12, 23, 59, 59, 999))).toBe(true);
  });

  test('yesterday until 02:59:59.999 the next day, not at 03:00', async () => {
    expect(await dailyOk(G4, kst(2026, 11, 12, 0, 30))).toBe(true);
    expect(await dailyOk(G4, kst(2026, 11, 12, 2, 59, 59, 999))).toBe(true);
    expect(await dailyOk(G4, kst(2026, 11, 12, 3, 0, 0, 0))).toBe(false);
    expect(await dailyOk(G4, kst(2026, 11, 13, 1))).toBe(false); // two days back, even before 03:00
  });

  test('tomorrow (a clock ahead) is not today', async () => {
    expect(await dailyOk(G4, kst(2026, 11, 10, 23, 59, 59, 999))).toBe(false);
  });

  test('a seed that is no calendar date', async () => {
    // 2026-11-31 does not exist; received the instant it would be "yesterday" of 2026-12-01.
    const weather = await mockWeather.load(20261131, 'daily');
    expect(await dailyOk({ ...G4, seed: 20261131, weather }, kst(2026, 12, 1, 1))).toBe(false);
  });

  test("another day's 일일 시나리오 on the same 전장", async () => {
    // From 20261125 the 문경 candidates are its 기본 시나리오 and the APC one; 20261126 is the APC one's day.
    const seed = 20261126;
    const day = { ...G6, seed, weather: await mockWeather.load(seed, 'daily') };
    const at = kst(2026, 11, 26, 12);
    expect(await dailyOk({ ...day, scenario: { id: 'apc-mungyeong', version: 1 } }, at)).toBe(true);
    expect(await dailyOk(day, at)).toBe(false);
    // The scenario's id alone is not enough: its version too.
    expect(await dailyOk({ ...G6, scenario: { ...G6.scenario, version: G6.scenario.version + 1 } }, kst(2026, 11, 12, 12))).toBe(false);
  });

  test('only the 기본 포, and the weather the seed makes', async () => {
    const at = kst(2026, 11, 11, 12);
    expect(await dailyOk({ ...G4, guns: { id: 'k9', version: 1 } }, at)).toBe(false);
    expect(await dailyOk({ ...G4, guns: { id: 'base', version: 2 } }, at)).toBe(false);
    expect(await dailyOk({ ...G4, weather: await mockWeather.load(0, 'practice', 'clear') }, at)).toBe(false);
    expect(await dailyOk({ ...G4, weather: { ...G4.weather, humidityPct: G4.weather.humidityPct - 1 } }, at)).toBe(false);
  });

  test('a 전장 this build has no 배치 on is not the day\'s game, and does not throw', async () => {
    expect(await dailyOk({ ...G6, terrain: { id: 'cheorwon', version: 1 } }, kst(2026, 11, 12, 12))).toBe(false);
  });

  test('a practice seed is never a daily game', async () => {
    const practice: ReplayData = { ...G4, seedKind: 'practice' };
    expect(await dailyOk(practice, kst(2026, 11, 11, 12))).toBe(false);
  });
});
