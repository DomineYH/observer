// The function as it is deployed (#257 §4): the server bundle built with the deploy's own Vite config into a temp folder.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { build } from 'vite';

const outDir = mkdtempSync(join(tmpdir(), 'observer-bundle-'));
const bundle = join(outDir, 'submit-run.mjs');

beforeAll(async () => {
  const started = performance.now();
  await build({ configFile: 'vite.server.config.ts', logLevel: 'warn', build: { outDir } });
  console.info(`server bundle built in ${Math.round(performance.now() - started)} ms`);
}, 120_000);
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

test('묶음이 만들어진다: one unminified .mjs', () => {
  expect(existsSync(bundle)).toBe(true);
  const code = readFileSync(bundle, 'utf8');
  expect(code).toContain('function submitRun(');
});
