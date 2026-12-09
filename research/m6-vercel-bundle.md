# 조사 보고서: 빌드가 만든 서버 묶음을 Vercel 함수에 싣는 방법 (#261)

- **이슈**: [#261](https://github.com/DomineYH/observer/issues/261) (연관: [#247](https://github.com/DomineYH/observer/issues/247), [#256](https://github.com/DomineYH/observer/issues/256))
- **확인일**: 2026-12-09
- **기준 저장소 커밋**: `observer` `2669a69` / `vercel/vercel` `main` [`155eacfa`](https://github.com/vercel/vercel/commit/155eacfa16840e68ae54bc50ee72fc8e16733857)
- **라벨 기준**: `confirmed`(공식 문서·`vercel/vercel` 소스·이 저장소에서 직접 확인), `inferred`(확인된 사실로부터 추론), `unresolved`(공식 근거 부족 또는 실배포·실행 전 미확인)

---

## 요약 결론

저장소에 얇은 `api/submit-run.js`를 두고, `vercel.json`의 `buildCommand`에서 클라이언트 정적 빌드와 서버 단일 `.mjs` 묶음(`api/_lib/submit-run.mjs`)을 함께 만들면, `@vercel/static-build`가 먼저 끝난 뒤 `@vercel/node`가 같은 작업 디렉터리에서 파일 추적(`@vercel/nft`)과 `includeFiles` 수집을 수행하므로 서버 묶음이 함수에 그대로 실린다. 단, 루트 `package.json`의 `vercel-build` 스크립트는 `@vercel/node`가 `cwd: api/`로 한 번 더 실행하므로 쓰지 말고 `vercel.json`의 `buildCommand`를 써야 한다.

---

## 1. `buildCommand`와 `api/` 함수 묶기(`@vercel/node`, 파일 추적)의 순서

- **빌더 실행 순서는 `@vercel/static-build` → `@vercel/node` 순이다.** (`confirmed`, 2026-12-09)
  - `sortBuilders`는 프레임워크 빌더(`@vercel/static-build` 포함)에 우선순위 `0`, Go/Python/Ruby/Rust에 `1`, 그 밖의 빌더(`@vercel/node` 포함)에 `2`를 부여해 정렬한다.
  - 출처: [`vercel/vercel` `internals/builder-orchestration/src/sort-builders.ts` L3-27](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/internals/builder-orchestration/src/sort-builders.ts#L3-L27)
- **일반 프로젝트(`vercel.json`에 `services`/`experimentalServices` 없음)에서는 두 빌더가 병렬이 아니라 순차 실행된다.** (`confirmed`, 2026-12-09)
  - `doBuild`는 `sortBuildsForExecution` 결과를 `runBuildsWithConcurrency`에 넘길 때 `forceSingleChain: !hasExperimentalServicesV1ConfiguredInVercelConfig && !hasExperimentalServicesV2ConfiguredInVercelConfig`를 전달한다. `forceSingleChain === true`이면 모든 빌드가 단일 체인으로 직렬 실행되므로 `@vercel/static-build`(즉 `buildCommand`)가 완전히 끝난 뒤에야 `@vercel/node`가 시작된다.
  - 출처: [`vercel/vercel` `internals/cli-builder-integration/src/do-build.ts` L1733-1765](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/internals/cli-builder-integration/src/do-build.ts#L1733-L1765), [`build-concurrency.ts` L241-281](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/internals/cli-builder-integration/src/build-concurrency.ts#L241-L281)
- **얇은 `api/submit-run.js`가 `buildCommand` 산출물(`api/_lib/submit-run.mjs`)을 정적 `import`/`export ... from` 하면 함수 번들에 실린다.** (`confirmed`, 2026-12-09)
  - `doBuild`는 `meta.skipDownload = true`로 빌더를 호출하므로 `@vercel/node`의 `download(files, workPath, meta)`가 `workPath`에 생성된 파일을 지우거나 덮어쓰지 않는다.
  - 이어서 `@vercel/node`의 `compile()`은 `@vercel/nft`의 `nodeFileTrace`를 돌리며, `readFile(fsPath)`에서 `readFileSync(fsPath)`로 **현재 디스크(`workPath`)**를 직접 읽는다. 따라서 `buildCommand`가 디스크에 써 둔 `api/_lib/submit-run.mjs`가 추적되어 `NodejsLambda`의 `preparedFiles`에 포함된다.
  - 이 저장소 `package.json`에 `"type": "module"`이 선언되어 있으므로(`package.json` L5), `@vercel/node`는 `.js`와 `.mjs` 파일을 CommonJS로 재변환하지 않고 ESM 그대로 싣는다.
  - 출처: [`do-build.ts` L925-926](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/internals/cli-builder-integration/src/do-build.ts#L925-L926), [`packages/node/src/build.ts` L82, L303-331, L428-457](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/node/src/build.ts#L303-L331), [Vercel Functions — Web Standard API](https://vercel.com/docs/functions/runtimes/node-js)
- **원격 Vercel 빌드 컨테이너 동일성** (`inferred`, 2026-12-09)
  - 공식 문서는 `vercel build`가 Vercel 플랫폼의 빌드 과정을 로컬에서 재현한다고 설명하지만, Vercel 원격 빌드 컨테이너의 외부 래퍼 자체는 비공개이므로 실제 배포 시 첫 확인(#258)이 필요하다.
  - 출처: [Vercel CLI `vercel build` 문서](https://vercel.com/docs/cli/build)

---

## 2. `api/` 함수 찾기 시점과 `_` 폴더(`api/_lib/`) 처리

- **`api/` 안의 함수 찾기는 빌드 전의 파일 목록으로 확정된다. 빌드가 새로 만든 파일은 `api/` 함수가 될 수 없다.** (`confirmed`, 2026-12-09)
  - `doBuild`는 어떤 빌더도 실행하기 전에 `staticFiles(workPath)`로 파일 목록(`files`)을 수집하고, 그 목록을 `detectBuildersWithServices(files, ...)`에 넘겨 `api/` 엔트리포인트를 확정한다.
  - 따라서 #256에서 정한 대로 **저장소에 커밋된 얇은 `api/submit-run.js`**가 반드시 필요하다.
  - 출처: [`do-build.ts` L566-572, L698-709](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/internals/cli-builder-integration/src/do-build.ts#L566-L572)
- **`_`로 시작하는 폴더·파일(`api/_lib/`)은 함수로 잡히지 않는다.** (`confirmed`, 2026-12-09)
  - `maybeGetApiBuilder`는 `api/` 아래 파일 중 경로에 `/_`, `/.`, `/node_modules/`가 들어 있거나 `.d.ts`로 끝나는 파일을 모두 `null`로 제외한다.
  - 따라서 `api/_lib/submit-run.mjs`가 로컬 작업 디렉터리에 이미 존재하더라도 별도 API 엔드포인트로 노출되지 않는다.
  - 출처: [`packages/fs-detectors/src/detect-builders.ts` L571-595](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/fs-detectors/src/detect-builders.ts#L571-L595), [Vercel Functions — Ignoring Files](https://vercel.com/docs/functions/configuring-functions/advanced-configuration)

---

## 3. `vercel-build`, `installCommand`, `functions[...].includeFiles`의 실행 시점과 산출물 가시성

| 설정 | 실행 시점 | 빌드 산출물을 보는가 | 주의할 점 |
|---|---|---|---|
| `package.json` `vercel-build` | `@vercel/static-build`에서 `buildCommand`가 없을 때 실행 **+ `@vercel/node`에서도 매 `api/` 함수마다 실행** | 자기가 산출물을 만드는 단계 | **`api/` 함수가 있을 때 루트 `package.json`에 두면 안 된다.** `@vercel/node`가 `scanParentDirs`로 루트 `package.json`의 `vercel-build`를 찾아 **`cwd: api/`로 한 번 더 실행**한다. (`confirmed`) |
| `installCommand` | `buildCommand` 이전 의존성 설치 단계 (`@vercel/static-build` 시작부; TS `vercel.config.*` 컴파일이 있으면 그보다도 앞) | **안 본다** (빌드 전 실행) | `@vercel/node`는 일반 `api/` 함수(`considerBuildCommand = false`)에서 `functions[...].installCommand`가 없으면 기본 `runNpmInstall` 경로를 타며 `meta.runNpmInstallSet`으로 중복 설치를 건너뛴다. (`confirmed`) |
| `vercel.json` `functions[...].includeFiles` | `@vercel/static-build` 완료 후, `@vercel/node`의 `compile()` 단계에서 `glob(pattern, workPath)`로 실행 | **본다** (현재 디스크를 `glob`) | 정적 `import`로 연결된 `api/_lib/submit-run.mjs`는 `nodeFileTrace`가 자동 포함하므로, `includeFiles`는 런타임에 `fs.readFile`로 읽는 문경 지형 파일 같은 비코드 자산 지정에 쓴다. (`confirmed`) |

- **출처** (모두 2026-12-09 확인):
  - `vercel-build` 중복 실행: [`packages/static-build/src/index.ts` L791-808](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/static-build/src/index.ts#L791-L808), [`packages/node/src/build.ts` L565-587](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/node/src/build.ts#L565-L587), [`packages/build-utils/src/fs/run-user-scripts.ts` L2022-2079](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/build-utils/src/fs/run-user-scripts.ts#L2022-L2079)
  - `installCommand`: [`do-build.ts` L393-402](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/internals/cli-builder-integration/src/do-build.ts#L393-L402), [`packages/static-build/src/index.ts` L575-588](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/static-build/src/index.ts#L575-L588), [`packages/node/src/build.ts` L111-148](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/node/src/build.ts#L111-L148)
  - `includeFiles`: [`packages/fs-detectors/src/detect-builders.ts` L644-661](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/fs-detectors/src/detect-builders.ts#L644-L661), [`packages/node/src/build.ts` L252-269](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/node/src/build.ts#L252-L269), [Vercel `vercel.json` — `functions.includeFiles`](https://vercel.com/docs/project-configuration#functions)

---

## 4. 대안: Build Output API(`.vercel/output`)와 묶음 없는 `@vercel/node` 설정 가능 여부

### 4.1 Build Output API v3 (`.vercel/output`)로 직접 내는 방법과 값

- **방법** (`confirmed`, 2026-12-09):
  - `@vercel/static-build`는 `buildCommand`가 끝난 뒤 `.vercel/output/config.json`이 존재하면 Build Output API v3 산출물로 곧장 반환한다.
  - 필요한 디렉터리 구조와 주요 값:
    - `.vercel/output/config.json`: `{ "version": 3, "routes": [...] }` (정적 파일 및 SPA 라우팅 규칙을 직접 작성)
    - `.vercel/output/static/`: Vite 정적 빌드(`dist/`) 복사본
    - `.vercel/output/functions/api/submit-run.func/`:
      - `index.mjs` (Vite로 묶은 단일 서버 묶음) + 문경 지형 파일 등 런타임 자산
      - `.vc-config.json`: `runtime: "nodejs24.x"` (이 저장소 `package.json` `engines.node: ">=24"` 기준, Vercel 지원 버전 24.x), `handler: "index.mjs"`, `launcherType: "Nodejs"`, `maxDuration: 60`, `regions: ["icn1"]`
  - 출처: [`packages/static-build/src/index.ts` L836-846](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/static-build/src/index.ts#L836-L846), [`packages/static-build/src/utils/build-output-v3.ts` L6-62](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/static-build/src/utils/build-output-v3.ts#L6-L62), [Vercel Build Output API v3](https://vercel.com/docs/build-output-api/v3), [Vercel Node.js Versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)
- **값(비용)** (`confirmed`, 2026-12-09):
  - `vercel.json`의 자동 라우팅·함수 설정 대신 `config.json`과 `.vc-config.json` 생성 스크립트를 직접 유지해야 한다.
  - `packages/static-build/src/utils/build-output-v3.ts` L46-56에 명시되어 있듯 `vercel dev`에서 Build Output v3는 지원되지 않아 오류를 던진다.
  - 따라서 1번의 표준 경로(`api/submit-run.js` + `buildCommand`)가 작동하는 한, 첫 배포에서 예상치 못한 원격 빌드 차이가 드러날 때의 비상 경로로만 남겨 두는 편이 낫다.

### 4.2 묶음 없이 `@vercel/node`가 `@sim` 별칭·확장자 없는 가져오기를 풀게 하는 설정

- **해당 설정은 없다.** (`confirmed`, 2026-12-09)
  - `@vercel/node`는 번들러가 아니라 `tsc`를 호출해 파일 단위로 트랜스파일하고 `@vercel/nft`로 의존 파일을 모은다.
  - `tsc`는 `tsconfig`의 `paths`(`@sim`, `@content/*` 등)를 출력 JS의 상대 경로로 고쳐 쓰지 않는다. 게다가 이 저장소는 루트 `tsconfig.json`이 프로젝트 참조(`"files": [], "references": [...]`)만 두고 실제 `paths`와 `moduleResolution: "bundler"`는 `tsconfig.base.json`에 있다(`tsconfig.json` L1-4, `tsconfig.base.json` L5, L15-23).
  - `@vercel/node`는 `rewriteRelativeImportExtensions: true`를 켜지만 이는 `.ts` 확장자를 `.js`로 바꾸는 기능일 뿐, 확장자 없는 상대 가져오기(`./foo`)에 `.js`를 붙여 주지 않는다. `"type": "module"` Node.js 런타임에서는 확장자 없는 상대 가져오기와 `@sim` 별칭 모두 `ERR_MODULE_NOT_FOUND`로 실패한다.
  - 출처: [`packages/node/src/typescript.ts` L284-339](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/node/src/typescript.ts#L284-L339), [`vercel/vercel` 이슈·토론(paths alias 미치환)](https://github.com/vercel/vercel/issues)

---

## 5. 키·계정 없이 로컬에서 이 구성을 확인하는 방법

- **`vercel build` 자체는 로그인·토큰 없이 실행 가능하다.** (`confirmed`, 2026-12-09)
  - `'build'`는 인증 토큰을 요구하지 않는 하위 명령 목록(`SUBCOMMANDS_WITHOUT_TOKEN`)에 들어 있으며, `--project` 플래그를 주지 않으면 원격 팀·프로젝트 스코프 조회도 건너뛴다.
  - 출처: [`packages/cli/src/util/subcommands-without-token.ts` L1-8](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/cli/src/util/subcommands-without-token.ts#L1-L8), [`packages/cli/src/index.ts` L924-932, L1023-1044](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/cli/src/index.ts#L1023-L1044)
- **단, 로컬 `.vercel/project.json`에 `settings` 객체가 없으면 프로젝트 연결(`vercel link`/`pull`)을 요구한다.** (`confirmed`, 2026-12-09)
  - `commands/build/index.ts`는 `.vercel/project.json`에서 `project?.settings`를 읽고, 없으면 대화형에서는 `ensureLink`·`pull`을 진행하고 비대화형에서는 `BUILD_PROJECT_SETTINGS_REQUIRED`로 실패한다.
  - 반대로 `.vercel/project.json`에 최소 JSON(`{"settings":{"framework":"vite"}}`, `.gitignore` 대상)을 로컬에 직접 만들어 두면 `while (!project?.settings)` 분기를 건너뛰어 로그인·네트워크 호출 없이 `vercel build`가 실행된다. 빌드 후 `.vercel/output/functions/api/submit-run.func/` 안에 `api/submit-run.js`, `api/_lib/submit-run.mjs`, `includeFiles` 자산이 모두 들어갔는지 직접 검사할 수 있다.
  - 보조로 `vercel dev --local`(`-L`)도 토큰 없이 실행하도록 예외 처리되어 있다.
  - 출처: [`packages/cli/src/commands/build/index.ts` L289-381](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/cli/src/commands/build/index.ts#L289-L381), [`packages/cli/src/util/projects/project-settings.ts` L68-90](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/cli/src/util/projects/project-settings.ts#L68-L90), [`packages/cli/src/index.ts` L888-893](https://github.com/vercel/vercel/blob/155eacfa16840e68ae54bc50ee72fc8e16733857/packages/cli/src/index.ts#L888-L893)
- **미실측 항목** (`unresolved`, 2026-12-09): 이번 조사에서는 패키지를 설치하지 않는 제약에 따라 `vercel` CLI를 실제로 내려받아 `vercel build`를 돌려 보지는 않았다(구현 슬라이스 또는 CI 검증 단계에서 실측 필요).

---

## 미확인 항목 (Unresolved)

1. Vercel 원격 빌드 컨테이너의 비공개 외부 래퍼가 오픈소스 `vercel build`(`doBuild`)와 완전히 동일한 순차 실행·`workPath` 보존을 보장하는지 여부 — 첫 실제 배포(#258)에서 확인 필요 (`inferred` / 원격 실배포 `unresolved`).
2. 로컬 오프라인 `.vercel/project.json` + `vercel build` 실측 실행 — 패키지 미설치 제약으로 미실행 (`unresolved`).

---

## 한 줄 권고

**`vercel.json`의 `buildCommand`에서 정적 빌드와 `api/_lib/submit-run.mjs` 단일 묶음을 함께 만들고, 저장소에 둔 얇은 `api/submit-run.js`가 이를 다시 내보내며, 문경 지형 파일만 `functions["api/submit-run.js"].includeFiles`로 싣되(`vercel-build` 스크립트는 쓰지 않음), 로컬에서는 임시 `.vercel/project.json` + `vercel build`로 검증한다.**
