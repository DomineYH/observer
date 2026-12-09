// npm run deploy:check (#258 §5, docs/deploy.md): the private deployment, after each production deploy, from the owner's
// computer. Only reads and refused writes: it stores nothing on the deployment or in Supabase, so it can be re-run any time.
import { expect, test } from 'vitest';
import { boardOpen, functionUp, headersFor, locked, maybePaused, noSecret, opened, refused, runsClosed, type Seen, type Verdict } from './verdicts';

const NAMES = ['OBSERVER_DEPLOY_URL', 'VERCEL_AUTOMATION_BYPASS_SECRET', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY'] as const;
const missing = NAMES.filter((n) => !process.env[n]);
if (missing.length > 0) throw new Error(`변수가 없다: ${missing.join(', ')} — 셸이나 .env.deploy.local에 넣을 것 (docs/deploy.md)`);
const env = process.env as Record<(typeof NAMES)[number], string>;
const DEPLOY = env.OBSERVER_DEPLOY_URL;

const pass = (v: Verdict) => expect(v.ok ? 'ok' : v.why).toBe('ok');

/** One request as seen; the bypass header only if it goes to the deployment (headersFor). Redirects are not followed. */
async function see(url: string, init: RequestInit = {}, bypass = env.VERCEL_AUTOMATION_BYPASS_SECRET): Promise<Seen> {
  const res = await fetch(url, { ...init, redirect: 'manual', headers: { ...init.headers, ...(bypass ? headersFor(url, DEPLOY, bypass) : {}) } });
  return { status: res.status, body: await res.text(), location: res.headers.get('location') ?? undefined };
}

/** A PostgREST request with the publishable key; no connection or a 5xx may be a paused project. */
async function supabase(path: string, init: RequestInit = {}): Promise<Seen> {
  const url = new URL(`/rest/v1/${path}`, env.SUPABASE_URL).href;
  const headers = { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json', ...init.headers };
  const s = await see(url, { ...init, headers }).catch((e: unknown) => {
    throw new Error(`${String(e)}: ${maybePaused(e)}`, { cause: e });
  });
  const paused = maybePaused(s);
  if (paused) throw new Error(`${s.status}: ${paused}`);
  return s;
}

test('배포 보호: 토큰 없이 Vercel 로그인으로 막히고 토큰과 함께 열린다', async () => {
  pass(locked(await see(DEPLOY, {}, '')));
  pass(opened(await see(DEPLOY)));
});

test('/api/submit-run: 사용자 토큰 없는 POST에 함수가 401로 답한다', async () => {
  pass(functionUp(await see(new URL('/api/submit-run', DEPLOY).href, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })));
});

test('정적 묶음 어디에도 비밀 키가 없다', async () => {
  const index = await see(DEPLOY);
  pass(opened(index));
  const files = [{ name: 'index.html', text: index.body }];
  const ASSET = /assets\/[\w.-]+\.(?:js|css)/g;
  const names = [...new Set(index.body.match(ASSET))];
  // Chunks name the chunks they load; the list grows while it is walked.
  for (const name of names) {
    const s = await see(new URL(name, DEPLOY).href);
    expect(s.status, name).toBe(200);
    files.push({ name, text: s.body });
    for (const more of s.body.match(ASSET) ?? []) if (!names.includes(more)) names.push(more);
  }
  pass(noSecret(files));
});

test('publishable 키: runs는 비어 읽히고 넣기·고치기·지우기는 권한으로 막힌다', async () => {
  const read = await supabase('runs?select=id&limit=1');
  // Bodies that no row could take, so even a wrong grant stores nothing.
  pass(runsClosed(read, await supabase('runs', { method: 'POST', body: '{}', headers: { prefer: 'return=minimal' } })));
  pass(runsClosed(read, await supabase('runs?id=eq.0', { method: 'PATCH', body: '{"verified":true}' })));
  pass(runsClosed(read, await supabase('runs?id=eq.0', { method: 'DELETE' })));
  pass(refused(await supabase('profiles?id=eq.00000000-0000-0000-0000-000000000000', { method: 'DELETE' })));
});

test('publishable 키: board_rows로 보드를 읽는다', async () => {
  pass(boardOpen(await supabase('rpc/board_rows', { method: 'POST', body: JSON.stringify({ p_mode: 'standard', p_scenario: 'base', p_board: 'total' }) })));
});
