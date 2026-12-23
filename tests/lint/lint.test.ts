import { globSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ESLint } from 'eslint';

const ROOT = new URL('../..', import.meta.url).pathname;
const eslint = new ESLint({ cwd: ROOT });

const ENV_NAMES = ['VITE_OBSERVER_BACKEND', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'];

/** What `source` reads from the build environment that is not one of ENV_NAMES: other VITE_ names, and any
 * import.meta.env not followed by `.` and one of them (computed, aliased or spread reads hide the name). */
function otherEnvReads(source: string): string[] {
  const names = (source.match(/\bVITE_\w+/g) ?? []).filter((n) => !ENV_NAMES.includes(n));
  const reads = (source.match(new RegExp(`import\\.meta\\.env\\b(?!\\.(?:${ENV_NAMES.join('|')})\\b).{0,20}`, 'g')) ?? []).map((r) => `읽기: ${r}`);
  return [...names, ...reads];
}

/** Rule ids reported for `code` as if it lived at `filePath`. */
async function rulesFor(filePath: string, code: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result!.messages.map((m) => m.ruleId);
}

const BANNED: [string, string][] = [
  ['Math.random()', 'no-restricted-syntax'],
  ['Math.sin(1)', 'no-restricted-syntax'],
  ['Math.cos(1)', 'no-restricted-syntax'],
  ['Math.tan(1)', 'no-restricted-syntax'],
  ['Math.atan2(1, 2)', 'no-restricted-syntax'],
  ['Math.exp(1)', 'no-restricted-syntax'],
  ['Math.log(2)', 'no-restricted-syntax'],
  ['Math.pow(2, 3)', 'no-restricted-syntax'],
  ['Math.hypot(3, 4)', 'no-restricted-syntax'],
  ['Date.now()', 'no-restricted-globals'],
  ['new Date()', 'no-restricted-globals'],
  ['performance.now()', 'no-restricted-globals'],
  ['setTimeout(() => 0, 1)', 'no-restricted-globals'],
  ['requestAnimationFrame(() => 0)', 'no-restricted-globals'],
  ['window.innerWidth', 'no-restricted-globals'],
  ['document.title', 'no-restricted-globals'],
  ['navigator.language', 'no-restricted-globals'],
  ['globalThis.x', 'no-restricted-globals'],
  ['2 ** 3', 'no-restricted-syntax'],
  ['let x = 2; x **= 2', 'no-restricted-syntax'],
  ['for (const k in {}) k', 'no-restricted-syntax'],
  // Key-order iteration, not only for...in.
  ['const x = { a: 1 }; for (const k of Object.keys(x)) k', 'no-restricted-syntax'],
  ['Object.values({ a: 1 }).reduce((s, v) => s + v, 0)', 'no-restricted-syntax'],
  ['const e = [...Object.entries({})]; e', 'no-restricted-syntax'],
  ['Object.getOwnPropertyNames({}).forEach(() => 0)', 'no-restricted-syntax'],
  ['Reflect.ownKeys({}).map(String)', 'no-restricted-syntax'],
  ['const O = Object; O.keys({})', 'no-restricted-syntax'],
  // Math through an alias, destructuring or a computed member.
  ['const m = Math; m.random()', 'no-restricted-syntax'],
  ['const { random } = Math; random()', 'no-restricted-syntax'],
  ["const k = 'random'; Math[k]()", 'no-restricted-syntax'],
  // Math is an allowlist: any member outside it is banned, including ones that hand out Math itself.
  ['const m = Math.valueOf() as unknown as { random(): number }; m.random()', 'no-restricted-syntax'],
  ['Math.hypot(1, 2)', 'no-restricted-syntax'],
];

describe('린트', () => {
  test('린트: 금지 규칙 자기 검사', async () => {
    for (const [code, rule] of BANNED) {
      expect(await rulesFor('src/sim/__probe__.ts', `export {}; ${code};`), code).toContain(rule);
      // The mock terrain generator follows the same bans.
      expect(await rulesFor('src/adapters/mock/terrain/__probe__.ts', `export {}; ${code};`), code).toContain(rule);
      // So does the 지형 파일 code it shares the cell hash with.
      expect(await rulesFor('src/adapters/terrainFile/__probe__.ts', `export {}; ${code};`), code).toContain(rule);
      // Outside the simulation the same code is allowed.
      expect(await rulesFor('src/app/__probe__.ts', `export {}; ${code};`), code).not.toContain(rule);
    }
    const allowed = [
      'export const f = (a: number) => Math.imul(a, 3) + Math.sqrt(a) + Math.floor(a) + Math.fround(a) + Math.PI;',
      'export const g = (a: number) => Math.ceil(a) + Math.round(a) + Math.trunc(a) + Math.abs(a) + Math.min(a, 1) + Math.max(a, 1) + Math.sign(a) + Math.clz32(a);',
      // Counting keys does not depend on their order.
      'export const n = (x: object) => Object.keys(x).length + (Object.hasOwn(x, "a") ? 1 : 0);',
    ];
    for (const code of allowed) expect(await rulesFor('src/sim/__probe__.ts', code), code).toEqual([]);
  }, 30000);

  test('린트: 점수는 score.ts만 바꾼다', async () => {
    const writes = [
      's.score = 0', 'state.score += 10', 's.score -= 5', 's.score *= 2', 's.score /= 2', 's.score %= 2', 's.score **= 2',
      's.score &&= 1', 's.score++', '--s.score', "s['score'] += 1", "s['score']++",
      '[s.score] = [1]', '({ a: s.score } = { a: 1 })', '[...s.score] = [1]',
      's.score--', '[s.score = 0] = [1]', '({ points: s.score = 0 } = { points: 1 })', 's[`score`] += 1', 's[`score`]++',
    ];
    const banned = async (file: string, code: string) =>
      (await eslint.lintText(`export {}; ${code};`, { filePath: file }))[0]!.messages.some((m) => m.message.includes('addScore'));
    for (const code of writes)
      for (const file of ['src/sim/__probe__.ts', 'src/sim/radio/__probe__.ts', 'src/sim/report.ts'])
        expect(await banned(file, code), `${file}: ${code}`).toBe(true);
    // The one writer, and 임무's own 점수 in report.ts.
    for (const code of writes) expect(await banned('src/sim/score.ts', code), code).toBe(false);
    for (const code of ['m.score += 5', '[m.score = 0] = [1]']) expect(await rulesFor('src/sim/report.ts', `export {}; ${code};`), code).toEqual([]);
    for (const code of ["m['score'] += 5", 'm[`score`] += 5']) expect(await banned('src/sim/report.ts', code), code).toBe(true);
    expect(await banned('src/sim/__probe__.ts', 'm.score += 5')).toBe(true);
    // Reading the 점수 stays allowed.
    expect(await rulesFor('src/sim/__probe__.ts', 'export {}; const a = [s.score]; a[s.score] = s.score; o = { score: s.score }; [o = s.score] = a; o = a[`score`];')).toEqual([]);
    // The two exceptions keep the other bans.
    for (const file of ['src/sim/score.ts', 'src/sim/report.ts'])
      for (const code of ['Math.random()', "import('../../terrain/x')"])
        expect(await rulesFor(file, `export {}; ${code};`), `${file}: ${code}`).toContain('no-restricted-syntax');
  }, 30000);

  test('린트: 모듈 의존 자기 검사', async () => {
    const forbidden: [string, string][] = [
      ['src/sim/__probe__.ts', "import { x } from '@content/scenario';"],
      ['src/sim/__probe__.ts', "import { useState } from 'react';"],
      ['src/sim/__probe__.ts', "import { x } from '../app/main';"],
      ['src/sim/radio/__probe__.ts', "import { x } from '../../ui/x';"],
      ['src/content/__probe__.ts', "import { createSim } from '@sim';"],
      ['src/content/__probe__.ts', "import { x } from '@ui/x';"],
      ['src/adapters/__probe__.ts', "import { x } from '@render/x';"],
      ['src/adapters/__probe__.ts', "import { x } from '@sim/math';"],
      ['src/render/__probe__.ts', "import { x } from '@ui/x';"],
      ['src/render/__probe__.ts', "import { x } from '@content/x';"],
      ['src/ui/__probe__.ts', "import { x } from '@app/main';"],
      ['src/ui/__probe__.ts', "import { x } from '@adapters/mock/account';"],
      ['src/ui/__probe__.ts', "import { createSim } from '@sim';"],
      ['src/ui/__probe__.ts', "import { x } from '../render/x';"],
      // Non-normalised or deep relative paths that leave the module.
      ['src/sim/__probe__.ts', "import { x } from '.././content/scenario';"],
      ['src/sim/__probe__.ts', "import { x } from '../../src/content/scenario';"],
      ['src/sim/__probe__.ts', "import { x } from './sub/../../content/scenario';"],
      ['src/sim/sub/__probe__.ts', "import { x } from '../../content/scenario';"],
      ['src/sim/sub/deep/__probe__.ts', "import { x } from '../../../app/main';"],
      ['src/ui/sub/__probe__.ts', "import { x } from '../../app/main';"],
      ['src/ui/__probe__.ts', "import type { X } from '@sim/../app/main';"],
      // render depends on sim only; content and adapters on sim types only.
      ['src/render/__probe__.ts', "import { readFile } from 'node:fs';"],
      ['src/render/__probe__.ts', "import { useState } from 'react';"],
      ['src/content/__probe__.ts', "import { useState } from 'react';"],
      ['src/adapters/__probe__.ts', "import { readFile } from 'node:fs';"],
      ['src/adapters/mock/terrain/__probe__.ts', "import { next } from '@sim/rng';"],
      // The server function: no screen, no drawing, of the assembly point only the seed rules, of the mocks only the weather.
      ['src/server/__probe__.ts', "import { x } from '@ui/x';"],
      ['src/server/__probe__.ts', "import { x } from '@render/x';"],
      ['src/server/__probe__.ts', "import { x } from '@app/main';"],
      ['src/server/__probe__.ts', "import { x } from '@app/seeds';"],
      ['src/server/__probe__.ts', "import { x } from '@adapters/mock/account';"],
      ['src/server/__probe__.ts', "import { x } from '../app/seed';"],
    ];
    for (const [file, code] of forbidden) {
      expect(await rulesFor(file, code), `${file}: ${code}`).toContain('@typescript-eslint/no-restricted-imports');
    }
    const allowed: [string, string][] = [
      ['src/sim/__probe__.ts', "import { next } from './rng'; export { next };"],
      ['src/sim/radio/__probe__.ts', "import { next } from '../rng'; export { next };"],
      ['src/content/__probe__.ts', "import type { Scenario } from '@sim'; export type { Scenario };"],
      ['src/adapters/mock/terrain/__probe__.ts', "import { x } from '@sim/math'; export { x };"],
      ['src/render/__probe__.ts', "import { createSim } from '@sim'; import type { Sim } from '@sim'; import { y } from './y'; export { createSim, y }; export type { Sim };"],
      ['src/render/sub/__probe__.ts', "import { y } from '../y'; export { y };"],
      ['src/sim/sub/deep/__probe__.ts', "import { next } from '../../rng'; export { next };"],
      ['src/ui/__probe__.ts', "import type { Sim } from '@sim'; import { x } from '@render/x'; import { y } from '@content/y'; import type { Account } from '@adapters/account'; import { useState } from 'react'; export { x, y, useState }; export type { Sim, Account };"],
      ['src/app/__probe__.ts', "import { a } from '@adapters/mock/account'; import { b } from '@ui/b'; import { c } from '@sim'; export { a, b, c };"],
      ['src/server/__probe__.ts', "import { a } from '@sim'; import { b } from '@content/lookup'; import { c } from '@adapters/runFormat'; import { d } from '@app/seed'; import { e } from '@adapters/mock/weather'; import { f } from './f'; export { a, b, c, d, e, f };"],
    ];
    for (const [file, code] of allowed) expect(await rulesFor(file, code), `${file}: ${code}`).toEqual([]);
  });

  test('린트: remote.ts만 supabase-js를 가져온다', async () => {
    const code = "import { createClient } from '@supabase/supabase-js'; export { createClient };";
    for (const file of ['src/adapters/__probe__.ts', 'src/adapters/supabase/__probe__.ts', 'src/adapters/supabase/account.ts', 'src/adapters/mock/__probe__.ts'])
      expect(await rulesFor(file, code), file).toContain('@typescript-eslint/no-restricted-imports');
    expect(await rulesFor('src/adapters/supabase/remote.ts', code)).toEqual([]);
    // The exception is that one package: the rest of the adapters' limits still hold there.
    expect(await rulesFor('src/adapters/supabase/remote.ts', "import { readFile } from 'node:fs'; export { readFile };")).toContain('@typescript-eslint/no-restricted-imports');
    expect(await rulesFor('src/adapters/supabase/remote.ts', "import { createSim } from '@sim'; export { createSim };")).toContain('@typescript-eslint/no-restricted-imports');
  });

  test('린트: 앱 소스는 지형 가공 폴더를 가져오지 않는다', async () => {
    const PACK = 'terrain/pipeline/rules/pack';
    const forbidden: [string, string][] = [
      ...['sim', 'content', 'adapters', 'render', 'ui', 'app'].map((m): [string, string] => [`src/${m}/__probe__.ts`, `import { packTerrain } from '../../${PACK}';`]),
      ['src/ui/__probe__.ts', `import type { X } from '../../${PACK}';`],
      ...['app', 'ui'].flatMap((m) =>
        [PACK, `@${PACK}`, `/${PACK}`].map((path): [string, string] => [`src/${m}/__probe__.ts`, `import { packTerrain } from '${path}';`]),
      ),
    ];
    for (const [file, code] of forbidden) {
      expect(await rulesFor(file, code), `${file}: ${code}`).toContain('@typescript-eslint/no-restricted-imports');
    }
    // Every file under src and every import form: dynamic import(), the entry beside the modules, unit tests.
    const bypasses: [string, string][] = [
      ['src/app/a.ts', `const x = import('../../${PACK}'); export { x };`],
      ['src/app/a.ts', `const x = import(\`../../${PACK}\`); export { x };`],
      ['src/app/a.ts', `const x = import('${PACK}'); export { x };`],
      ['src/sim/a.ts', `const x = import('../../${PACK}'); export { x };`],
      ['src/render/a.ts', `const x = import('../../${PACK}'); export { x };`],
      ['src/main.ts', `import { packTerrain } from '../${PACK}'; export { packTerrain };`],
      ['src/main.ts', `export { packTerrain } from '../${PACK}';`],
      ['src/app/check.test.ts', `import { packTerrain } from '../../${PACK}'; export { packTerrain };`],
      ['src/ui/radio/check.test.ts', `export { packTerrain } from '../../../${PACK}';`],
    ];
    for (const [file, code] of bypasses) expect(await rulesFor(file, code), `${file}: ${code}`).not.toEqual([]);
    // Unit tests still reach their fixtures under tests/, and a dynamic import inside a module still works.
    expect(await rulesFor('src/app/check.test.ts', "import { x } from '../../tests/acceptance/init'; export { x };")).toEqual([]);
    expect(await rulesFor('src/app/a.ts', "const x = import('./b'); export { x };")).toEqual([]);
    // The processing side reuses the app's 풀기, 지형 해시 and 피복 목록 instead of a second copy.
    const reuse = "import { COVER, terrainHash } from '@sim'; import { unpackTerrain } from '@adapters/terrainFile/unpack'; export { COVER, terrainHash, unpackTerrain };";
    expect(await rulesFor('terrain/pipeline/rules/__probe__.ts', reuse)).toEqual([]);
  });

  test('린트: 가공 규칙 코드의 결정성 묶음', async () => {
    for (const [code, rule] of BANNED) {
      expect(await rulesFor('terrain/pipeline/rules/__probe__.ts', `export {}; ${code};`), code).toContain(rule);
      expect(await rulesFor('terrain/pipeline/rules/sub/__probe__.ts', `export {}; ${code};`), code).toContain(rule);
      // The fetch stage beside the rules needs network, clocks and trigonometry.
      expect(await rulesFor('terrain/pipeline/__probe__.ts', `export {}; ${code};`), code).not.toContain(rule);
    }
  }, 30000);

  test('린트: 지형 가공 폴더는 시나리오를 가져오지 않는다', async () => {
    const forbidden: [string, string][] = [
      ['terrain/pipeline/rules/__probe__.ts', "import { BASE_SCENARIO } from '@content/scenario';"],
      ['terrain/pipeline/rules/__probe__.ts', "import { BASE_SCENARIO } from '../../../src/content/scenario';"],
      ['terrain/pipeline/__probe__.ts', "import type { X } from '../../src/content/scenario';"],
      ['terrain/__probe__.ts', "import { BASE_SCENARIO } from '@content';"],
    ];
    for (const [file, code] of forbidden) {
      expect(await rulesFor(file, code), `${file}: ${code}`).toContain('@typescript-eslint/no-restricted-imports');
    }
    for (const [file, code] of [
      ['terrain/pipeline/rules/a.ts', "const x = import('../../../src/content/scenario'); export { x };"],
      ['terrain/pipeline/a.ts', "const x = import('@content/scenario'); export { x };"],
    ]) expect(await rulesFor(file!, code!), `${file}: ${code}`).not.toEqual([]);
  });

  test('F-31: 저장된 문자열은 글자로 보인다 — 화면에 HTML을 직접 넣지 않는다', async () => {
    const raw = [
      'export const X = () => <div dangerouslySetInnerHTML={{ __html: "x" }} />;',
      'export const f = (el: HTMLElement) => { el.innerHTML = "x"; };',
      'export const f = (el: HTMLElement) => { el.outerHTML = "x"; };',
      'export const f = (el: HTMLElement) => el.insertAdjacentHTML("beforeend", "x");',
    ];
    for (const code of raw)
      for (const file of ['src/ui/__probe__.tsx', 'src/app/__probe__.tsx']) expect(await rulesFor(file, code), `${file}: ${code}`).toContain('no-restricted-syntax');
    expect(await rulesFor('src/ui/__probe__.tsx', 'export const X = ({ s }: { s: string }) => <b>{s}</b>;')).toEqual([]);
  });

  test('린트: .agent-reports/는 검사하지 않는다', async () => {
    expect(await eslint.isPathIgnored('.agent-reports/tmp/probe.mjs')).toBe(true);
    for (const file of ['src/sim/__probe__.ts', 'tests/lint/lint.test.ts']) expect(await eslint.isPathIgnored(file), file).toBe(false);
  });

  test('린트: VITE_ 변수는 셋', () => {
    // The matcher itself.
    expect(otherEnvReads('selectBackend(import.meta.env.VITE_OBSERVER_BACKEND); // VITE_OBSERVER_BACKEND')).toEqual([]);
    expect(otherEnvReads('remoteOf({ url: import.meta.env.VITE_SUPABASE_URL, key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY })')).toEqual([]);
    const others = ['import.meta.env.VITE_API_KEY', 'import.meta.env.VITE_SUPABASE_SECRET_KEY', 'import.meta.env.VITE_SUPABASE_URLS'];
    for (const code of [...others, 'import.meta.env[k]', 'const e = import.meta.env;', "const k = 'VITE_TOKEN';", 'import.meta.env.MODE'])
      expect(otherEnvReads(code), code).not.toEqual([]);
    // The app and the engines pages read those three only.
    const files = globSync('{src/**/*.{ts,tsx},tests/engines/*.ts}', { cwd: ROOT });
    expect(files.length).toBeGreaterThan(50);
    for (const file of files) expect(otherEnvReads(readFileSync(ROOT + file, 'utf8')), file).toEqual([]);
  });
});
