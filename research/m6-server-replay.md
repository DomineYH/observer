# 조사 보고서: 서버 함수에서 재생 검증을 돌릴 수 있는가 (#247)

- **작성일(확인일):** 2026-12-09
- **대상 이슈:** [DomineYH/observer#247](https://github.com/DomineYH/observer/issues/247) (상위 지도: [#245](https://github.com/DomineYH/observer/issues/245))
- **기준 커밋:** `2669a69` (측정 체크아웃 `/home/dominelinux/wt/observer/m6-r247`, `git status` clean)
- **사실 표기:** `[confirmed]` 공식 문서·저장소 코드·로컬 실측으로 확인 · `[inferred]` 확인된 사실에서 도출 · `[unresolved]` 공식 문서에 명시되지 않아 미확인

---

## 1. 두 런타임의 지금 한도 (Vercel Node 함수 vs Supabase Edge Function)

| 항목 | Vercel 함수 (Node.js, Fluid Compute 기본) | Supabase Edge Function (Deno / Edge Runtime) |
| --- | --- | --- |
| **실행 시간** | Hobby: 기본·최대 **300초** (Pro 최대 800초, 베타 1,800초) `[confirmed]` ([Vercel Functions Limits](https://vercel.com/docs/functions/functions-limits), 2026-12-09) | **CPU 시간 최대 2초**(비동기 I/O 대기 제외, 초과 시 `546 WORKER_RESOURCE_LIMIT`). 벽시계 한도 Free **150초** / Pro **400초**, 요청 유휴 제한 **150초**(`504`) `[confirmed]` ([Supabase Edge Functions Limits](https://supabase.com/docs/guides/functions/limits), 2026-12-09) |
| **메모리 / CPU** | Hobby: **2 GB RAM / 1 vCPU** 고정 (Pro 최대 4 GB / 2 vCPU) `[confirmed]` ([Vercel Functions Limits](https://vercel.com/docs/functions/functions-limits), 2026-12-09) | 워커당 최대 **256 MB** `[confirmed]` ([Supabase Edge Functions Limits](https://supabase.com/docs/guides/functions/limits), 2026-12-09) |
| **요청 본문 크기** | 기본 **4.5 MB** (`413 FUNCTION_PAYLOAD_TOO_LARGE`; Pro 이상 4 GB + 베타 플래그 시 최대 20 MiB) `[confirmed]` ([Vercel Functions Limits](https://vercel.com/docs/functions/functions-limits), 2026-12-09) | 별도 고정 HTTP 본문 상한은 공식 문서 미기재 `[unresolved]`; 단 256 MB 워커 메모리 안에서 파싱·처리되어야 하며 초과 시 `546` 발생 `[confirmed]` ([Supabase Edge Functions Limits](https://supabase.com/docs/guides/functions/limits), 2026-12-09) |
| **번들 크기** | 표준 **250 MB**(압축 해제, 레이어 포함; Fluid Compute 베타 `VERCEL_SUPPORT_LARGE_FUNCTIONS=1` 시 최대 5 GB) `[confirmed]` ([Vercel Functions Limits](https://vercel.com/docs/functions/functions-limits), 2026-12-09) | CLI 로컬 번들링 최대 **20 MB**, 대시보드/Management API 서버 번들링 최대 **5 MB** `[confirmed]` ([Supabase Edge Functions Limits](https://supabase.com/docs/guides/functions/limits), 2026-12-09) |
| **리전 (서울)** | **`icn1`**(Seoul, AWS `ap-northeast-2`) 지원. Hobby는 **단일 리전** 선택 가능 (`vercel.json`의 `regions: ["icn1"]` 또는 프로젝트 설정) `[confirmed]` ([Vercel Regions](https://vercel.com/docs/functions/configuring-functions/regions), 2026-12-09) | 기본은 최인접 엣지 실행. `x-region: ap-northeast-2` 헤더 또는 SDK `FunctionRegion.ApNortheast2`로 **서울(`ap-northeast-2`)** 지정 가능 `[confirmed]` ([Supabase Regional Invocations](https://supabase.com/docs/guides/functions/regional-invocation), 2026-12-09) |
| **무료 요금제 조건** | **Hobby**: **비상업·개인 용도 전용**, 월 호출 **100만 회**, **Active CPU 4시간(14,400초)**, **Provisioned Memory 360 GB-시간**, 한도 초과 시 과금 없이 주기 말까지 일시 중지. Cron Job은 하루 최대 1회 `[confirmed]` ([Vercel Hobby Plan](https://vercel.com/docs/accounts/plans/hobby-plan), [Vercel Fluid Compute Pricing](https://vercel.com/docs/functions/pricing), 2026-12-09) | **Free**: 월 호출 **50만 회**, 함수 최대 **100개**, DB 500 MB, **7일 연속 비활성 시 프로젝트 자동 일시 중지** `[confirmed]` ([Supabase Edge Functions Limits](https://supabase.com/docs/guides/functions/limits), [Supabase Pricing](https://supabase.com/pricing), 2026-12-09) |

### 한도 해석 `[inferred]`
- **결정적 갈림길은 Supabase Edge Function의 CPU 2초 한도다.** `재생`은 I/O 대기가 없는 순수 CPU 계산이므로, 벽시계 150초가 아니라 **CPU 2초**에 바로 걸린다.
- Vercel Hobby는 실행 시간(300초)·메모리(2 GB)는 넉넉하나, **월 Active CPU 4시간(14,400초)**과 **비상업 용도 제한**을 염두에 두어야 한다. 아래 실측 기준 매 틱 상태 해시를 뺀 검증이 긴 판당 ~5초, 짧은 판당 ~1–2초라면 Hobby 무료 한도로 월 약 **2,800~7,000판** 이상을 처리할 수 있다.

---

## 2. 이 저장소 실측 (Node 24, 읽기 전용)

### 2.1 측정 환경·명령·기계 부하 `[confirmed]`
- **환경:** Linux x64, Node `v24.21.0`, Intel Core i5-10210U @ 1.60 GHz (8 vCPU), 7.67 GB RAM. 체크아웃 `/home/dominelinux/wt/observer/m6-r247` (`git status --short` clean).
- **번들·실행 명령** (임시 스크립트는 `/tmp/m6-r247/`에만 작성):
  1. Vite 8.3.6 SSR 번들로 `sim` + `content` + `unpackTerrain` + 측정 하네스를 단일 ESM(`/tmp/m6-r247/dist/measure.mjs`, 145 KB)으로 묶어 실행:
     ```bash
     node /tmp/m6-r247/build.mjs
     uptime && node /tmp/m6-r247/dist/measure.mjs && uptime
     ```
     - 부하(`uptime`): 시작 `12:32:13 up 3:06, load average: 0.18, 0.54, 0.49` → 종료 `12:33:25 up 3:07, load average: 0.85, 0.67, 0.54`
  2. 긴 골든 3종을 **단독 새 프로세스**에서 `replay()`(매 틱 상태 해시 포함) vs `sim.step()` 전용(매 틱 상태 해시 생략)으로 비교:
     ```bash
     node /tmp/m6-r247/build-breakdown.mjs
     uptime && \
       node /tmp/m6-r247/dist-bd/breakdown.mjs 6-real-play.json replay && \
       node /tmp/m6-r247/dist-bd/breakdown.mjs 6-real-play.json step-only && \
       node /tmp/m6-r247/dist-bd/breakdown.mjs 4-desktop-play.json replay && \
       node /tmp/m6-r247/dist-bd/breakdown.mjs 4-desktop-play.json step-only && \
       node /tmp/m6-r247/dist-bd/breakdown.mjs 8-combat.json replay && \
       node /tmp/m6-r247/dist-bd/breakdown.mjs 8-combat.json step-only && \
     uptime
     ```
     - 부하(`uptime`): 시작 `12:34:13 up 3:08, load average: 0.52, 0.61, 0.53` → 종료 `12:34:44 up 3:08, load average: 1.00, 0.71, 0.56`

### 2.2 문경 지형 파일 크기·읽기·풀기·지형 해시 대조 `[confirmed]`
- 파일: [`src/adapters/realTerrain/mungyeong/terrain.bin`](file:///mnt/c/dev/observer/src/adapters/realTerrain/mungyeong/terrain.bin), 기대값 [`expected.json`](file:///mnt/c/dev/observer/src/adapters/realTerrain/mungyeong/expected.json) (`mungyeong@2`, 해시 `b1ce12cc49b22d43`).

| 항목 | 실측값 | 비고 |
| --- | --- | --- |
| 지형 파일 크기 (`terrain.bin`, gzip) | **718,848 B (702 KB)** | 번들·정적 파일 포함 부담 매우 작음 |
| 해제 후 격자 TypedArray 크기 (`1024×1024`) | **13,631,488 B (13.00 MB)** | `ground`·`surface`·`buildings`(Float32) + `cover`(Uint8) |
| 디스크 읽기 (`fs.readFileSync`) | **1.28 ms** | |
| `unpackTerrain()` (gzip 해제 + 2D 복원) | 콜드 **212.55 ms** (CPU 245.86 ms) / 웜 **65.4–69.8 ms** | 웜 5회: 116.4, 69.8, 65.4, 65.4, 66.7 ms |
| `terrainHash()` 대조 (`b1ce12cc49b22d43`) | 콜드 **127.10 ms** (CPU 171.71 ms) / 웜 **97.1–113.3 ms** | `hashMatch: true` |
| 읽기 + 풀기 + 해시 합계 | 콜드 **~275–340 ms** / 모듈 캐시 시 **0 ms** | `unpackTerrain` 직후 RSS 47.9 → 95.1 MB (+47.2 MB) |

### 2.3 골든 기록 10종의 `replay()` 시간·재생 자료 JSON 크기 `[confirmed]`
출처: [`tests/golden/`](file:///mnt/c/dev/observer/tests/golden/) 10개 파일 전수 실측 (모두 `valid: true`, `chainMatch: true`, `ignored: 0`).

| 골든 기록 | 지형 | 모드 | 총 틱 (모의 시간) | 입력 수 | 재생 자료 JSON (gzip) | `replay()` 1회 벽시계 / CPU | `replay()` 2회(웜) 벽시계 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `0-empty.json` | `mock@1` | standard | 400 (0.3분) | 1 | 384 B (270 B) | 85 ms / 128 ms | 57 ms |
| `1-grid-eom.json` | `mock@1` | standard | 4,600 (3.8분) | 6 | 633 B (382 B) | 784 ms / 1,114 ms | 675 ms |
| `2-polar-move.json` | `mock@1` | standard | 10,631 (8.9분) | 12 | 904 B (487 B) | 1,754 ms / 2,424 ms | 1,500 ms |
| `3-time-limit.json` | `mock@1` | standard | **48,000 (40.0분)** | 1 | 386 B (271 B) | 6,412 ms / 7,141 ms | 6,300 ms |
| `4-desktop-play.json` | `mock@1` | training | **48,000 (40.0분)** | 58 | 2,604 B (707 B) | 6,458 ms / 6,787 ms | 6,783 ms |
| `5-real-laser-move.json` | `mungyeong@2` | standard | 9,182 (7.7분) | 9 | 789 B (446 B) | 1,570 ms / 1,598 ms | 1,582 ms |
| **`6-real-play.json`** | **`mungyeong@2`** | **training** | **29,366 (24.5분)** | **140** | **5,693 B (1,221 B)** | **10,999 ms / 11,248 ms** | **11,216 ms** |
| `7-apc-grid-eom.json` | `mungyeong@2` | standard | 4,662 (3.9분) | 6 | 670 B (405 B) | 821 ms / 998 ms | 792 ms |
| `8-combat.json` | `mock@1` | combat | 18,000 (15.0분) | 40 | 2,192 B (758 B) | 4,264 ms / 4,873 ms | 4,082 ms |
| `guns-k9.json` | `mock@1` | standard | 3,400 (2.8분) | 5 | 572 B (357 B) | 617 ms / 649 ms | 589 ms |

### 2.4 긴 판 단독 프로세스 측정: `replay()` 그대로 vs 매 틱 상태 해시 생략 `[confirmed]`
[`src/sim/replay.ts`](file:///mnt/c/dev/observer/src/sim/replay.ts#L114-L126)의 `replay()`는 골든 테스트용이라 **매 틱 `sim.hash()`를 호출**한다. 서버의 `재생 검증`은 최종 `판 기록`과 `ignored === 0`·종료 틱만 보면 되므로, 매 틱 `sim.hash()`를 뺐을 때(`step-only`)와의 차이를 단독 프로세스로 재 보았다.

| 골든 기록 | 방식 | 지형+해시 | 재생 벽시계 | 재생 CPU | `maxRSS` (heapUsed) | Supabase 2초 CPU 한도 | Vercel 300초 한도 |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| `6-real-play.json` (문경, 29,366틱) | `replay()` 그대로 | 275 ms | **9.26 s** | **10.68 s** | **144.0 MB** (17.8 MB) | **초과 (5.3×)** | 여유 (3%) |
| `6-real-play.json` (문경, 29,366틱) | `sim.step()`만 (해시 생략) | 293 ms | **4.91 s** | **5.40 s** | **118.3 MB** (12.6 MB) | **초과 (2.7×)** | 여유 (1.6%) |
| `4-desktop-play.json` (mock, 48,000틱) | `replay()` 그대로 | 745 ms | **6.89 s** | **8.05 s** | **120.3 MB** (14.4 MB) | **초과 (4.0×)** | 여유 (2.3%) |
| `4-desktop-play.json` (mock, 48,000틱) | `sim.step()`만 (해시 생략) | 702 ms | **0.99 s** | **1.59 s** | **84.6 MB** (9.2 MB) | 근접 (여유 0.4s) | 여유 (0.3%) |
| `8-combat.json` (실전, 18,000틱) | `replay()` 그대로 | 705 ms | **4.27 s** | **5.43 s** | **121.9 MB** (15.5 MB) | **초과 (2.7×)** | 여유 (1.4%) |
| `8-combat.json` (실전, 18,000틱) | `sim.step()`만 (해시 생략) | 821 ms | **0.78 s** | **1.13 s** | **82.9 MB** (7.6 MB) | 통과 | 여유 (0.3%) |

- **재생 자료 JSON 크기 상한 추정 `[inferred]`:** 골든 최댓값은 `6-real-play.json`의 **5.56 KB**(입력 140개). 40분 내내 쌍안경 조준(`cam`) 입력이 10,000~20,000건 쌓여도 항목당 ~35–40 B 기준 **350~800 KB** 수준으로, Vercel 4.5 MB 본문 한도에 여유가 크다.

---

## 3. 시뮬레이션·자료·지형 파일을 서버 함수에 싣는 방법과 걸림돌

### 저장소 코드 구조의 전제 `[confirmed]`
- `src/sim/`, `src/content/`(시나리오·포 프로파일·실전 수치·`contentOf` 찾기 함수), `src/adapters/terrainFile/unpack.ts`, `src/app/seed.ts`는 모두 DOM·Node 전용 API가 없는 순수 TypeScript다(`unpackTerrain`은 Web 표준 `DecompressionStream('gzip')` 사용, Node 24와 Deno 모두 내장).
- 단, [`tsconfig.base.json`](file:///mnt/c/dev/observer/tsconfig.base.json)이 `"moduleResolution": "bundler"`이며, `src/sim/` 내부의 모든 상대 가져오기가 **`.ts` 확장자를 생략**(`from './math'`, `from './rng'` 등)하고 모듈 간 가져오기는 **`@sim`, `@content/*`, `@adapters/*` 경로 별칭**을 쓴다([`aliases.ts`](file:///mnt/c/dev/observer/aliases.ts), lint 강제).
- [`src/adapters/realTerrain/index.ts`](file:///mnt/c/dev/observer/src/adapters/realTerrain/index.ts)는 Vite 전용 `terrain.bin?url` 임포트를 쓰므로, 서버는 [`tests/golden/land.ts`](file:///mnt/c/dev/observer/tests/golden/land.ts)처럼 `unpackTerrain` + `expected.json` + `terrain.bin`을 직접 읽어야 한다.

### Vercel 함수 (Node.js)
- **싣는 방법:**
  - `tsconfig` 경로 별칭(`@sim` 등)은 `@vercel/node`의 무설정 TS 컴파일러가 그대로 풀지 못하는 문제가 보고돼 있다 `[confirmed]` ([Vercel TS/Path Alias 논의](https://vercel.com/docs/functions/runtimes/node-js), 2026-12-09).
  - 대신 이미 저장소에 있는 **Vite/Rolldown**으로 서버 검증 모듈(`sim` + `content` + `unpackTerrain` + `seed`)을 단일 `.mjs`로 빌드해 `api/` 핸들러가 가져다 쓰면 추가 패키지 없이 `@sim`과 확장자 없는 상대 경로가 모두 풀린다(이 조사에서 145 KB 단일 ESM으로 검증 완료 `[confirmed]`).
  - 지형 파일(`terrain.bin`, 702 KB)과 `expected.json`은 `vercel.json`의 `functions["api/submit-run.*"].includeFiles`에 명시해 함수 번들에 포함하고, `fs.readFileSync()`로 읽어 **모듈 스코프에 1회 풀어 캐시**하면 Fluid Compute 인스턴스 재사용 동안 후속 요청의 지형 풀기·해시 비용(~275 ms)이 0 ms가 된다 `[inferred]`.
  - Node 버전은 [`package.json`](file:///mnt/c/dev/observer/package.json)의 `"engines": { "node": "24.x" }`(현재 `">=24"`)로 맞춘다 `[confirmed]` ([Vercel Node.js Versions](https://vercel.com/docs/functions/runtimes/node-js#node.js-version), 2026-12-09).

### Supabase Edge Function (Deno)
- **걸림돌 1 (가져오기 규칙):** Deno는 상대 경로 가져오기에서 **`.ts` 확장자를 필수**로 요구한다 `[confirmed]` ([Supabase Managing Dependencies](https://supabase.com/docs/guides/functions/dependencies), 2026-12-09). `deno.json`의 `imports`로 `@sim` 별칭을 매핑해도 `src/sim/` 내부의 확장자 없는 상대 경로에서 실패하므로, 원본 소스를 그대로 가져올 수 없고 배포 전 Vite/Rolldown으로 단일 `.js` 번들을 미리 뽑아 `supabase/functions/_shared/`에 두는 별도 빌드 단계가 필요하다 `[inferred]`.
- **걸림돌 2 (정적 파일 포함):** `supabase/config.toml`의 `static_files`와 `Deno.readFile()`로 `terrain.bin`을 실을 수 있으나, Management API(`--use-api`)·대시보드 배포에서는 지원되지 않고 **Docker 기반 CLI 배포(`supabase functions deploy`)**가 필요하다 `[confirmed]` ([Supabase Edge Functions Static Files](https://supabase.com/docs/guides/functions/deploy#static-files), 2026-12-09).
- **걸림돌 3 (결정적 한계):** 코드(145 KB) + 지형 파일(702 KB) 합계 ~0.85 MB는 CLI 20 MB 한도 안이지만, 실행 시 **CPU 2초 한도**를 넘겨 긴 판을 끝내지 못한다 `[confirmed]`.

---

## 4. 결정성: ADR 0005 fdlibm 포팅이 Node와 Deno(둘 다 V8)에서 같은 결과를 내는가

### 의심할 근거가 있는가
1. **기본 수학 연산 자체는 엔진 간 차이를 의심할 근거가 거의 없다 `[confirmed]`:**
   - [`docs/adr/0005-deterministic-math-is-an-fdlibm-port-guarded-by-golden-records.md`](file:///mnt/c/dev/observer/docs/adr/0005-deterministic-math-is-an-fdlibm-port-guarded-by-golden-records.md)와 [`src/sim/math.ts`](file:///mnt/c/dev/observer/src/sim/math.ts)의 초월 함수 6종(`exp`, `log`, `sin`, `cos`, `tan`, `atan2`)은 IEEE-754 사칙연산(`+ - * /`), 32비트 비트 연산, 명시적 리틀엔디언 `DataView`(`words.ts`)만 사용한다.
   - `src/sim/` 전체의 내장 `Math.*` 호출을 전수 검사한 결과 `Math.sqrt`, `Math.abs`, `Math.floor`, `Math.ceil`, `Math.round`, `Math.min`, `Math.max`, `Math.imul`, `Math.PI`뿐이며, 초월 함수 내장 호출은 0건이다. 이들은 IEEE-754 / ECMAScript 명세상 정확한 반올림 또는 정수 연산으로 규정된다.
   - 이미 [`playwright.engines.config.ts`](file:///mnt/c/dev/observer/playwright.engines.config.ts)의 `test:engines`가 **서로 다른 3개 엔진(Chromium V8, Firefox SpiderMonkey, WebKit JSC)**에서 비트 출력 표와 골든 기록 10종을 검증한다. Node와 Deno는 둘 다 V8이므로 엔진 차이 위험은 이보다 더 낮다.
2. **그럼에도 확인해야 할 실무 위험 3가지 `[inferred]`:**
   - **전역 스크래치 버퍼의 동시성 오염 (`words.ts`·`math.ts`):** [`src/sim/words.ts`](file:///mnt/c/dev/observer/src/sim/words.ts#L2)는 모듈 전역 `DataView(new ArrayBuffer(8))`를, [`src/sim/math.ts`](file:///mnt/c/dev/observer/src/sim/math.ts#L354)는 모듈 전역 `const ry = [0, 0]`을 공유한다. 동기 루프 안에서 단일 요청을 끝까지 돌리면 안전하지만, 만약 시간 분할을 위해 `replay()` 루프 안에 `await` 양보를 넣거나 같은 Fluid Compute 인스턴스에서 두 판의 `step()`을 인터리빙하면 **즉시 결정성이 깨진다**.
   - **CPU 아키텍처·V8 버전 차이:** 로컬 x86_64와 배포 서버(x86_64/ARM64) 간 V8 JIT 버전 차이로 인한 회귀 가능성은 0이 아니므로 배포 런타임과 같은 메이저 버전에서 CI로 검증해야 한다.
   - **지형 풀기(`DecompressionStream('gzip')`) 결과:** 지형 풀기 직후 `terrainHash(terrain) === expected.hash`를 1회 대조하면 서버 런타임의 압축 해제·타입 변환 일치를 즉시 보증할 수 있다.

### 무엇으로 확인하면 되는가 `[confirmed]`
1. **비트 출력 표 검사:** [`tests/math/bits.ts`](file:///mnt/c/dev/observer/tests/math/bits.ts)의 6개 함수 비트 표를 서버 대상 런타임(Vercel과 같은 Node 24.x; Deno를 쓸 경우 Deno 런타임)에서 실행해 16진 비트 완전 일치 확인.
2. **배포 번들 기준 골든 기록 10종 재생:** 서버에 실제로 올릴 번들 결과물 그대로 `tests/golden/` 10종(`0-empty`~`8-combat`, `guns-k9`)과 문경 `terrainHash`를 돌려 `chain`·`record`·`ignored === 0` 일치 확인.
3. **비공개 배포 스모크:** 실제 배포된 서버 함수에 `6-real-play.json` 또는 `5-real-laser-move.json`의 재생 자료를 제출해 `verified = true`와 기대 `판 기록`이 기록되는지 1회 확인.

---

## 5. 요청 안에서 못 끝낼 때(비동기 검증 후 나중에 `verified` 올리기)의 비용

- **데이터·화면 상태 비용 `[inferred]`:**
  - `runs` 표에 단순 `verified boolean`만으로는 "검증 중"과 "검증 탈락"을 구분할 수 없어 상태 열(`pending` / `verified` / `rejected`)과 오류 사유·시도 횟수가 추가로 필요하다.
  - 플레이어가 판을 끝낸 직후 사후강평·보드에 바로 오르지 않으므로 "검증 중" 표시와 폴링(또는 Supabase Realtime 구독) UI가 붙는다.
- **런타임별 실행 비용 `[confirmed]` / `[inferred]`:**
  - **Vercel `waitUntil` (`@vercel/functions`):** 응답 뒤 백그라운드 실행은 가능하나 **best-effort(재시도·영속성 없음)**이고 같은 300초·Active CPU 4시간 한도를 쓴다 `[confirmed]` ([Vercel Fluid Compute / waitUntil](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#waituntil), 2026-12-09). 실측상 5–10초 안에 끝나는 작업에 재시도 없는 유실 위험과 폴링 UI를 얹을 실익이 적다.
  - **Supabase `EdgeRuntime.waitUntil()`:** 백그라운드 작업에도 **동일한 CPU 2초 한도**가 적용되므로 `[confirmed]` ([Supabase Background Tasks](https://supabase.com/docs/guides/functions/background-tasks), 2026-12-09), 긴 문경 판(CPU 5.4–10.7초) 문제를 전혀 해결하지 못한다.
  - **큐 + 스케줄러(`pgmq` + `pg_cron` 또는 별도 워커):** Supabase Free에서 `pgmq` + `pg_cron` 자체는 무료이나, 호출 대상이 Edge Function이면 여전히 CPU 2초 한도에 걸리고, Free 프로젝트는 7일 비활성 시 자동 일시 중지되어 크론도 멈춘다 `[confirmed]`. Vercel Hobby의 Cron Job은 **하루 1회 제한**이라 실시간 검증 워커로 쓸 수 없다 `[confirmed]` ([Vercel Cron Jobs](https://vercel.com/docs/cron-jobs/usage-and-pricing), 2026-12-09). 결국 2초를 넘는 비동기 워커를 안정적으로 돌리려면 별도 상시 Node 워커(컨테이너/VPS)나 유료 플랜·외부 큐를 하나 더 운영해야 해 인프라·인증·관측 비용이 크게 는다 `[inferred]`.

---

## 미확인 항목 (Unresolved)
- **Supabase Edge Function HTTP 요청 본문 고정 상한:** 공식 문서에 256 MB 워커 메모리 한도와 별개인 게이트웨이 수준 요청 본문 바이트 상한이 명시되어 있지 않음 (`[unresolved]`). 단, 이 게임의 재생 자료 JSON은 실측 최대 5.56 KB(최악 추정 1 MB 미만)이며, Supabase 쪽은 이미 CPU 2초 한도에서 탈락하므로 의사결정을 막지 않는다.

---

## 한 줄 추천
**Vercel 함수(Node 24, 서울 `icn1`)에서 매 틱 상태 해시를 생략한 동기 재생 검증으로 요청 한 번 안에 끝내고(실측 최장 문경 판 ~4.9초, 메모리 ~118 MB), CPU 2초 한도에 걸리는 Supabase Edge Function은 쓰지 않는다.**
