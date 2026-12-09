// The function as it is deployed (#257 §4): the server bundle built with the deploy's own Vite config into a temp folder.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { build } from 'vite';
import { terrainHash, type ReplayData, type TerrainData } from '@sim';
import type { SubmitReply } from '@adapters/index';
import expected from '@adapters/realTerrain/mungyeong/expected.json';
import type { SubmitDeps } from '@server/submitRun';
import { goldenFiles, readGolden } from '../golden/golden';
import { GOLDEN_VERDICTS } from './goldenVerdicts';
import { memoryStore } from './memoryStore';
import { CALLSIGN, TOKEN, USER, requestOf, submissionOfGolden, terrainOf } from './runs';

/** What api/submit-run.js re-exports, and what the bundle exports beside it for these tests. */
interface Bundle {
  default: { fetch(request: Request): Promise<Response> };
  /** The default handler's body with its dependencies given: submitRun, its log line printed, an exception made a 500. */
  handle(request: Request, deps: SubmitDeps): Promise<Response>;
  submitRun(request: Request, deps: SubmitDeps): Promise<{ response: Response }>;
  /** The deployed land lookup: 문경 from the 지형 파일 beside the function, else the mock land from the seed. */
  terrainOf(header: ReplayData): Promise<TerrainData | null>;
}

// 2026-11-11 12:00 KST: golden 4's daily date.
const T = Date.UTC(2026, 10, 11, 3, 0);
const storeOf = () => memoryStore({ [TOKEN]: USER }, { [USER]: CALLSIGN });

/** What the handler printed: the console.log lines (each parsed) and the console.error calls. */
async function printed(run: () => Promise<Response>) {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const response = await run();
    return { response, lines: log.mock.calls.map(([line]) => String(line)), errors: error.mock.calls };
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}

const outDir = mkdtempSync(join(tmpdir(), 'observer-bundle-'));
const bundle = join(outDir, 'submit-run.mjs');
let fn: Bundle;

beforeAll(async () => {
  const started = performance.now();
  await build({ configFile: 'vite.server.config.ts', logLevel: 'warn', build: { outDir } });
  console.info(`server bundle built in ${Math.round(performance.now() - started)} ms`);
  // The server variables are read once, when the module loads: none here, whatever the shell has.
  vi.stubEnv('SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_SECRET_KEY', '');
  fn = (await import(pathToFileURL(bundle).href)) as Bundle;
}, 120_000);
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(outDir, { recursive: true, force: true });
});

test('묶음이 만들어진다: one unminified .mjs', () => {
  expect(existsSync(bundle)).toBe(true);
  const code = readFileSync(bundle, 'utf8');
  expect(code).toContain('function submitRun(');
});

test('변수 없이 기본 핸들러는 503: the bundle loads with its aliases and supabase-js, and answers nothing else', async () => {
  const response = await fn.default.fetch(requestOf(submissionOfGolden('0-empty.json')));
  expect(response.status).toBe(503);
  expect(await response.text()).toBe('');
});

/** The bundle loaded again, with server variables that name no real project: every request goes to the stubbed fetch. */
async function withServer(): Promise<Bundle> {
  vi.stubEnv('SUPABASE_URL', 'https://project.invalid');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'not-a-key');
  try {
    return (await import(`${pathToFileURL(bundle).href}?server`)) as Bundle;
  } finally {
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_SECRET_KEY', '');
  }
}

