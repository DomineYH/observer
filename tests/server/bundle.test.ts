// The function as it is deployed (#257 §4): the server bundle built with the deploy's own Vite config into a temp folder.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { build } from 'vite';
import { requestOf, submissionOfGolden } from './runs';

/** What api/submit-run.js re-exports, and what the bundle exports beside it for these tests. */
interface Bundle {
  default: { fetch(request: Request): Promise<Response> };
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
