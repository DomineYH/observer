// POST /api/submit-run on Node (#256 §3, #260): the only server file that reads process.env and imports supabase-js.
// Everything it decides is submitRun's; this file wires Supabase and the land, prints the log line, and turns an
// exception into an empty 500.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createClient, isAuthApiError, isAuthSessionMissingError, type SupabaseClient } from '@supabase/supabase-js';
import { terrainHash, type TerrainData } from '@sim';
import { generateTerrain } from '@adapters/mock/terrain';
import { unpackTerrain } from '@adapters/terrainFile/unpack';
import expected from '@adapters/realTerrain/mungyeong/expected.json';
import type { NewRun, RunStore, SubmitLog } from '@server/runStore';
import { submitRun, type SubmitDeps } from '@server/submitRun';

/** Beside the function through vercel.json's includeFiles. */
const MUNGYEONG_FILE = 'src/adapters/realTerrain/mungyeong/terrain.bin';

/** A NewRun as a `runs` row: the columns the function writes, the table derives the rest. */
export const rowOf = (run: NewRun) => ({
  user_id: run.userId,
  created_at: run.createdAt,
  record: run.record,
  missions: run.missions,
  replay: run.replay,
  verified: run.verified,
  daily_ok: run.dailyOk,
  unverified_why: run.unverifiedWhy,
});

/** A store call that failed: its name and the upstream error code, nothing else the upstream error said (#260 §3). */
class StoreFailure extends Error {
  constructor(readonly operation: string, readonly code: unknown) {
    super(operation);
  }
}
const failed = (operation: string, error: { code?: unknown }) => new StoreFailure(operation, error.code);

function supabaseStore(client: SupabaseClient): RunStore {
  return {
    async userOf(token) {
      const { data, error } = await client.auth.getUser(token);
      // Auth refused the token, or its session or user is gone (403 session_not_found); any other failure, its rate limit
      // (429) included, is a 500
      if ((isAuthApiError(error) && (error.status === 401 || error.status === 403)) || isAuthSessionMissingError(error)) return null;
      if (error) throw failed('userOf', error);
      return data.user?.id ?? null;
    },
    async callsignOf(userId) {
      const { data, error } = await client.from('profiles').select('callsign').eq('id', userId).maybeSingle();
      if (error) throw failed('callsignOf', error);
      return data?.callsign ?? null;
    },
    async recentCount(userId, sinceMs) {
      const { count, error } = await client
        .from('runs')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .gte('created_at', new Date(sinceMs).toISOString());
      if (error) throw failed('recentCount', error);
      return count ?? 0;
    },
    async insert(run) {
      const { data, error } = await client.from('runs').insert(rowOf(run)).select('ranked').single();
      if (error) throw failed('insert', error);
      return { ranked: data.ranked };
    },
  };
}

/** The 문경 land, read and checked once; a file that is not the expected land is a broken deploy (500), not `version`. */
let mungyeong: Promise<TerrainData> | undefined;
async function loadMungyeong(): Promise<TerrainData> {
  const land = await unpackTerrain(new Uint8Array(await readFile(join(process.cwd(), MUNGYEONG_FILE))));
  if (land.id !== expected.id || land.version !== expected.version || terrainHash(land) !== expected.hash) {
    throw new Error(`${MUNGYEONG_FILE} is not ${expected.id}@${expected.version} (${expected.hash})`);
  }
  return land;
}

export const terrainOf: SubmitDeps['terrainOf'] = async (header) =>
  header.terrain ? (mungyeong ??= loadMungyeong()) : generateTerrain(header.seed);

/** What console.error gets of an exception: its name, a store call's operation and code, and its frames. Never its message
 * or anything else on it, which may carry the body, a token or row data (#260 §3). */
function printable(e: unknown) {
  if (!(e instanceof Error)) return { error: typeof e };
  const code = (e as { code?: unknown }).code;
  return {
    error: e.name,
    operation: e instanceof StoreFailure ? e.operation : null,
    code: typeof code === 'string' && /^[\w.-]{1,40}$/.test(code) ? code : null,
    stack: (e.stack ?? '').split('\n').filter((l) => /^ {4}at /.test(l)),
  };
}

/** submitRun, its log line printed; an exception is an empty 500 with printable() on console.error. */
export async function handle(request: Request, deps: SubmitDeps): Promise<Response> {
  const received = deps.now();
  try {
    const { response, log } = await submitRun(request, deps);
    console.log(JSON.stringify(log));
    return response;
  } catch (e) {
    console.error(JSON.stringify(printable(e)));
    const log: SubmitLog = { status: 500, why: 'exception', ms: deps.now() - received, ticks: null, kind: null, user: null };
    console.log(JSON.stringify(log));
    return new Response(null, { status: 500 });
  }
}

const url = process.env.SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
const store = url && secret ? supabaseStore(createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } })) : null;

export default { fetch: (request: Request) => handle(request, { store, now: Date.now, terrainOf }) };
export { submitRun };
