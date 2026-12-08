// 튜토리얼 판 재료 (#224, #233): the fixed game the 튜토리얼 is played on, one per 전장. Kept out of the 배치 목록, so the
// 일일 시나리오, the boards, the 판 정보 카드 and `?scenario=` never see it (ADR 0017 still holds: JSON-ready constants,
// checked in CI only).
import type { GunProfile, Weather } from '@sim';
import { BASE_GUNS } from '../guns';
import type { Placement } from '../placement';
import { TUTORIAL_MOCK } from './mock';
import { TUTORIAL_MUNGYEONG } from './mungyeong';

export * from './script';

export interface TutorialSetup {
  placement: Placement;
  seed: number;
  weather: Weather;
  guns: GunProfile;
  initialSpeed: 1;
}

/** 무풍·표준기온(15 °C) 맑음: no draw, 기상 잔차 0 m, the whole 전장 in sight. */
const CALM: Weather = { visibilityM: 24000, cloudPct: 15, windFromDeg: 0, windSpeedTenthMs: 0, tempTenthC: 150, precipTenthMmH: 0, pressureHpa: 1013, humidityPct: 50 };

// Seed 24, chosen by a probe of seeds 1–30 and locked by tests/acceptance/tutorialMaterial.test.ts: through the
// binoculars at 작전 개시 11 of 30 men are seen on 문경 and 30 of 30 on mock, the first mission's 비표준 조건 오차 is
// 68.4 m on both, and the scripted 판 ends with the platoon 파괴 at tick 3134 (문경) and 3216 (mock). A Map, so no 전장
// name can reach an inherited object key.
const SETUPS = new Map<string, TutorialSetup>([
  ['mungyeong', { placement: TUTORIAL_MUNGYEONG, seed: 24, weather: CALM, guns: BASE_GUNS, initialSpeed: 1 }],
  ['mock', { placement: TUTORIAL_MOCK, seed: 24, weather: CALM, guns: BASE_GUNS, initialSpeed: 1 }],
]);

/** 튜토리얼 판 재료 of a 전장. Throws for a 전장 without one. */
export function tutorialOf(field: string): TutorialSetup {
  const setup = SETUPS.get(field);
  if (!setup) throw new Error(`tutorial ${field}: unknown battlefield`);
  return setup;
}
