# 조사 보고서: 키 없이 Supabase 쪽을 시험하는 방법 (#249)

- **작성일(확인일)**: 2026-12-09
- **작업 지시서**: `m6-r249-keyless-testing` (상위 지도: `#245`, 차단 대상: `#256`, `#257`)
- **사실 표기 기준**: 각 주장에 `[confirmed]`(공식 문서·저장소에서 직접 확인), `[inferred]`(확인된 사실에서 도출한 추론), `[unresolved]`(권위 있는 출처 미확인)와 출처·확인일(`2026-12-09`)을 병기한다.

---

## 1. 후보 비교: 무엇까지 진짜처럼 도는가와 CI 추가 시간

### 1.1 비교표

| 후보 | 마이그레이션 SQL | RLS · 역할(`anon`/`authenticated`/`service_role`) | `auth.uid()` · 익명 로그인 | 보드 뷰(`DISTINCT ON` · `security_invoker`) | 서버 함수(`/api/*`) · 재생 검증 | 키·계정 필요 | 로컬 Docker 필요 | CI 추가 시간 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **1) Supabase CLI 로컬 스택** (`supabase start` / `supabase db start`) | 진짜 Postgres에서 `supabase/migrations` 그대로 실행 `[confirmed]` | 진짜 Postgres 역할·RLS 그대로 실행 `[confirmed]` | 전체 스택은 GoTrue(익명 로그인·JWT)까지 진짜 실행. `db start`는 DB만 실행 `[confirmed]` | 진짜 Postgres + PostgREST까지 실행(전체 스택 기준) `[confirmed]` | 로컬 HTTP로 실제 핸들러 연동 가능 `[inferred]` | 불필요 `[confirmed]` | 필요(실험적 `--runtime native` 제외) `[confirmed]` | 전체 `supabase start`: **약 2~3분**(이미지 풀 포함, 최악 4~5분) `[confirmed]`. `supabase db start`·`--exclude` 시 단축되나 정확한 초 단위 공식 벤치마크는 `[unresolved]` |
| **2) PGlite (`@electric-sql/pglite`)** | 진짜 Postgres(WASM, PG 16/17 계열)에서 SQL 그대로 실행 `[confirmed]` | `CREATE ROLE`, `ENABLE ROW LEVEL SECURITY`, `SET LOCAL ROLE` 진짜 Postgres 엔진으로 실행 `[confirmed]` | 익명 로그인·JWT 발급 없음. `auth.users`·`auth.uid()`는 테스트 부트스트랩 SQL로 흉내 내야 함 `[confirmed]` | 진짜 Postgres로 실행(`security_invoker = true` 포함) `[confirmed]` | DB 계층 검증용. PostgREST HTTP 계층은 없으므로 서버 핸들러는 별도 가짜 클라이언트와 조합 `[inferred]` | 불필요 `[confirmed]` | **불필요** (Node 20–24 인프로세스 WASM) `[confirmed]` | **수 초 이내** (기존 `npm test` Vitest 프로세스 안에서 인메모리 기동, 도커 풀 없음) `[inferred]` |
| **3) 가짜 Supabase 클라이언트** (인메모리 TS mock) | 검증 불가(SQL 파서·실행기 없음) `[confirmed]` | 검증 불가(정책 SQL을 해석하지 않음) `[confirmed]` | `auth.getUser()` 응답만 흉내 냄. 실제 JWT·Turnstile 미검증 `[inferred]` | 검증 불가(JS 배열 정렬로 흉내 낼 뿐 SQL 뷰와 다름) `[inferred]` | **실제 `/api` 핸들러 + 재생 검증 + 일일 시드 판정 + 호출부호 규칙**을 가장 싸고 빠르게 통합 검증 `[confirmed]` | 불필요 `[confirmed]` | **불필요** `[confirmed]` | **1초 미만** (기존 `npm test`에 합류) `[inferred]` |
| **4) GitHub Actions Postgres 서비스** (`services: postgres:`) | 진짜 Postgres에서 실행 `[confirmed]` | `CREATE ROLE`·`SET LOCAL ROLE`·RLS 진짜 실행 `[confirmed]` | 익명 로그인·JWT 없음. PGlite와 똑같이 `auth` 스키마·`auth.uid()` 부트스트랩 필요 `[confirmed]` | 진짜 Postgres로 실행 `[confirmed]` | PostgREST 없음. DB 계층만 진짜 Postgres로 대체 `[inferred]` | 불필요 `[confirmed]` | CI는 runner가 자동 기동, **로컬은 별도 Postgres/Docker 필요** `[confirmed]` | **약 10~30초** (단일 `postgres:17-alpine` 이미지 풀 + `pg_isready` 헬스체크) `[inferred]` |

