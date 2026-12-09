// npm run deploy:check's walk of the static bundle (#258 §5) over a real production build with the real backend: every
// file the build emitted is reached from index.html, the Supabase chunks that only relative imports name included.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { build } from 'vite';
import { assetsIn } from '../deploy/verdicts';

const outDir = mkdtempSync(join(tmpdir(), 'observer-client-'));

beforeAll(async () => {
  // A publishable-shaped value that names no project: the build makes no request.
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.invalid');
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_not-a-key');
  try {
    await build({ configFile: 'vite.config.ts', logLevel: 'warn', build: { outDir, emptyOutDir: true } });
  } finally {
    vi.unstubAllEnvs();
  }
}, 120_000);
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

test('배포 검사의 정적 묶음 걷기는 빌드가 낸 js·css를 모두 읽는다', () => {
  const names = ['index.html'];
  for (const name of names) for (const more of assetsIn(name, readFileSync(join(outDir, name), 'utf8'))) if (!names.includes(more)) names.push(more);
  const emitted = readdirSync(join(outDir, 'assets')).filter((f) => /\.(?:js|css)$/.test(f)).map((f) => `assets/${f}`);
  expect(emitted.some((f) => readFileSync(join(outDir, f), 'utf8').includes('signInAnonymously'))).toBe(true);
  expect(names.slice(1).sort()).toEqual(emitted.sort());
});
