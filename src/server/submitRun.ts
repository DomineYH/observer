// The submit function (#253): refuses what an honest client cannot make, keeps everything else with its 일일 판정 and
// 재생 검증, and answers with the kept row. Web Request in, Response and the request's log line out; it logs nothing itself.
import { validateReplay, type GameRecord, type ReplayData, type TerrainData } from '@sim';
import type { MissionSummary } from '@adapters/index';
import { RECORD_KEYS, isMission, isObject, isRecord } from '@adapters/runFormat';
import type { RunKind, RunStore, SubmitLog } from './runStore';

/** The largest body read, in bytes (#253 §4). */
export const MAX_BODY = 2 * 1024 * 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 3;
const INT32_MIN = -0x80000000;
const INT32_MAX = 0x7fffffff;

export interface SubmitDeps {
  /** null: the server variables are missing. */
  store: RunStore | null;
  now(): number;
  /** The land the header names (none = the mock land from the seed); null when this server has no such land. */
  terrainOf(header: ReplayData): Promise<TerrainData | null>;
}

const kindOf = (r: GameRecord): RunKind => (r.mode === 'training' ? 'training' : r.seedKind === 'practice' ? 'practice' : r.mode);

/** isRecord, and strictly so: no other key, every number an int32 integer except roundsPerUnit (one decimal, OQ-2). */
const isExactRecord = (x: unknown): x is GameRecord =>
  isRecord(x) &&
  Object.keys(x).length === RECORD_KEYS.length &&
  RECORD_KEYS.every((k) => {
    const v = x[k];
    if (typeof v !== 'number') return true;
    return k === 'roundsPerUnit' ? v >= 0 && v <= INT32_MAX : Number.isInteger(v) && v >= INT32_MIN && v <= INT32_MAX;
  });

type Parsed = { record: GameRecord; missions: MissionSummary[]; replay: ReplayData };

function parse(body: Record<string, unknown>): Parsed | null {
  const replay = validateReplay(body.replay);
  const { record, missions } = body;
  if (!replay.ok || !isExactRecord(record) || !Array.isArray(missions) || !missions.every(isMission)) return null;
  return { record, missions, replay: replay.data };
}

function readJson(bytes: ArrayBuffer): Record<string, unknown> | null {
  try {
    const x: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return isObject(x) ? x : null;
  } catch {
    return null;
  }
}

export async function submitRun(request: Request, deps: SubmitDeps): Promise<{ response: Response; log: SubmitLog }> {
  const received = deps.now();
  const log: SubmitLog = { status: 0, why: null, ms: 0, ticks: null, kind: null, user: null };
  const answer = (status: number, why: string | null, body: unknown = null) => {
    Object.assign(log, { status, why, ms: deps.now() - received });
    const response = body === null ? new Response(null, { status }) : Response.json(body, { status });
    return { response, log };
  };

  if (request.method !== 'POST') return answer(405, 'method');
  const { store } = deps;
  if (!store) return answer(503, 'env');
  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const user = token ? await store.userOf(token) : null;
  if (!user) return answer(401, 'token');
  log.user = user;
  const callsign = await store.callsignOf(user);
  if (callsign === null) return answer(403, 'profile');
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_BODY) return answer(413, 'size');
  const body = readJson(bytes);
  if (!body) return answer(400, 'json');
  if ((await store.recentCount(user, received - RATE_WINDOW_MS)) >= RATE_LIMIT) return answer(429, 'rate');
  const run = parse(body);
  if (!run) return answer(400, 'format');
  log.ticks = run.replay.totalTicks;
  log.kind = kindOf(run.record);
  throw new Error('not built yet');
}
