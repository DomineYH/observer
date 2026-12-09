// Submissions and requests for the submit tests, built from the goldens in the test (no fixture of their own).
import { createSim, type ReplayData, type TerrainData } from '@sim';
import type { Submission } from '@adapters/index';
import { submissionOf } from '@app/records';
import { contentOf } from '@content/lookup';
import { readGolden } from '../golden/golden';
import { terrainOf as goldenLand } from '../golden/land';

/** The golden land a header names, made once per land (the deployed function keeps its lands too). */
const lands = new Map<string, Promise<TerrainData>>();
export const terrainOf = (d: ReplayData): Promise<TerrainData> => {
  const key = d.terrain ? `${d.terrain.id}@${d.terrain.version}` : `mock:${d.seed}`;
  if (!lands.has(key)) lands.set(key, goldenLand(d));
  return lands.get(key)!;
};

export const TOKEN = 'token-of-hawk';
export const USER = 'user-hawk';
export const CALLSIGN = '매';

/** A golden as the browser would submit it: its 판 기록 and 재생 자료, no 임무 요약 (they are not compared). */
export function submissionOfGolden(file: string): Submission {
  const g = readGolden(file);
  return { callsign: CALLSIGN, record: g.record, missions: [], replay: g.replay };
}

/** The golden's game played on to its end: its inputs, then no input until the game ends. `header` changes the golden's
 * header first (e.g. its mode). */
export async function finished(file: string, header: Partial<ReplayData> = {}): Promise<Submission> {
  const d = { ...readGolden(file).replay, ...header };
  const { scenario, guns, combat } = contentOf(d);
  const terrain = await terrainOf(d);
  const init = { ...d, terrain, scenario, guns, combat: d.mode === 'combat' ? combat : undefined };
  const sim = createSim(init);
  let i = 0;
  while (sim.state.phase !== 'ended') {
    const start = i;
    while (i < d.inputs.length && d.inputs[i]!.t === sim.state.tick) i++;
    sim.step(d.inputs.slice(start, i));
  }
  return submissionOf(CALLSIGN, sim, init, d.inputs);
}

/** The request the browser sends: POST with the bearer token and the JSON body. */
export const requestOf = (body: unknown, init: { token?: string | null; method?: string } = {}): Request => {
  const { token = TOKEN, method = 'POST' } = init;
  return new Request('https://observer.test/api/submit-run', {
    method,
    headers: token === null ? {} : { authorization: `Bearer ${token}` },
    ...(method === 'GET' ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
};
