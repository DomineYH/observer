// 튜토리얼 판 재료 (#233): the 문경 배치 and its mock 짝, each with its fixed seed, checked on its own 전장's 지형.
import { describe, expect, test } from 'vitest';
import { BASE_GUNS } from '@content/guns';
import { tutorialOf } from '@content/tutorial';

const FIELDS = ['mungyeong', 'mock'] as const;

for (const field of FIELDS) {
  const setup = tutorialOf(field);
  const sc = setup.placement.scenario;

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
  });
}

test('튜토리얼: 재료가 없는 전장은 이름을 대며 거부한다', () => {
  expect(() => tutorialOf('nowhere')).toThrow('tutorial nowhere: unknown battlefield');
  expect(() => tutorialOf('constructor')).toThrow('tutorial constructor: unknown battlefield');
});
