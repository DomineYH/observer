// 튜토리얼 판 재료 (#224, #233): the fixed game the 튜토리얼 is played on, one per 전장. Kept out of the 배치 목록, so the
// 일일 시나리오, the boards, the 판 정보 카드 and `?scenario=` never see it (ADR 0017 still holds: JSON-ready constants,
// checked in CI only).
import type { GunProfile, Weather } from '@sim';
import { BASE_GUNS } from '../guns';
import type { Placement } from '../placement';
import { TUTORIAL_MOCK } from './mock';
import { TUTORIAL_MUNGYEONG } from './mungyeong';

export interface TutorialSetup {
  placement: Placement;
  seed: number;
  weather: Weather;
  guns: GunProfile;
  initialSpeed: 1;
}

/** 무풍·표준기온(15 °C) 맑음: no draw, 기상 잔차 0 m, the whole 전장 in sight. */
const CALM: Weather = { visibilityM: 24000, cloudPct: 15, windFromDeg: 0, windSpeedTenthMs: 0, tempTenthC: 150, precipTenthMmH: 0, pressureHpa: 1013, humidityPct: 50 };

// Each seed is chosen and locked by tests/acceptance/tutorialMaterial.test.ts: the platoon seen at once, the first
// mission's 비표준 조건 오차 within 55–85 m, the scripted game through to 사후강평.
// A Map, so no 전장 name can reach an inherited object key.
const SETUPS = new Map<string, TutorialSetup>([
  ['mungyeong', { placement: TUTORIAL_MUNGYEONG, seed: 1, weather: CALM, guns: BASE_GUNS, initialSpeed: 1 }],
  ['mock', { placement: TUTORIAL_MOCK, seed: 1, weather: CALM, guns: BASE_GUNS, initialSpeed: 1 }],
]);

/** 튜토리얼 판 재료 of a 전장. Throws for a 전장 without one. */
export function tutorialOf(field: string): TutorialSetup {
  const setup = SETUPS.get(field);
  if (!setup) throw new Error(`tutorial ${field}: unknown battlefield`);
  return setup;
}
