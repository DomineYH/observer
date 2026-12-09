# 조사 보고서: Supabase 익명 로그인·키·RLS의 지금 규칙 (#246)

- **작성일(확인일):** 2026-12-09
- **작업 지시:** `m6-r246-supabase-auth` (상위 지도: [#245](https://github.com/DomineYH/observer/issues/245), 조사 이슈: [#246](https://github.com/DomineYH/observer/issues/246))
- **기준 저장소 커밋:** `2669a69`
- **표기 규칙:** 각 사실은 `[confirmed]`(공식 문서·레지스트리 확인), `[inferred]`(확인된 사실과 저장소 구조에서 도출), `[unresolved]`(제한된 조사로 공식 1차 출처를 확정하지 못함)로 적는다.

---

## 종합 결론

PRD 10.1·10.3·10.5의 큰 구성(익명 로그인으로 사용자 생성 → `profiles`에 호출부호 저장 → `runs`는 Vercel 서버 함수만 secret 키로 쓰기)은 2026-12-09 기준 Supabase 공식 문서와 그대로 맞물려 **그대로 선다** `[confirmed]`.
다만 M6 실제 구현 스펙을 확정할 때 아래 다섯 가지를 PRD 10.3·10.5 초안에 보완해야 한다 `[inferred]`:

1. **호출부호 대소문자 유일성:** `profiles.callsign text unique`만으로는 `Alpha`와 `alpha`가 따로 들어가므로 `create unique index ... on profiles (lower(callsign))`을 둔다.
2. **RLS 정책 보강:** `profiles`의 본인 행 `UPDATE` 정책에 `USING`과 `WITH CHECK`를 둘 다 두고, 성능을 위해 `auth.uid()` 대신 `(select auth.uid())`를 쓴다.
3. **랭킹 뷰 권한:** PostgreSQL 뷰는 기본값이 `security definer`여서 RLS를 우회하므로, 보드 뷰에 `with (security_invoker = true)`를 명시한다.
4. **익명 사용자 정리 범위:** Supabase가 익명 사용자를 자동 삭제하지 않으므로 `pg_cron`으로 정리하되, `profiles`·`runs`에 `ON DELETE CASCADE`가 걸려 있으므로 **호출부호가 없는 빈 익명 사용자만** 지워야 한다.
5. **서버 토큰 검증과 키:** 새 프로젝트는 `sb_publishable_`·`sb_secret_` 키를 쓰고, Vercel `/api/submit-run`에서는 사용자 액세스 토큰을 `supabase.auth.getUser(jwt)`로 검증한다.

---

## 항목별 조사 결과

### 1. `signInAnonymously`의 지금 동작: 역할·`is_anonymous` 클레임·세션 유지·익명 사용자 정리

- **역할과 `is_anonymous` 클레임** `[confirmed]`
  - `supabase.auth.signInAnonymously()`는 `auth.users`에 실제 행을 만들며, Postgres 역할은 일반 로그인 사용자와 같은 `authenticated`를 쓴다.
  - 발급되는 JWT와 `auth.users` 행에 `is_anonymous = true`가 들어가므로, RLS에서 `(auth.jwt() ->> 'is_anonymous')::boolean`으로 익명 사용자와 영구 사용자를 구분할 수 있다.
  - 출처: [Supabase Docs — Anonymous Sign-Ins](https://supabase.com/docs/guides/auth/auth-anonymous) (확인일: 2026-12-09)
- **세션 유지와 상실 조건** `[confirmed]`
  - 클라이언트 SDK가 세션 토큰을 브라우저 저장소(`localStorage` 등)에 자동 저장하므로 새로고침·재방문 뒤에도 같은 익명 세션이 유지된다.
  - 반면 로그아웃, 브라우저 데이터 삭제, 다른 기기 접속 시에는 영구 인증 수단을 연결(`linkIdentity` 등)하지 않았다면 같은 익명 계정으로 돌아올 수 없다. (이는 #245 1라운드 Q7 결정 "호출부호 복구는 범위 밖"과 일치한다.)
  - 출처: [Supabase Docs — Anonymous Sign-Ins](https://supabase.com/docs/guides/auth/auth-anonymous) (확인일: 2026-12-09)
- **익명 사용자 정리(오래된 익명 사용자 삭제) 규칙** `[confirmed]`
  - Supabase는 오래된 익명 사용자를 **자동으로 삭제하지 않는다**.
  - 공식 문서는 `pg_cron` 등 주기 작업으로 SQL 삭제를 돌리는 방식을 안내한다(예: `delete from auth.users where is_anonymous = true and created_at < now() - interval '30 days';`).
  - 외래 키에 `ON DELETE CASCADE`가 없으면 삭제가 실패한다.
  - 출처: [Supabase Docs — Anonymous Sign-Ins](https://supabase.com/docs/guides/auth/auth-anonymous) (확인일: 2026-12-09)
- **OBSERVER 적용 시 주의** `[inferred]`
  - PRD 10.3은 `profiles.id references auth.users on delete cascade`, `runs.user_id references profiles(id) on delete cascade`로 되어 있다.
  - 따라서 위 예시 SQL을 그대로 돌리면 호출부호를 등록하고 보드에 기록을 남긴 플레이어까지 30일 뒤 지워진다. OBSERVER에서는 **`profiles` 행이 없는(호출부호 미등록) 오래된 익명 사용자만** 정리 대상으로 삼는 것이 안전하다(`not exists (select 1 from public.profiles p where p.id = auth.users.id)`).

---

### 2. 익명 로그인의 속도 제한 기본값·CAPTCHA(Cloudflare Turnstile)·CAPTCHA 없이 열 때의 위험

- **속도 제한 기본값** `[confirmed]`
  - 익명 로그인의 기본 IP별 속도 제한은 **시간당 30회(30 requests/hour)**이다.
  - Supabase 대시보드(`Authentication > Rate Limits`) 또는 Management API의 `rate_limit_anonymous_users` 설정으로 바꿀 수 있다.
  - 출처: [Supabase Docs — Anonymous Sign-Ins](https://supabase.com/docs/guides/auth/auth-anonymous), [Supabase Docs — Rate Limits](https://supabase.com/docs/guides/auth/rate-limits) (확인일: 2026-12-09)
- **CAPTCHA(Cloudflare Turnstile) 붙이는 법** `[confirmed]`
  - Supabase Auth의 봇·남용 방지 기능은 기본값이 꺼져 있으며, 대시보드 `Settings > Authentication > Bot and Abuse Protection`에서 CAPTCHA를 켜고 공급자로 **Cloudflare Turnstile**을 고른 뒤 Turnstile Secret Key를 등록한다.
  - 프런트엔드에서는 Turnstile 위젯(예: `@marsidev/react-turnstile` 또는 공식 Turnstile 스크립트)에 `VITE_TURNSTILE_SITE_KEY`를 넣어 토큰을 받은 뒤 `supabase.auth.signInAnonymously({ options: { captchaToken } })`로 넘긴다.
  - Turnstile 토큰은 **1회용**이며 만료가 빠르므로 실패 시 위젯을 리셋해 새 토큰을 받아야 한다.
  - 출처: [Supabase Docs — Bot and Abuse Protection (CAPTCHA)](https://supabase.com/docs/guides/auth/auth-captcha), [Supabase Docs — Anonymous Sign-Ins](https://supabase.com/docs/guides/auth/auth-anonymous) (확인일: 2026-12-09)
- **CAPTCHA 없이 열 때의 위험** `[confirmed]`
  - 익명 로그인 엔드포인트는 공개 publishable 키만으로 호출할 수 있어, 자동화 스크립트가 IP를 바꿔 가며 대량의 `auth.users` 행을 만들 수 있다.
  - 이로 인해 무료 요금제의 **DB 500 MB 용량**이 불어나고 **50,000 MAU 한도**가 소진되며, 자동 삭제가 없으므로 고아 계정이 계속 쌓인다.
  - **비공개 배포 단계 판단** `[inferred]`: M6 끝은 보호된 비공개 배포(#245 Q3)이지만, 공개 전환 뒤 Turnstile을 붙일 자리(`captchaToken` 전달 경로와 환경 변수 `VITE_TURNSTILE_SITE_KEY`)를 M6 계정 인터페이스·실제 구현에 미리 열어 두거나, 무료 Turnstile을 처음부터 켜 두는 편이 안전하다.

---

### 3. publishable·secret 키의 지금 상태와 서버 함수에서 사용자 토큰을 확인하는 권장 방법

- **publishable·secret 키 상태 및 기존 `anon`·`service_role` 폐기 일정** `[confirmed]` / 일부 `[unresolved]`
  - Supabase는 기존 JWT 형식의 `anon`·`service_role` 키를 새 접두사 형식의 **Publishable 키(`sb_publishable_...`)**와 **Secret 키(`sb_secret_...`)**로 교체 중이다.
  - 주요 일정 `[confirmed]`:
    - **2025년 6월:** 새 API 키 도입(신규 프로젝트는 신·구 키 병행 발급).
    - **2025년 11월 1일:** 신규 생성 프로젝트 및 정지 후 복구 프로젝트에서 기존 `anon`·`service_role` 키 기본 발급 중단.
    - **2026년 말 ~ 2027년 초:** 기존 `anon`·`service_role` 키 완전 폐기·제거 예정.
  - **미확인 사항** `[unresolved]`: 기존 `anon`·`service_role` 키가 완전히 차단되는 **정확한 날짜(일 단위)**는 공식 문서에 "late 2026 / early 2027" 범위로만 적혀 있어 확정할 수 없다.
  - **보안 동작** `[confirmed]`:
    - `sb_publishable_...`는 브라우저 노출이 허용되며 RLS의 제약을 받는다.
    - `sb_secret_...`는 RLS를 우회하며 서버 전용이다. Supabase는 요청의 `User-Agent`가 브라우저이면 `sb_secret_...` 요청을 자동으로 `401 Unauthorized`로 거부한다.
    - 따라서 PRD 10.5의 "처음부터 `VITE_SUPABASE_PUBLISHABLE_KEY`와 서버 전용 `SUPABASE_SECRET_KEY`를 쓴다"는 결정은 지금 기준에서도 정확하다.
  - 출처: [Supabase Docs — API Keys](https://supabase.com/docs/guides/api/api-keys) (확인일: 2026-12-09)
- **서버 함수에서 사용자 토큰을 확인하는 권장 방법** `[confirmed]`
  - 브라우저가 보낸 `Authorization: Bearer <access_token>`에서 JWT 문자열을 꺼낸 뒤, 서버 함수(Vercel `/api/submit-run`)에서 다음 두 방법 중 하나를 쓴다:
    1. **`supabase.auth.getUser(jwt)` (쓰기·중요 요청 권장):** 매번 Supabase Auth 서버에 네트워크 요청을 보내 토큰 유효성뿐 아니라 사용자 삭제·차단·세션 취소 여부까지 실시간으로 확인한다.
    2. **`supabase.auth.getClaims(jwt)` (읽기·고성능 경로 권장):** 프로젝트가 비대칭 JWT 서명 키(RS256/ECC)를 쓰면 `/.well-known/jwks.json` 캐시로 **로컬 검증**해 빠르다. 대칭 키(HS256) 환경에서는 Auth 서버로 폴백한다. 다만 만료 전 강제 차단·삭제를 즉시 반영하지 못한다.
  - 주의: `getUser()`에는 프로젝트 API 키(`sb_secret_...`)가 아니라 **사용자 액세스 토큰 JWT**를 넘겨야 한다(API 키를 넘기면 `sub` 클레임 누락으로 401 오류).
  - 참고(향후 Supabase Edge Functions로 옮길 경우): `sb_publishable_`·`sb_secret_` 키는 JWT가 아니므로 Edge Function 게이트웨이의 기본 `verify_jwt = true`를 끄고(`--no-verify-jwt`) 함수 코드 안에서 `getUser(jwt)`/`getClaims(jwt)`로 검증해야 한다.
  - 출처: [Supabase Docs — JSON Web Tokens (JWTs)](https://supabase.com/docs/guides/auth/jwts), [Supabase JS Reference — `auth.getUser()`](https://supabase.com/docs/reference/javascript/auth-getuser), [Supabase JS Reference — `auth.getClaims()`](https://supabase.com/docs/reference/javascript/auth-getclaims) (확인일: 2026-12-09)
- **OBSERVER `/api/submit-run` 적용 권고** `[inferred]`
  - `/api/submit-run`은 판이 끝날 때만 불리는 쓰기 경로(사용자당 분당 최대 수 회)이므로 지연 부담이 거의 없다. 서버 전용 클라이언트(`SUPABASE_SECRET_KEY`, `auth: { persistSession: false }`)로 `supabase.auth.getUser(jwt)`를 호출해 `user.id`를 확정하고, `profiles`에서 호출부호를 읽어 `runs`에 기록하는 흐름이 가장 안전하다.

---

### 4. 전역 유일 호출부호를 RLS와 제약으로 지키는 권장 꼴

- **본인 행만 넣기·고치기 RLS** `[confirmed]`
  - `INSERT`는 `WITH CHECK`, `UPDATE`는 기존 행을 고르는 `USING`과 바뀐 뒤 행을 검사하는 `WITH CHECK`를 **둘 다** 써야 소유자(`id`) 변조를 막는다.
  - Supabase 공식 RLS 성능 권고에 따라 `auth.uid()`를 `(select auth.uid())`로 감싸면 Postgres가 행마다 함수를 다시 부르지 않고 한 번만 평가한다.
  - 출처: [Supabase Docs — Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security) (확인일: 2026-12-09)
- **대소문자 무시 전역 유일 제약** `[confirmed]`
  - `callsign text unique`는 대소문자를 구분하므로 `Eagle`과 `eagle`이 둘 다 들어간다.
  - **권장 꼴 — `lower(callsign)` 함수형 유일 인덱스:** 별도 확장이 필요 없고 사용자가 입력한 원본 대소문자를 그대로 보존하면서 대소문자 충돌을 DB 수준에서 막는다(충돌 시 Postgres 오류 코드 `23505`).
    - 비교: `citext` 확장은 쿼리에 `lower()`를 쓰지 않아도 되지만 확장을 설치해야 하고 `text`와의 암묵적 형변환·비교 비용이 따른다. (PostgreSQL 18+는 비결정적 ICU collation도 대안으로 제시하나, `lower(callsign)` 인덱스가 가장 단순하고 이식성이 높다.)
  - 출처: [PostgreSQL Docs — Indexes on Expressions / `citext`](https://www.postgresql.org/docs/current/citext.html) (확인일: 2026-12-09)
- **권장 SQL 초안 (PRD 10.3 보완)** `[inferred]`
  ```sql
  create table public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    callsign text not null
      check (callsign ~ '^[가-힣A-Za-z0-9]{2,8}$')
      check (lower(callsign) not in ('기러기','송골매','독수리포대','관측','운영자','admin','test')),
    created_at timestamptz not null default now()
  );

  -- 대소문자 무시 전역 유일성 (원본 표기 보존)
  create unique index profiles_callsign_lower_uidx on public.profiles (lower(callsign));

  alter table public.profiles enable row level security;

  create policy "프로필 공개 읽기"
    on public.profiles for select
    using (true);

  create policy "본인 프로필 생성"
    on public.profiles for insert
    to authenticated
    with check ((select auth.uid()) = id);

  create policy "본인 호출부호 변경"
    on public.profiles for update
    to authenticated
    using ((select auth.uid()) = id)
    with check ((select auth.uid()) = id);
  ```
  - **예약어 일치:** 현재 `src/adapters/mock/account.ts`의 `RESERVED` 목록과 DB `check` 제약을 같은 목록으로 맞추고, 클라이언트/서버 양쪽에서 `23505`(unique violation)를 `CallsignRejection`의 `'taken'`으로 옮기면 `Account` 인터페이스(`src/adapters/index.ts`)를 건드리지 않고 실제 구현을 끼울 수 있다.
  - **보드 뷰 보안 주의** `[confirmed]`: PostgreSQL 뷰는 기본값이 `security definer`여서 RLS를 우회한다. PRD 10.3의 `leaderboard_*` 뷰를 만들 때 `create view ... with (security_invoker = true) as ...`를 붙이면 조회자 권한과 기반 표의 RLS를 따른다.
    - 출처: [Supabase Docs — Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security) (확인일: 2026-12-09)

---

### 5. 무료 요금제의 한도와 서울 리전 사용 가능 여부

- **무료 요금제(Free Plan, $0/월) 한도** `[confirmed]`
  - **활성 프로젝트:** 조직당 최대 **2개** (정지된 프로젝트는 개수에 포함되지 않음).
  - **쉬는 프로젝트 정지:** **7일(1주) 비활성 시 자동 정지**.
    - 정지 후 **90일 이내**에는 대시보드에서 바로 복구할 수 있다.
    - **90일이 지나면** 원클릭 복구는 불가하지만, 대시보드에서 논리 백업과 저장소 파일을 내려받아 새 프로젝트로 수동 복원할 수 있다.
    - 정지 중에는 `pg_cron` 작업도 멈춘다.
  - **데이터베이스 용량·행 수:** 프로젝트당 **500 MB** (공유 CPU, RAM 약 500 MB). 별도의 **행 수 상한은 없고** 500 MB 용량 안에서 저장한다.
  - **인증 사용자 수:** **50,000 MAU**(월간 활성 사용자).
  - **파일 저장소:** **1 GB**.
  - **트래픽(Egress):** **5 GB** (+ 캐시 Egress 5 GB).
  - **API 요청:** 무제한.
  - **`pg_cron`:** 무료 요금제에서도 사용 가능(`cron.job_run_details` 로그도 500 MB에 포함되므로 주기 정리 필요).
  - 출처: [Supabase Pricing](https://supabase.com/pricing), [Supabase Docs — Billing / Pausing](https://supabase.com/docs/guides/platform/billing-on-supabase) (확인일: 2026-12-09)
- **서울 리전 사용 가능 여부** `[confirmed]`
  - **Northeast Asia (Seoul) — `ap-northeast-2`** 리전을 무료·유료 요금제 모두에서 프로젝트 생성 시 선택할 수 있다.
  - 출처: [Supabase Docs — Regions](https://supabase.com/docs/guides/platform/regions) (확인일: 2026-12-09)
- **OBSERVER 운영 영향** `[inferred]`
  - 비공개 배포 단계에서는 접속이 뜸해 7일 비활성 정지에 걸릴 수 있다. 정지 시 복구하면 되지만, 정지 방지가 필요하면 운영 단계에서 가벼운 주기 조회(또는 유료 Pro 전환)를 검토해야 한다.

---

### 6. `supabase-js`의 번들 크기와 필요한 부분만 쓰는 길

- **전체 패키지(`@supabase/supabase-js`) 번들 크기** `[confirmed]`
  - Bundlephobia 기준(v2.119.2): **minified 약 217.2 kB / gzipped 약 56.0 kB** (npm unpacked 약 634 kB).
  - 내부 비중(Bundlephobia 구성 분석):
    - `@supabase/auth-js`: ~47.6%
    - `@supabase/realtime-js`: ~15.2%
    - `@supabase/phoenix`: ~10.9%
    - `@supabase/storage-js`: ~10.3%
    - `@supabase/postgrest-js`: ~7.2%
    - 기타(`tslib` 등): ~4.7%
  - 출처: [Bundlephobia — `@supabase/supabase-js`](https://bundlephobia.com/package/@supabase/supabase-js) (확인일: 2026-12-09)
- **트리 셰이킹과 필요한 부분만 쓰는 길** `[confirmed]` / 일부 `[unresolved]`
  - `@supabase/supabase-js`의 `createClient`는 `SupabaseClient` 클래스 생성자에서 Auth·PostgREST·Realtime·Storage·Functions 클라이언트를 함께 엮기 때문에, Vite/Rollup 번들러가 쓰지 않는 서브모듈(Realtime·Storage 등)을 완전히 트리 셰이킹하기 어렵다 `[confirmed]`.
  - **필요한 부분만 쓰는 두 가지 길** `[inferred]`:
    1. **모듈 분리 설치(`@supabase/auth-js` + `@supabase/postgrest-js` 또는 `fetch`):** OBSERVER 브라우저는 익명 로그인(`auth-js`)과 `profiles`·보드 조회(PostgREST 또는 직접 `fetch`)만 쓰고 Realtime·Storage·Functions는 쓰지 않는다. `@supabase/auth-js`만 쓰고 REST 조회를 `fetch`로 하면 Realtime·Phoenix·Storage(전체의 약 36% 이상)를 뺄 수 있다.
    2. **그대로 `@supabase/supabase-js` 사용 + 지연 로드(dynamic `import()`):** 실제 구현(`VITE_OBSERVER_BACKEND=real`)일 때만 동적 임포트하거나 초기 번들에 포함해도 gzipped ~56 kB 수준이며, 이미 `vosk-browser`를 쓰는 앱 규모에서는 관리 비용(직접 토큰 갱신·헤더 주입을 `postgrest-js`에 연결하는 코드)보다 공식 통합 클라이언트 이점이 크다.
  - **미확인 사항** `[unresolved]`: `@supabase/auth-js`와 `@supabase/postgrest-js` 최신 버전의 단독 정확한 minified/gzipped 바이트 수치는 Bundlephobia 개별 페이지에서 직접 숫자를 확정하지 못했다(합산 비중과 이전 추정치로만 `auth-js` 약 22–25 kB gzipped, `postgrest-js` 약 4–15 kB gzipped 수준으로 보고됨).
  - 출처: [Bundlephobia — `@supabase/auth-js`](https://bundlephobia.com/package/@supabase/auth-js), [Bundlephobia — `@supabase/postgrest-js`](https://bundlephobia.com/package/@supabase/postgrest-js) (확인일: 2026-12-09)

---

## 한 줄 권고

PRD 10.1·10.3·10.5 구성(익명 로그인 + `profiles` + Vercel `/api/submit-run` 전용 쓰기 + 서울 리전 무료 요금제 + `sb_publishable_`/`sb_secret_` 키 + `getUser(jwt)`)을 그대로 채택하되, `lower(callsign)` 유일 인덱스·`(select auth.uid())` RLS(`USING`+`WITH CHECK`)·`security_invoker = true` 뷰·미등록 익명 사용자 한정 `pg_cron` 정리·Cloudflare Turnstile 연결 자리를 스펙에 함께 박고, 브라우저 클라이언트는 초기 구현 단순성을 위해 `@supabase/supabase-js`로 시작한다.