// What Supabase Auth answers to getUser(jwt) (GoTrue error bodies), and the status the function gives the browser:
// a token Auth refuses — its session or user deleted, or a bad JWT — is 401; Auth itself failing is 500.
test.for([
  ['session_not_found', 403, 401, { code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' }],
  ['bad_jwt', 403, 401, { code: 403, error_code: 'bad_jwt', msg: 'invalid JWT' }],
  ['upstream 503', 503, 500, { message: 'Service Unavailable' }],
  ['over_request_rate_limit', 429, 500, { code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' }],
] as const)('Auth가 %s (%i) → %i', { timeout: 30_000 }, async ([, status, want, body]) => {
  const server = await withServer();
  vi.stubGlobal('fetch', async () => Response.json(body, { status }));
  try {
    const { response, lines } = await printed(() => server.default.fetch(requestOf(submissionOfGolden('0-empty.json'))));
    expect(response.status).toBe(want);
    expect(JSON.parse(lines[0]!).status).toBe(want);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('제출 한도의 창은 꼭 60 000 ms 전의 판도 센다 (.gte): the deployed store asks PostgREST for created_at >= now − 60 s', { timeout: 30_000 }, async () => {
  const server = await withServer();
  const asked: URL[] = [];
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T);
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    asked.push(url);
    if (url.pathname === '/auth/v1/user') return Response.json({ id: USER });
    if (url.pathname === '/rest/v1/profiles') {
      const one = new Headers(init?.headers ?? (input instanceof Request ? input.headers : {})).get('accept')?.includes('object');
      return Response.json(one ? { callsign: CALLSIGN } : [{ callsign: CALLSIGN }]);
    }
    return new Response(null, { status: 500 }); // the count and anything after: this test stops at the window
  });
  try {
    await printed(() => server.default.fetch(requestOf(submissionOfGolden('0-empty.json'))));
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
  const count = asked.find((u) => u.pathname === '/rest/v1/runs');
  expect(count?.searchParams.get('created_at')).toBe(`gte.${new Date(T - 60_000).toISOString()}`);
});

test('요청마다 한 줄: the printed line is the log submitRun returned, and nothing else is printed', { timeout: 30_000 }, async () => {
  const { response, lines, errors } = await printed(() => fn.handle(requestOf(submissionOfGolden('0-empty.json')), { store: storeOf(), now: () => T, terrainOf }));
  expect(response.status).toBe(200);
  expect(lines.map((l) => JSON.parse(l))).toEqual([{ status: 200, why: 'replay', ms: 0, ticks: 400, kind: 'standard', user: USER }]);
  expect(errors).toEqual([]);
});

/** Stands for row data, a body or anything private an upstream error may carry back (#260 §3). */
const MARKER = 'ROW-DATA-7f3c';
const everything = (p: { lines: string[]; errors: unknown[][] }) => [...p.lines, ...p.errors.flat().map((e) => (typeof e === 'string' ? e : JSON.stringify(e) ?? String(e)))].join('\n');

test('예외는 빈 500: one six-key line, and console.error gets the error\'s frames, not its message', { timeout: 30_000 }, async () => {
  const store = { ...storeOf(), insert: () => Promise.reject(new Error(`store down ${MARKER}`)) };
  const p = await printed(() => fn.handle(requestOf(submissionOfGolden('0-empty.json')), { store, now: () => T, terrainOf }));
  expect(p.response.status).toBe(500);
  expect(await p.response.text()).toBe('');
  expect(p.lines).toHaveLength(1);
  expect(Object.keys(JSON.parse(p.lines[0]!)).sort()).toEqual(['kind', 'ms', 'status', 'ticks', 'user', 'why']);
  expect(JSON.parse(p.lines[0]!).status).toBe(500);
  expect(p.errors).toHaveLength(1);
  expect(everything(p)).toContain('    at ');
  for (const secret of [TOKEN, CALLSIGN, MARKER]) expect(everything(p)).not.toContain(secret);
});

test('저장소 오류의 내용은 찍지 않는다: a PostgREST error with row data in it logs its operation and code only', { timeout: 30_000 }, async () => {
  const server = await withServer();
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (url.pathname === '/auth/v1/user') return Response.json({ id: USER });
    if (url.pathname === '/rest/v1/profiles') return Response.json({ callsign: CALLSIGN });
    if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': '*/0' } });
    return Response.json(
      { code: '23514', details: `Failing row contains (${USER}, ${CALLSIGN}, ${MARKER}).`, hint: MARKER, message: `new row violates check ${MARKER}` },
      { status: 400 },
    );
  });
  try {
    const p = await printed(() => server.default.fetch(requestOf(submissionOfGolden('0-empty.json'))));
    expect(p.response.status).toBe(500);
    expect(JSON.parse(p.lines[0]!)).toMatchObject({ status: 500, why: 'exception' });
    expect(p.errors).toHaveLength(1);
    expect(everything(p)).toContain('insert');
    expect(everything(p)).toContain('23514');
    for (const secret of [TOKEN, CALLSIGN, MARKER]) expect(everything(p)).not.toContain(secret);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('문경 지형: the land read through the bundle has its expected id, 판 and 지형 해시', async () => {
  const land = (await fn.terrainOf(readGolden('6-real-play.json').replay))!;
  expect([land.id, land.version, terrainHash(land)]).toEqual([expected.id, expected.version, expected.hash]);
});

test('골든 10종을 묶음에 내면 잰 판정 그대로: 3 verified, 7 replay', () => {
  expect(goldenFiles()).toEqual(Object.keys(GOLDEN_VERDICTS));
});

test.for(Object.entries(GOLDEN_VERDICTS))('골든 %s through the bundle and its own land lookup', { timeout: 30_000 }, async ([file, want]) => {
  const { response } = await fn.submitRun(requestOf(submissionOfGolden(file)), { store: storeOf(), now: () => T, terrainOf: fn.terrainOf });
  expect(response.status).toBe(200);
  const reply = (await response.json()) as SubmitReply;
  expect([reply.unverifiedWhy, reply.dailyOk]).toEqual(want);
});

test('vercel.json: the function it configures and the land it carries are files in the repo, in Seoul, 60 s', () => {
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { regions: string[]; functions: Record<string, { maxDuration: number; includeFiles: string }> };
  expect(vercel.regions).toEqual(['icn1']);
  expect(Object.keys(vercel.functions)).toEqual(['api/submit-run.js']);
  const [entry, { maxDuration, includeFiles }] = Object.entries(vercel.functions)[0]!;
  expect(readFileSync(entry, 'utf8')).toContain("from './_lib/submit-run.mjs'");
  expect(maxDuration).toBe(60);
  expect(includeFiles).toBe('src/adapters/realTerrain/mungyeong/terrain.bin');
  expect(existsSync(includeFiles)).toBe(true);
});
