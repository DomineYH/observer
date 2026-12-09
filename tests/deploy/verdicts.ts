// npm run deploy:check's pass/fail rules (#258 §5, #260 §2): what a request saw → pass, or the reason in one line.
// Pure, so npm test checks them without a deployment (tests/server/deployVerdicts.test.ts).

export type Seen = { status: number; body: string; location?: string };
export type Verdict = { ok: true } | { ok: false; why: string };

const PASS: Verdict = { ok: true };
const fail = (why: string): Verdict => ({ ok: false, why });

/** Without the bypass token the deployment answers with Vercel's login: its 401/403 page or a redirect to vercel.com. */
export function locked(withoutToken: Seen): Verdict {
  const { status, location } = withoutToken;
  if (status === 401 || status === 403) return PASS;
  const host = location && URL.canParse(location) ? new URL(location).hostname : '';
  if (status >= 300 && status < 400 && (host === 'vercel.com' || host.endsWith('.vercel.com'))) return PASS;
  return fail(`토큰 없이 ${status}${location ? ` → ${location}` : ''}: 배포 보호가 꺼져 있다 (Vercel Authentication · All Deployments)`);
}

export const opened = (withToken: Seen): Verdict =>
  withToken.status === 200 ? PASS : fail(`우회 토큰과 함께 ${withToken.status}: 토큰이 틀렸거나 배포가 없다`);

/** A POST without a user token: the function's own 401 has no body; Vercel's login page has one. */
export function functionUp(post: Seen): Verdict {
  if (post.status === 401) return post.body === '' ? PASS : fail('401이 Vercel 로그인 화면이다: 우회 토큰을 확인할 것');
  if (post.status === 503) return fail('503: 서버 변수 없음 (SUPABASE_URL · SUPABASE_SECRET_KEY, Production)');
  if (post.status === 404) return fail('404: 함수가 실리지 않음 (api/submit-run.js, buildCommand)');
  return fail(`뜻밖의 ${post.status}: 사용자 토큰 없는 POST는 401이어야 한다`);
}

/** The bundle files `text` (the file at `name`, from the site root) loads: `assets/…` paths, and the relative imports
 * chunks use for one another. */
export function assetsIn(name: string, text: string): string[] {
  const absolute = text.match(/assets\/[\w.-]+\.(?:js|css)/g) ?? [];
  const relative = [...text.matchAll(/["'`](\.{1,2}\/[\w./-]+\.(?:js|css))["'`]/g)].map(([, spec]) => new URL(spec!, `https://site/${name}`).pathname.slice(1));
  return [...new Set([...absolute, ...relative])];
}

// The prefix alone is not a key: supabase-js itself contains "sb_secret_" to tell key kinds apart.
const SECRET = /sb_secret_[A-Za-z0-9_-]{8,}/;

export function noSecret(files: { name: string; text: string }[]): Verdict {
  if (files.length === 0) return fail('정적 묶음의 파일을 하나도 읽지 못했다');
  const leaked = files.filter((f) => SECRET.test(f.text)).map((f) => f.name);
  return leaked.length === 0 ? PASS : fail(`비밀 키가 정적 묶음에 있다: ${leaked.join(', ')} — 키를 새로 낼 것`);
}

function json(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

/** PostgREST refused for lack of privilege (42501): not a constraint, not a bad key, not 0 rows done. */
export function refused(write: Seen): Verdict {
  const code = (json(write.body) as { code?: unknown } | undefined)?.code;
  if ((write.status === 401 || write.status === 403) && code === '42501') return PASS;
  return fail(`publishable 키의 쓰기가 권한으로 막히지 않았다: ${write.status} ${write.body.slice(0, 80)}`);
}

/** With the publishable key `runs` reads as empty (owner-read only) and a write is refused. */
export function runsClosed(read: Seen, write: Seen): Verdict {
  const rows = json(read.body);
  if (read.status !== 200 || !Array.isArray(rows)) return fail(`runs 읽기 ${read.status}: 표가 없다 (db push 했는지)`);
  if (rows.length > 0) return fail('publishable 키로 runs의 줄이 읽힌다: 행 수준 보안을 확인할 것');
  return refused(write);
}

export function boardOpen(rpc: Seen): Verdict {
  if (rpc.status === 200 && Array.isArray(json(rpc.body))) return PASS;
  return fail(`board_rows ${rpc.status}: publishable 키로 보드를 부를 수 없다 (db push · grant execute)`);
}

/** A Supabase request that could not connect or got a 5xx may be a Free project paused after 7 idle days. */
export function maybePaused(supabaseError: unknown): string | null {
  const status = (supabaseError as Partial<Seen> | null)?.status;
  return typeof status === 'number' && status < 500 ? null : '프로젝트가 멈췄을 수 있다 — 대시보드에서 깨울 것';
}

/** The bypass header goes to the deployment's own origin and nowhere else. */
export const headersFor = (url: string, deployUrl: string, bypass: string): Record<string, string> =>
  new URL(url).origin === new URL(deployUrl).origin ? { 'x-vercel-protection-bypass': bypass } : {};