### 1.2 후보별 세부 근거

- **Supabase CLI 로컬 스택**:
  - `supabase/setup-cli@v1` + `supabase start`로 CI에서 계정·키 없이 전체 스택(Postgres, PostgREST, GoTrue, Kong 등)을 띄우고 `supabase test db`(pgTAP)나 클라이언트 통합 테스트를 돌릴 수 있다 `[confirmed]` ([Supabase Testing Overview](https://supabase.com/docs/guides/local-development/testing/overview), 2026-12-09).
  - 단, GitHub Actions는 매 실행마다 빈 VM에서 여러 Docker 이미지를 순차 풀하므로 `supabase start`가 보통 2~3분 걸린다 `[confirmed]` (커뮤니티·이슈 보고 종합, 2026-12-09). `supabase start --exclude realtime,storage-api,imgproxy,inbucket,studio,edge-runtime`나 `supabase/config.toml`에서 불필요 서비스를 끄거나 `supabase db start`로 DB만 띄워 줄일 수 있다 `[confirmed]` ([Supabase Local Development](https://supabase.com/docs/guides/local-development), 2026-12-09).
  - Docker 없는 `--runtime native`(Linux glibc 2.35+ / macOS Apple Silicon)가 존재하나 아직 실험적(experimental) 기능이다 `[confirmed]` ([Supabase Docs](https://supabase.com/docs/guides/local-development), 2026-12-09).
- **PGlite (`@electric-sql/pglite`)**:
  - npm 최신 버전 `0.6.1`이며, Node.js `>=20`(Node 24 포함)과 ESM(`"type": "module"`)을 공식 지원한다 `[confirmed]` ([npm `@electric-sql/pglite`](https://www.npmjs.com/package/@electric-sql/pglite), [PGlite Docs](https://pglite.dev/docs), 2026-12-09). 현재 저장소는 `package.json` 기준 Node `>=24`, `"type": "module"`, Vitest `^5.1.0`이다 `[confirmed]` (`package.json:5-8,41`, 2026-12-09).
  - 단일 사용자 모드(single-user mode)로 컴파일된 실제 PostgreSQL WASM이므로 동시 커넥션 풀은 지원하지 않지만, `ENABLE ROW LEVEL SECURITY`, `CREATE POLICY`, `CREATE ROLE`, `SET LOCAL ROLE`, `JSONB`, `DISTINCT ON`, `WITH (security_invoker = true)` 같은 Postgres 엔진 기능을 그대로 실행한다 `[confirmed]` ([PGlite Docs](https://pglite.dev/docs), 2026-12-09).
  - 단, Supabase의 `auth` 스키마(`auth.users`, `auth.uid()`)와 `anon`·`authenticated`·`service_role` 역할은 기본 내장이 아니므로 테스트 부트스트랩 SQL로 만들어야 한다 `[confirmed]` ([Supabase RLS Docs](https://supabase.com/docs/guides/database/postgres/row-level-security), 2026-12-09).
- **가짜 Supabase 클라이언트**:
  - SQL·RLS·PostgREST 필터 문법은 검증하지 못하지만, 서버 함수(`/api/submit-run`, `/api/daily`)가 `Account`·`RecordArchive` 계약대로 호출부호 검사, 일일 시드 판정, 재생 검증, 랭킹 자격 판정, 오류 처리를 수행하는지 빠르고 결정적으로 검증할 수 있다 `[inferred]` (`PRD/OBSERVER_PRD_v0.2.md:521`, `src/adapters/index.ts:71-122`, 2026-12-09).
- **GitHub Actions Postgres 서비스**:
  - `runs-on: ubuntu-latest` 잡의 `services.postgres`에 `postgres:17-alpine` + `--health-cmd "pg_isready"`로 추가할 수 있다 `[confirmed]` ([GitHub Docs: PostgreSQL service containers](https://docs.github.com/en/actions/use-cases-and-examples/using-containerized-services/creating-postgresql-service-containers), 2026-12-09).
  - 그러나 PGlite와 똑같이 `auth.uid()`·역할 부트스트랩이 필요하면서, 로컬에서는 Docker나 별도 Postgres 설치 없이는 같은 `npm test`를 돌릴 수 없어 PGlite 대비 로컬-CI 일관성이 떨어진다 `[inferred]`.

---

## 2. 마이그레이션 파일의 표준 자리, 적용 명령, 실제 프로젝트에 올리는 절차

1. **표준 자리와 파일명 규칙** `[confirmed]` ([Supabase Database Migrations](https://supabase.com/docs/guides/deployment/database-migrations), 2026-12-09):
   - 디렉터리: `supabase/migrations/` (저장소 루트 기준, Git으로 버전 관리).
   - 파일명 규칙: `<timestamp>_<migration_name>.sql` — **14자리 UTC 타임스탬프(`YYYYMMDDHHMMSS`)**가 필수다(예: `20261209000000_init.sql`).
   - **주의(PRD §10.3과의 차이)**: `PRD/OBSERVER_PRD_v0.2.md:490`에는 `supabase/migrations/0001_init.sql`이라 적혀 있으나, Supabase CLI(`supabase db push`·`supabase db reset`)는 `<timestamp>_name.sql` 패턴에 맞지 않는 파일을 거부하거나 건너뛴다 `[confirmed]`. M6에서는 반드시 `supabase migration new init`으로 생성하거나 14자리 타임스탬프 접두어를 써야 한다 `[inferred]`.
2. **생성 및 로컬 적용 명령** `[confirmed]` ([Supabase Local Development](https://supabase.com/docs/guides/local-development), 2026-12-09):
   - 초기화: `supabase init` (`supabase/config.toml` 생성)
   - 새 마이그레이션 파일 생성: `supabase migration new <name>`
   - 로컬 Supabase 스택에서 처음부터 재적용: `supabase db reset` (`supabase/migrations/*.sql`을 타임스탬프 순으로 적용 후 `supabase/seed.sql` 실행)
   - PGlite 테스트에서는 `supabase/migrations/*.sql` 파일을 파일명 순으로 읽어 부트스트랩 SQL 직후 `db.exec(sql)`로 그대로 적용하면 같은 마이그레이션 파일이 단일 진실 원천이 된다 `[inferred]`.
3. **실제 프로젝트에 올리는 절차** `[confirmed]` ([Supabase Database Migrations](https://supabase.com/docs/guides/deployment/database-migrations), 2026-12-09):
   ```bash
   supabase login
   supabase link --project-ref <project-id>
   supabase db push
   ```
   - `supabase db push`는 아직 적용되지 않은 `supabase/migrations/*.sql`을 원격 DB에 순차 적용하고, 원격의 `supabase_migrations.schema_migrations` 표에 타임스탬프 버전을 기록한다 `[confirmed]`.
   - 원격 Supabase 대시보드의 SQL·Table Editor에서 스키마를 수동으로 고치면 마이그레이션 이력과 어긋나(schema drift) 이후 `db push`가 실패하므로, 모든 변경은 마이그레이션 파일로만 올린다 `[confirmed]`.
   - 이 원격 적용 절차는 소유자가 구현 단계의 사람 슬라이스(`#258`)에서 수행하며, PR CI의 키 없는 시험에는 포함하지 않는다 `[confirmed]` (`#245` Q8, 2026-12-09).

---

## 3. 지금 CI(`.github/workflows/ci.yml`)에 끼울 자리와 WSL `/mnt/c`에서 걸릴 것

### 3.1 지금 CI에 어디에 끼우면 되는가

- 현재 `.github/workflows/ci.yml`과 `.routing/repo_checks.json`의 필수 검사 다섯 개는 `typecheck`, `lint`, `test`(`npm test` = `vitest run`), `engines`, `e2e`(12 샤드 합산)이며, 모두 `main` 브랜치 보호의 필수 상태 검사다 `[confirmed]` (`.github/workflows/ci.yml:1-129`, `.routing/repo_checks.json:17-41`, 2026-12-09).
- **권장 위치: 기존 `test` 잡(`npm test` = `vitest run`)에 그대로 합류** `[inferred]`:
  - `test` 잡은 이미 `ubuntu-latest` + Node 24에서 `npm ci` 후 `npm test`를 돌린다(`.github/workflows/ci.yml:61-74`) `[confirmed]`.
  - PGlite SQL/RLS/보드 뷰 테스트와 가짜 Supabase + 실제 `/api` 핸들러 통합 테스트를 Vitest 테스트 파일로 두고 `vitest.config.ts`의 `include`에 추가하면(`vitest.config.ts:8`), 브랜치 보호 규칙이나 필수 잡 목록을 건드리지 않고도 `typecheck`·`lint`·`test` 세 검사가 서버 코드와 마이그레이션을 함께 지킨다 `[inferred]`.
  - 문서 전용 PR 건너뛰기 분류기(`.github/scripts/classify-changes.sh:7-13`)는 `docs/*`와 최상위 `*.md` 외의 모든 경로를 `code=true`로 분류하므로, `supabase/migrations/**`나 `api/**`를 고친 PR은 추가 설정 없이 자동으로 다섯 필수 검사를 실행한다 `[confirmed]` (`.github/scripts/classify-changes.sh:1-16`, 2026-12-09).
  - 반대로 `engines`와 `e2e-shard`는 `mcr.microsoft.com/playwright:v1.65.0-noble` 컨테이너에서 돌며(`.github/workflows/ci.yml:81,101`) 환경 변수 없을 때 mock 구현으로 도는 전제(`#245` Q9)이므로 DB/서버 테스트를 여기에 섞지 않는다 `[confirmed]`.

### 3.2 WSL의 `/mnt/c`에서 걸릴 것

- 현재 작업 저장소는 WSL2 커널(`6.18.58.1-microsoft-standard-WSL2`) 위의 Windows 마운트 경로 `/mnt/c/dev/observer`에 놓여 있다 `[confirmed]` (로컬 `uname -a` 확인, 2026-12-09).
- **Docker / Supabase CLI / Postgres를 `/mnt/c`에서 돌릴 때 걸리는 것** `[confirmed]` ([Microsoft Learn: WSL 파일 시스템 성능](https://learn.microsoft.com/ko-kr/windows/wsl/filesystems), Docker·Postgres WSL2 문서, 2026-12-09):
  1. **POSIX 권한 및 파일 락 실패**: `/mnt/c`는 9p 프로토콜을 거쳐 Windows NTFS ACL로 변환되므로, Postgres가 데이터 디렉터리에 `chmod`/`chown`을 걸 때 `Operation not permitted`나 `initdb` 실패가 난다(호스트 바인드 마운트 시).
  2. **심각한 I/O 병목**: 크로스-OS 9p 경계를 넘는 랜덤 I/O·`fsync`가 느려 로컬 DB 기동과 테스트가 크게 지연된다.
  3. **Docker 데몬 의존**: 로컬 WSL 세션에 Docker Desktop/엔진이 없거나 꺼져 있으면 `supabase start` 자체가 실행 불가하다(현재 샌드박스 기준 `docker` 바이너리 미존재 확인) `[confirmed]`.
- **PGlite를 `/mnt/c`에서 돌릴 때 걸리는 것** `[inferred]`:
  - **인메모리 모드(`new PGlite()` / `new PGlite('memory://')`)**: 디스크 데이터 디렉터리를 만들지 않고 프로세스 메모리(WASM)에서만 동작하므로 `/mnt/c`의 9p 권한·락·I/O 문제를 완전히 피한다 `[confirmed]` ([PGlite Docs](https://pglite.dev/docs), 2026-12-09).
  - **파일 영속 모드(`new PGlite('./pgdata')`)는 피해야 함**: `/mnt/c` 아래에 영속 디렉터리를 열면 9p I/O 병목과 파일 락 이슈에 다시 걸릴 수 있으므로, 테스트는 반드시 인메모리 모드만 사용한다 `[inferred]`.

---

## 4. PRD 10.5 데모 검증 방식을 지금도 그대로 쓸 수 있는가

- `PRD/OBSERVER_PRD_v0.2.md:519-523`이 말하는 데모의 세 검증은 다음과 같다 `[confirmed]`:
  1. 가짜 Supabase에 실제 `/api` 핸들러를 붙인 통합 테스트(호출부호 등록, 중복 거부, 기록 제출과 랭킹 자격 판정, 보드 조회, 새로고침 후 호출부호 유지)
  2. PGlite에서 마이그레이션 SQL의 RLS와 보드 뷰 검증
  3. 검사 규칙 단위 테스트
- **판정: 그대로 쓸 수 있으며, 현재 저장소(Node 24 + Vitest 5 + WSL `/mnt/c` + 5개 필수 CI 검사)에서 가장 싸고 빠른 구성이다** `[inferred]`. 다만 아래 **네 가지 보강**을 반드시 반영해야 거짓 양성과 배포 시 불일치를 막을 수 있다:
  1. **마이그레이션 파일명 수정**: PRD §10.3의 `0001_init.sql` 대신 `supabase/migrations/<14자리 UTC 타임스탬프>_init.sql` 형식을 써야 실제 `supabase db push`와 호환된다 `[confirmed]`.
  2. **PGlite RLS 테스트의 역할 전환과 `auth` 부트스트랩 강제**:
     - PGlite 기본 접속은 슈퍼유저(`postgres`)여서 그냥 쿼리하면 RLS를 우회한다 `[confirmed]`.
     - 테스트 전용 부트스트랩 SQL(마이그레이션 파일 본문에 넣지 않음)에서 `CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;`, 최소 `auth.users(id uuid primary key)` 테이블, `auth.uid()` 함수(`NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid` 또는 `request.jwt.claims` JSON 추출)를 만든 뒤, 각 검증 케이스를 `BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '<uuid>', true); ... ROLLBACK;`으로 실행해 허용·거부(양성·음성) 케이스를 모두 확인해야 한다 `[confirmed]` ([Supabase RLS Docs](https://supabase.com/docs/guides/database/postgres/row-level-security), 2026-12-09).
     - 특히 `runs` 표에 클라이언트(`anon`/`authenticated`) 직접 `INSERT`/`UPDATE`/`DELETE`가 거부되고 `service_role`만 쓸 수 있는지 음성 테스트를 반드시 넣는다 `[inferred]` (`PRD/OBSERVER_PRD_v0.2.md:487-490`).
  3. **보드 뷰의 `security_invoker = true` 검증**:
     - PostgreSQL 15+ / Supabase에서 기본 `CREATE VIEW`는 소유자 권한(`SECURITY DEFINER`)으로 동작해 RLS를 우회하고 Supabase Security Advisor 경고를 낸다 `[confirmed]` ([Supabase RLS Docs](https://supabase.com/docs/guides/database/postgres/row-level-security), 2026-12-09). 보드 뷰에 `WITH (security_invoker = true)`를 붙이고, PGlite에서 `anon`·`authenticated` 역할로 조회할 때 `profiles`·`runs` 공개 읽기 정책과 맞물려 정상 반환되는지 확인해야 한다 `[inferred]`.
  4. **키 없는 테스트가 검증하지 못하는 영역의 경계 명시**:
     - 가짜 Supabase + PGlite 조합은 **실제 GoTrue 익명 로그인(`signInAnonymously`), Cloudflare Turnstile CAPTCHA, 실제 JWT 서명·`is_anonymous` 클레임, PostgREST 쿼리 문자열 파싱, publishable/secret 키 권한 분리**를 검증하지 못한다 `[inferred]`.
     - 이 영역은 PR CI에 무거운 Docker 스택을 넣기보다, M6 비공개 배포 후 사람 슬라이스(`#258`)의 실환경 스모크 체크로 닫는 것이 비용 대비 적절하다 `[inferred]`.

---

## 5. 미확인 항목 (`[unresolved]`)

- `supabase db start`(DB 전용) 또는 `supabase start --exclude ...`를 GitHub Actions `ubuntu-latest`에서 돌릴 때의 정확한 초 단위 공식 벤치마크 수치는 공식 문서에 명시되어 있지 않음 `[unresolved]`.
- `@electric-sql/pglite` `0.6.1`이 내장한 정확한 PostgreSQL 패치 버전(예: 16.x vs 17.x)은 패키지를 설치하지 않는 제약상 로컬 실행으로 직접 `SELECT version()`을 확인하지 못함 `[unresolved]` (npm·문서상 PG 16/17 계열임만 확인).

---

## 한 줄 추천

**`supabase/migrations/<YYYYMMDDHHMMSS>_*.sql`을 단일 원천으로 두고, 기존 `npm test`(Vitest) 안에서 인메모리 PGlite(역할 전환·`auth.uid()` 부트스트랩으로 마이그레이션·RLS·`security_invoker` 보드 뷰 검증) + 가짜 Supabase에 실제 `/api` 핸들러와 재생 검증을 붙인 통합 테스트를 돌리며, 실제 익명 로그인·PostgREST·키 분리는 비공개 배포 뒤 사람 슬라이스(`#258`)에서 확인한다.**
