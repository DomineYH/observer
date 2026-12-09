# 배포와 운영 (M6 비공개 배포)

Vercel Hobby(화면 + `/api/submit-run`)와 Supabase Free(익명 인증·`profiles`·`runs`·보드 함수)로 소유자만 여는 배포를 만들고 돌본다. 근거: [배포 절차와 사람 슬라이스](https://github.com/DomineYH/observer/issues/258#issuecomment-7540288045), [운영](https://github.com/DomineYH/observer/issues/260#issuecomment-7540336233), PRD 10.5.

- **하는 사람은 소유자뿐이다.** 에이전트는 가입·프로젝트·키·DB 비밀번호·Vercel 설정을 만지지 않고, 실제 프로젝트에 아무것도 돌리지 않는다.
- **키는 대시보드와 소유자의 셸에만 둔다.** 저장소·GitHub Secrets·파일에 쓰지 않는다. 예외는 커밋하지 않는 `.env.deploy.local`(git-ignored) 하나다.
- 이 문서가 절차의 원본이다. `scripts/m6-deploy.sh`는 이 문서를 따른다.

## 1. 첫 비공개 배포 (M6-H1)

`sh scripts/m6-deploy.sh`가 아래 아홉 단계를 차례로 보이고, 열 주소를 열고, 붙여 넣은 값의 꼴만 본다(`sb_publishable_`/`sb_secret_` 접두사, 주소 꼴). 끊었으면 `sh scripts/m6-deploy.sh <단계>`로 이어서 한다.

1. **Supabase**: 가입 → 프로젝트 하나(서울 `ap-northeast-2`, Free). DB 비밀번호는 비밀번호 관리자에만 둔다.
2. Authentication에서 **익명 로그인 켜기**. CAPTCHA는 끈 채로 둔다.
3. API 키 둘 받기: `sb_publishable_…`, `sb_secret_…`, 그리고 Project URL.
4. **마이그레이션 올리기**(3절): 깨끗하고 최신인 `main`에서 `npx supabase@2 login` → `link --project-ref <ref>` → `db push`.
5. **Vercel**: GitHub 계정으로 가입(Hobby) → 비공개 저장소를 가져와 프로젝트 하나. 첫 배포가 바로 돈다. 아직 Supabase 변수가 없으므로 mock으로 뜬다.
6. **보호 켜기**: Settings → Deployment Protection → `Vercel Authentication` → `All Deployments`. **변수를 넣기 전에** 한다(잠기기 전의 배포는 mock뿐이게).
7. **환경 변수 넣기**(2절의 표). 대시보드에 직접 붙여 넣는다. Vercel CLI로 넣지 않는다.
8. `Protection Bypass for Automation` 토큰 만들기.
9. 운영 다시 배포(Redeploy) → `npm run deploy:check`(4절) → 브라우저로 한 판 → 첫 배포 확인 SQL(5절).

`pg_cron` 마이그레이션이 확장을 못 만든다고 하면 Database → Extensions에서 `pg_cron`을 켜고 `db push`를 다시 돌린다(확인하지 못한 것). Hobby는 커밋 작성자가 계정 소유자여야 자동 배포한다. 에이전트 커밋의 배포가 막히면 그때 정한다.

## 2. 변수

| 이름 | 어디에 | 환경 | 값 |
| --- | --- | --- | --- |
| `VITE_OBSERVER_BACKEND` | Vercel | Production · Preview | `real` |
| `VITE_SUPABASE_URL` | Vercel | Production | Project URL `https://<ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Vercel | Production | `sb_publishable_…` |
| `SUPABASE_URL` | Vercel | Production | Project URL (함수가 읽는다) |
| `SUPABASE_SECRET_KEY` | Vercel | Production, **Sensitive** | `sb_secret_…` (함수만 읽는다) |
| `OBSERVER_DEPLOY_URL` | 셸 / `.env.deploy.local` | – | 운영 주소 `https://….vercel.app` |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | 셸 / `.env.deploy.local` | – | 우회 토큰 |
| `SUPABASE_URL` | 셸 / `.env.deploy.local` | – | Project URL |
| `SUPABASE_PUBLISHABLE_KEY` | 셸 / `.env.deploy.local` | – | `sb_publishable_…` |

- `VITE_` 값은 빌드 때 번들에 박힌다. 바꾸면 다시 배포한다. `VITE_SUPABASE_*` 둘이 없으면 mock으로 돈다. 미리보기는 그래서 mock이다(문경 지형 + mock 계정·기록 보관소).
- 아래 넷은 `deploy:check`만 읽는다. `.env.deploy.local`은 Vite가 `deploy` 모드에서만 읽는 파일이라 `npm run dev`·`build`에 섞이지 않는다. 비밀 키는 여기에 두지 않는다.
- Node는 24(`package.json`의 `engines`, CI와 같다). 함수는 서울 `icn1`(`vercel.json`).
- Supabase CLI는 `npx supabase@2`로만 쓰고 의존성에 넣지 않는다. 한 판으로 고정하려면 `scripts/m6-deploy.sh`의 `SUPABASE_CLI`를 `supabase@<판>`으로 바꾼다.

## 3. 병합과 배포, 마이그레이션

- **main 병합이 곧 운영 배포다.** Vercel의 GitHub 연결이 main을 Production으로, PR 가지를 Preview로 올린다. 손으로 하는 승급·배포용 가지·Actions 배포는 없다. 소유자가 PR을 검토하고 병합하는 것이 배포 허락이다. Vercel의 배포 상태는 main의 필수 검사가 아니다.
- **마이그레이션을 실제 프로젝트에 올리는 것은 소유자뿐이다.** 그 PR이 main에 병합된 뒤, 소유자의 컴퓨터에서 main으로 `npx supabase@2 db push`. CI는 올리지 않는다. 대시보드의 SQL·표 편집기로 스키마를 고치지 않는다.
- **마이그레이션은 더하기만 한다.** 열·표·함수를 더한다. 지우기·이름 바꾸기는 그것을 쓰는 코드가 사라진 다음 PR에서 한다. 병합과 `db push` 사이에 옛 스키마로 도는 틈이 있기 때문이다(그동안 제출이 실패해도 판은 이 브라우저에 남는다). 이미 올린 파일은 고치지 않고 새 파일을 더한다.
- 마이그레이션이 든 PR은 본문 첫 줄에 **"병합 뒤 `db push` 필요"** 를 적는다.
- **`SIM_VERSION`이나 자료 버전을 올리는 배포:** 배포를 건너는 열린 탭의 판은 검증 안 됨(`version`)이 된다.

## 4. 배포 뒤 점검: `npm run deploy:check`

운영 배포마다, 그리고 6·7절의 어느 단계 뒤에든 소유자의 컴퓨터에서 돌린다. CI에서 돌지 않고 필수 다섯 검사에 들지 않는다. 2절의 넷을 셸이나 `.env.deploy.local`에서 읽는다. 하나라도 없으면 그 이름을 대고 아무 요청 없이 멈춘다.

```sh
OBSERVER_DEPLOY_URL=https://….vercel.app VERCEL_AUTOMATION_BYPASS_SECRET=… \
SUPABASE_URL=https://<ref>.supabase.co SUPABASE_PUBLISHABLE_KEY=sb_publishable_… npm run deploy:check
```

보는 것(판정은 `tests/deploy/verdicts.ts`, `npm test`가 사례 표로 검증한다):

1. 토큰 없이 운영 주소 → Vercel 로그인으로 막힌다: 401·403, 또는 `vercel.com`(그 하위 도메인 포함)으로 보내는 3xx. 같은 배포 안으로 보내는 3xx는 열린 것이다. 토큰과 함께 → 200. 안내 스크립트의 6단계도 이 규칙으로 본다.
2. `/api/submit-run`에 사용자 토큰 없이 POST → 함수의 401(함수가 떴고 서버 변수가 있다). 503이면 서버 변수 없음, 404면 함수가 실리지 않음.
3. 내려받은 정적 묶음(HTML·JS·CSS) 어디에도 `sb_secret_` 뒤에 키 글자가 없다.
4. publishable 키로 `runs` 읽기 → 빈 결과. `runs` 넣기·고치기·지우기와 `profiles` 지우기 → 권한으로 거부(42501). `board_rows` 부르기 → 배열.

- **기록을 남기지 않는다.** 읽기와 거부되는 쓰기뿐이고, 쓰기의 본문은 권한이 잘못 열려 있어도 어떤 줄도 들어갈 수 없는 꼴이다. 그래서 몇 번이든 다시 돌려도 된다.
- **우회 토큰은 배포 출처에만 보낸다.** Supabase에는 publishable 키만 간다.
- Supabase 단계가 연결 실패나 5xx로 끝나면 "프로젝트가 멈췄을 수 있다 — 대시보드에서 깨울 것"을 낸다(7절).
- 운영 주소에 Playwright 묶음을 돌리지 않는다. 익명 사용자와 보드 줄이 쌓인다.

## 5. 첫 배포 확인 SQL (SQL Editor, 한 번)

`deploy:check`는 publishable 키(`anon`)로만 보므로, 키 없는 시험(PGlite)이 볼 수 없던 나머지를 소유자가 SQL Editor에서 한 번 본다.

```sql
-- 브라우저 역할의 표 권한: runs는 SELECT만, profiles는 SELECT·INSERT·UPDATE만 true
select r, t, p, has_table_privilege(r, t, p)
from unnest(array['anon', 'authenticated']) r, unnest(array['public.runs', 'public.profiles']) t,
     unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
order by 1, 2, 3;

-- 정리 작업: purge-unnamed-users 한 줄, active = true
select jobname, schedule, active from cron.job;

-- 다음 날 03:17(cron.timezone, 기본 GMT) 뒤: 최근 실행이 succeeded (auth.users 지우기 권한과 is_anonymous·created_at 열까지 본다)
select status, start_time, return_message from cron.job_run_details order by start_time desc limit 5;
```

`authenticated`의 실제 `auth.uid()`(JWT에서)는 브라우저로 호출부호를 정해 보는 것으로 확인한다(정한 뒤 새로 고쳐도 남는다).

## 6. 되돌리기

| 무엇이 | 어떻게 |
| --- | --- |
| 나쁜 코드가 운영에 | Vercel → Deployments에서 앞 배포를 **Instant Rollback**으로 먼저 돌리고, main에 되돌리는 PR(`git revert`)을 병합한다. 롤백만 해 두면 다음 병합이 다시 올린다 |
| 나쁜 마이그레이션 | 내리는 마이그레이션은 쓰지 않는다. 고치는 마이그레이션을 새로 더해 병합하고 `db push` |
| 실제 보관소 끄기(실제 서버 전체) | Vercel Production의 `VITE_SUPABASE_URL`·`VITE_SUPABASE_PUBLISHABLE_KEY`를 지우고 다시 배포 → mock으로 돈다. 켜려면 다시 넣고 다시 배포 |
| 비밀 키가 샘 | Supabase → API Keys에서 비밀 키를 새로 내고 옛 키를 지운다 → Vercel의 `SUPABASE_SECRET_KEY`를 바꿔 다시 배포 → `deploy:check` |
| 우회 토큰이 샘 | Vercel → Protection Bypass for Automation에서 새로 내고 옛 것을 지운다. 셸·`.env.deploy.local`의 값을 바꾼다 |
| 서버 데이터를 다 비우기 | `npx supabase@2 db reset --linked`(소유자만). M6의 서버 데이터는 버려도 되는 것이다. **배포 보호를 푸는 날 이 길은 닫힌다** |

## 7. 운영

운영하는 사람은 소유자 하나, 도구는 두 대시보드와 이 절이다. 관리 화면·운영 스크립트·알림·오류 수집은 두지 않는다.

### 7.1 지우기와 보기: SQL Editor에 붙여 넣을 SQL 다섯

`<…>`를 바꿔 넣는다. 호출부호는 대소문자를 가리지 않고 찾는다. 보드는 `board_rows`가 그때그때 읽으므로 지운 것은 바로 사라진다.

```sql
-- 1. 기록 하나 지우기 (runs의 id로)
delete from public.runs where id = <id>;

-- 2. 한 사람의 기록 모두 지우기 (호출부호로 찾아서)
delete from public.runs
where user_id = (select id from public.profiles where lower(callsign) = lower('<호출부호>'));

-- 3. 한 사람을 통째로 지우기: profiles와 runs가 따라 지워지고 호출부호가 풀린다
delete from auth.users
where id = (select id from public.profiles where lower(callsign) = lower('<호출부호>'));

-- 4. 호출부호 바꿔 놓기 (사람은 남기고 이름만 치운다; 새 이름도 호출부호 규칙을 따른다)
update public.profiles set callsign = '<새 호출부호>' where lower(callsign) = lower('<호출부호>');

-- 5. 보기: 검증·일일 판정별 건수, 최근 20건, runs의 크기와 사용자 수
select verified, unverified_why, daily_ok, count(*) from public.runs group by 1, 2, 3 order by 1, 2, 3;
select r.id, p.callsign, r.created_at, r.mode, r.scenario, r.seed, r.score, r.verified, r.unverified_why, r.daily_ok, r.ranked
from public.runs r join public.profiles p on p.id = r.user_id
order by r.created_at desc limit 20;
select pg_size_pretty(pg_total_relation_size('public.runs')) as runs_size, (select count(*) from auth.users) as users;
```

차단 표·가려 두기·신고·지운 일의 기록은 없다. 지운 사람이 새 익명 사용자로 다시 오는 것은 받아들인다.

### 7.2 무료 한도

화면은 서버가 왜 안 되는지 가르지 않는다. 제출이 실패한 판은 이 브라우저에 못 보낸 판으로 남는다.

| 일 | 화면 | 소유자가 하는 일 |
| --- | --- | --- |
| Supabase Free가 7일 쉬어 멈춤 | 호출부호는 이 브라우저에 둔 값, 보드는 빈 목록, 제출 실패. 판은 멈추지 않는다 | **깨우기:** Supabase 대시보드 → 프로젝트 → Restore(Resume) project → 끝나면 `npm run deploy:check` → 방금 끝낸 판이면 사후강평에서 다시 보낸다 |
| Vercel Hobby 한도(Active CPU 월 4시간 등) | 함수만 멈추면 위와 같다. 배포 전체가 멈추면 화면이 열리지 않는다 | 주기가 돌아올 때까지 둔다. 요금제를 올리지 않는다. 급하면 로컬에서 mock으로 한다 |
| Supabase DB 500 MB에 다가감 | 변화 없음 | 7.1의 5번으로 크기를 보고, 필요하면 지우거나 6절대로 비운다 |

깨워 두는 장치는 두지 않는다. 이상할 때 Vercel Usage와 Supabase Usage 화면을 본다. 호출부호 없는 익명 사용자(24시간 넘은)와 7일 넘은 `cron.job_run_details`는 매일 `pg_cron`이 지운다.

### 7.3 오류 보기

- **Vercel → 프로젝트 → Logs**(함수 `api/submit-run`): 요청마다 JSON 한 줄 `status`·`why`·`ms`·`ticks`·`kind`·`user`. 본문·입력 기록·토큰·키·호출부호·IP는 싣지 않는다. 뜻밖의 예외는 스택이 따로 찍히고 응답은 빈 500이다.
- Hobby의 로그는 짧게만 남는다. 저장된 제출은 DB의 `unverified_why`·`daily_ok`로 본다(7.1의 5번). 저장 전에 떨어진 것(401·400·413·429·500)은 로그에만 있다.
- `ms`가 가장 긴 판의 기다림(30초 한도)과 Active CPU 어림의 실제 값이다.
