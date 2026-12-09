// The submit function (#253): refuses what an honest client cannot make, keeps everything else with its 일일 판정 and
// 재생 검증, and answers with the kept row. Web Request in, Response and the request's log line out; it logs nothing itself.
import { SIM_VERSION, STEP_MS, replayRecord, validateReplay, type GameRecord, type ReplayData, type TerrainData } from '@sim';
import { contentOf } from '@content/lookup';
import { inRange } from '@content/range';
import type { MissionSummary, ReplayHeader, SubmitReply, UnverifiedWhy } from '@adapters/index';
import { RECORD_KEYS, isMission, isObject, isRecord } from '@adapters/runFormat';
import { dailyOk } from './daily';
import type { RunKind, RunStore, SubmitLog } from './runStore';

/** The largest body read, in bytes: #253 §4 raised to 4 MiB by the measured 입력 기록 sizes, under Vercel's 4.5 MB. */
const MAX_BODY = 4 * 1024 * 1024;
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

/** 재생 검증 (#253 rows 8–11): null for a 검증된 기록, else why not. Replays without yielding (the sim's buffers are global). */
async function whyUnverified({ record, replay }: Parsed, terrainOf: SubmitDeps['terrainOf']): Promise<UnverifiedWhy | null> {
  if (replay.simVersion !== SIM_VERSION) return 'version';
  let content: ReturnType<typeof contentOf>;
  try {
    content = contentOf(replay);
  } catch {
    return 'version';
  }
  const want = replay.terrain ?? { id: 'mock', version: 1 };
  const terrain = await terrainOf(replay);
  if (!terrain || terrain.id !== want.id || terrain.version !== want.version) return 'version';
  const { scenario, guns, combat } = content;
  // Bounds the replay's CPU before it starts.
  if (!inRange(scenario, guns) || replay.totalTicks > (scenario.timeLimitS * 1000) / STEP_MS) return 'replay';
  let played: ReturnType<typeof replayRecord>;
  try {
    played = replayRecord(replay, terrain, scenario, guns, combat);
  } catch {
    return 'replay';
  }
  if (played.ignored !== 0 || !played.ended) return 'replay';
  return RECORD_KEYS.every((k) => played.record[k] === record[k]) ? null : 'mismatch';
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
  const daily = await dailyOk(run.replay, received);
  const why = await whyUnverified(run, deps.terrainOf);
  const createdAt = new Date(received).toISOString();
  const { ranked } = await store.insert({ userId: user, createdAt, ...run, verified: why === null, dailyOk: daily, unverifiedWhy: why });
  const header: ReplayHeader & { inputs?: unknown } = { ...run.replay };
  delete header.inputs;
  const reply: SubmitReply = { callsign, record: run.record, missions: run.missions, replay: header, createdAt, ranked, dailyOk: daily, unverifiedWhy: why };
  return answer(200, why, reply);
}
