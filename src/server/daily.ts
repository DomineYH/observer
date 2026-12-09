// 일일 판정 (#255): whether a daily game is the day's, by the server's clock at the instant the run was received.
import { BASE_GUNS } from '@content/guns';
import { PLACEMENTS } from '@content/lookup';
import type { ReplayHeader } from '@adapters/index';
import { mockWeather } from '@adapters/mock/weather';
import { dailyScenario, dailySeed, kstDate } from '@app/seed';

/** 늦은 제출 허용 시간: yesterday's game counts until 03:00 KST. */
const LATE_MS = 3 * 3600e3;

const seedAt = (ms: number) => {
  const { y, m, d } = kstDate(ms);
  return dailySeed(y, m, d);
};

/** A daily seed of today, or of yesterday before 03:00 (both real dates); that date's 일일 시나리오 on the header's 전장, the
 * 기본 포 and the weather the seed makes. The mode is not looked at. */
export async function dailyOk(h: ReplayHeader, received: number): Promise<boolean> {
  if (h.seedKind !== 'daily' || (h.seed !== seedAt(received) && h.seed !== seedAt(received - LATE_MS))) return false;
  // A 전장 this build has no 배치 on (a newer client's, say) has no 일일 시나리오: dailyScenario gives undefined.
  const scenario = dailyScenario(h.seed, h.terrain?.id ?? 'mock', PLACEMENTS)?.scenario;
  if (scenario?.id !== h.scenario.id || scenario.version !== h.scenario.version) return false;
  if (h.guns.id !== BASE_GUNS.id || h.guns.version !== BASE_GUNS.version) return false;
  const weather = await mockWeather.load(h.seed, 'daily');
  return (Object.keys(weather) as (keyof typeof weather)[]).every((k) => weather[k] === h.weather[k]);
}
