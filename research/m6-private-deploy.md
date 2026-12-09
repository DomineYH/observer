# 조사 보고서: 배포를 비공개로 지키는 방법 (#248)

- **작업 지시**: `m6-r248-private-deploy` (`m6-map-245`, revision 1)
- **대상 이슈**: [DomineYH/observer#248](https://github.com/DomineYH/observer/issues/248) (상위 지도: [#245](https://github.com/DomineYH/observer/issues/245))
- **확인일**: 2026-12-09
- **기준 저장소 커밋**: `2669a69`
- **사실 라벨 기준**: `confirmed`(공식 문서·저장소 직접 확인) / `inferred`(확인된 사실과 저장소 구조에서 도출) / `unresolved`(제한된 탐색 범위에서 권위 있는 출처 미확인)

---

## 요약 결론

- **소유자 본인만** 여는 비공개 배포(운영 주소 + 미리보기 주소 모두)는 **Vercel Hobby 무료 요금제**의 `Vercel Authentication` + `All Deployments`로 추가 비용 없이 바로 가능하다(`confirmed`).
- **초대한 외부인**까지 열려면 Hobby의 1인 계정 제약(팀원 초대 불가, 공유 링크 계정당 1개 제한) 때문에, 무료 범위에서는 ① `Request Access` 승인 또는 ② Vercel `Routing Middleware`에 쿠키 기반 간단 문 넣기 또는 ③ Cloudflare Pages + Cloudflare Access(50명 무료, 단 런타임·25 MiB 제약) 중 하나를 골라야 한다(`confirmed` / `inferred`).
- **자동 확인(Playwright)과 `/api`·Supabase**: `Protection Bypass for Automation` 토큰이 Hobby에도 무료 포함되므로 Playwright와 `/api` 검증을 자동 통과시킬 수 있고, Supabase 호출은 외부 출처라 차단을 받지 않는다(`confirmed` / `inferred`).

---

## 1. Deployment Protection의 종류, 요금제별 조건, 운영 도메인 적용 여부

### 1.1 보호 방식과 요금제별 조건 (`confirmed`, 확인일 2026-12-09)

| 보호 방식 | 동작 | Hobby ($0) | Pro ($20/좌석/월) | Enterprise |
| :--- | :--- | :--- | :--- | :--- |
| **Vercel Authentication** (Vercel 로그인) | 권한 있는 Vercel 계정 로그인 요구 | **포함(무료)** | 포함 | 포함 |
| **Password Protection** (비밀번호) | 공유 비밀번호 입력 요구 | **불가** | **보호 프로젝트당 $20/월 추가** | 팀 단위 포함 |
| **Trusted IPs** (신뢰 IP) | 허용 IP/CIDR 대역만 통과 | **불가** | 불가 | **포함** |
| **Vercel Passport** (IdP 연동) | Okta·Entra ID 등 연동 | 불가 | 불가 | 맞춤 과금 |

- 출처: [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection), [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication), [Password Protection](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/password-protection), [Trusted IPs](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/trusted-ips) (모두 2026-12-09 확인).

### 1.2 운영 도메인에도 걸리는가 (`confirmed`, 확인일 2026-12-09)

- **Standard Protection**(새 프로젝트 기본값): 미리보기 배포·브랜치 URL·배포 고유 URL만 보호하고, **운영 도메인(커스텀 도메인 및 기본 운영 `*.vercel.app`)은 공개**한다.
- **All Deployments**: **운영 도메인을 포함한 모든 배포 URL**에 보호를 건다. **Hobby 요금제에서도 무료로 선택할 수 있다.**
- 출처: [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection), [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication) (2026-12-09 확인).

### 1.3 “소유자와 초대한 사람만” 조건의 Hobby 제약

- **소유자 본인만 접근**: Hobby에서 `Vercel Authentication` + `All Deployments`를 켜면 운영·미리보기 모두 소유자 본인의 Vercel 로그인만으로 막힌다(`confirmed`, [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication), 2026-12-09).
- **팀원 초대 불가**: Hobby는 개인 1인 계정이며 팀원(협업자)을 초대할 수 없다(`confirmed`, [Vercel Hobby Plan](https://vercel.com/docs/plans/hobby), 2026-12-09).
- **Shareable Links(공유 링크)**: 외부인이 로그인 없이 특정 배포를 볼 수 있는 링크를 발급할 수 있으나, Hobby는 **계정 전체에서 활성 공유 링크 1개**로 제한되며 배포 단위(미리보기 배포 기준) 기능이다(`confirmed`, [Shareable Links](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/sharable-links), 2026-12-09).
- **Request Access(접근 요청 승인)**: 보호 화면에서 비팀원 Vercel 계정이 접근을 요청하고 소유자가 승인하는 기능 자체는 모든 요금제에 있다(`confirmed`, [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication), 2026-12-09).
- **미확인 사항(`unresolved`, 확인일 2026-12-09)**: Hobby 요금제에서 `All Deployments`로 잠근 **운영 도메인**에 대해 비팀원(초대한 외부 Vercel 계정)의 `Request Access`를 승인했을 때, 이후 새 운영 배포가 올라가도 그 승인 권한이 유지되는지(또는 배포마다 다시 승인해야 하는지)는 공식 문서에서 명확한 명세를 확인하지 못했다.

---

## 2. 비공개 GitHub 저장소 연결 조건과 Hobby 요금제 사용 제한

### 2.1 비공개 GitHub 저장소 연결 조건 (`confirmed`, 확인일 2026-12-09)

- **개인 비공개 저장소 연결 가능**: Hobby 요금제에서 개인 소유 비공개 GitHub 저장소를 무료로 연결해 배포할 수 있다.
- **단독 작성자 제약**: Hobby는 팀 협업을 지원하지 않으므로, 비공개 저장소의 자동 Git 배포는 **커밋 작성자가 Vercel/GitHub 개인 계정 소유자와 일치**할 때만 동작한다. GitHub Organization 소유 비공개 저장소나 여러 기여자가 함께 올리는 비공개 저장소는 Pro 요금제가 필요하다.
- **저장소당 프로젝트 수**: 단일 Git 저장소에 최대 25개 Vercel 프로젝트 연결 가능.
- 출처: [Vercel Hobby Plan](https://vercel.com/docs/plans/hobby), [Vercel Limits](https://vercel.com/docs/limits) (2026-12-09 확인).

### 2.2 Hobby 요금제의 주요 사용 제한 (`confirmed`, 확인일 2026-12-09)

| 항목 | Hobby 무료 한도 | 비고 |
| :--- | :--- | :--- |
| 이용 목적 | 비상업적 개인 프로젝트 전용 | Fair Use Guidelines 적용 |
| 팀원 수 | 1명(소유자 본인) | 협업자 추가 불가 |
| Fast Data Transfer (CDN 전송량) | **월 100 GB** | 정적 자산·페이지 전송 |
| Fast Origin Transfer (CDN↔함수) | **월 10 GB** | `/api` 응답 등 오리진 전송 |
| CDN Requests (구 Edge Requests) | **월 1,000,000건** | 모든 CDN 요청 |
| Vercel Functions 호출 / CPU / 메모리 | **월 1,000,000회** / Active CPU 4시간 / 360 GB-시간 | 최대 실행 시간 300초 |
| 배포 횟수 / 빌드 시간 / 프로젝트 수 | 하루 100회 / 배포당 45분 / 계정당 200개 | — |
| 한도 초과 시 | **일시 정지**(30일 주기 초기화까지) | 자동 초과 과금 없음 |

- 출처: [Vercel Hobby Plan](https://vercel.com/docs/plans/hobby), [Vercel Limits](https://vercel.com/docs/limits), [Fair Use Guidelines](https://vercel.com/docs/limits/fair-use-guidelines) (2026-12-09 확인).

---

## 3. 보호 적용 시 `/api` 함수·Supabase 호출·Playwright 자동 확인(우회 토큰)

### 3.1 Protection Bypass for Automation (`confirmed`, 확인일 2026-12-09)

- **요금제**: **Hobby 포함 모든 요금제에서 무료**로 사용할 수 있다.
- **발급**: `Project Settings > Deployment Protection > Protection Bypass for Automation`에서 비밀 토큰을 생성하면, Vercel이 배포 환경에 `VERCEL_AUTOMATION_BYPASS_SECRET` 시스템 환경 변수로도 자동 제공한다.
- **전달 방식**:
  - HTTP 헤더(권장): `x-vercel-protection-bypass: <secret>`
  - 쿼리 매개변수: `?x-vercel-protection-bypass=<secret>` (로그·프록시 노출 위험이 있어 헤더 권장)
  - 세션 쿠키 발급: `x-vercel-set-bypass-cookie: true` (크로스사이트 맥락이면 `samesitenone`)를 함께 보내면 Vercel이 우회 쿠키를 심어 이후 정적 자산·`/api` 요청·페이지 이동이 자동 통과된다.
- **우회 불가 범위**: DDoS 방어, 속도 제한, WAF 보안 챌린지는 우회하지 못한다.
- 출처: [Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation) (2026-12-09 확인).

### 3.2 `/api` 함수 호출 (`/api/daily`, `/api/submit-run`)

- **사람 검수(브라우저 로그인 후)**: 브라우저가 Vercel 인증을 통과하면 인증 쿠키가 유지되므로, 같은 출처의 `/api/*` 호출은 별도 우회 토큰 없이 그대로 통과한다(`inferred`, [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication) 및 PRD 10.5 구성 근거, 2026-12-09).
- **CI·스크립트 직접 호출**: `x-vercel-protection-bypass` 헤더를 요청에 포함하면 `/api/*` 함수로 통과한다(`confirmed`, [Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation), 2026-12-09).

### 3.3 Supabase 호출 (계정·기록 보관소)

- 브라우저 → Supabase(`*.supabase.co`, 익명 로그인·호출부호·보드 조회)와 Vercel `/api` 함수 → Supabase 호출은 모두 Vercel 배포 밖으로 나가는 외부 요청이므로 **Vercel Deployment Protection에 막히지 않는다**(`inferred`, PRD 10.5 및 [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection) 동작 구조 근거, 2026-12-09).
- **보안·CORS 주의점**: Playwright에서 `extraHTTPHeaders`에 `x-vercel-protection-bypass`를 전역으로 넣으면 Supabase 같은 외부 도메인 요청에도 우회 비밀 토큰이 실려 나가 토큰 유출 및 CORS preflight 실패를 부를 수 있다(`confirmed`, [Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation), 2026-12-09).

### 3.4 Playwright 자동 확인(에이전트 점검·수용 테스트) (`confirmed`, 확인일 2026-12-09)

- Playwright에서는 `page.route`로 **대상 Vercel 출처 요청에만** `x-vercel-protection-bypass`와 `x-vercel-set-bypass-cookie: true` 헤더를 붙이거나, 첫 진입 시 쿠키만 발급받도록 구성하면 로그인 화면 없이 페이지·정적 자산·`/api`를 모두 통과하고 Supabase로 토큰이 새지 않는다.
- 출처: [Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation) (2026-12-09 확인).

---

## 4. 보호가 부족할 때 쓸 다른 길과 그 값

| 대안 | 방식 | 비용 | 장단점 (OBSERVER M6 기준) | 출처 및 라벨 |
| :--- | :--- | :--- | :--- | :--- |
| **A. Vercel Hobby + 직접 넣는 간단한 문** | 루트 `proxy.ts`(또는 `middleware.ts`) Routing Middleware로 공유 암호/쿠키 검사 | **$0/월** (Hobby Function Invocations 월 100만 회 한도 소모) | PRD 10.5(Vercel 정적 + Node.js `/api`)를 그대로 유지하면서 초대한 사람에게 공유 암호로 열 수 있음. **주의(`inferred`)**: HTTP Basic Auth는 `Authorization` 헤더를 점유해 `/api/submit-run`의 Supabase Bearer JWT와 충돌할 수 있으므로, **쿠키 기반 간단 문**이나 `/api` 인증 헤더 분리가 안전함. | [Vercel Routing Middleware](https://vercel.com/docs/routing-middleware) (`confirmed`, 2026-12-09) |
| **B. Cloudflare Pages + Cloudflare Access** | Zero Trust Free의 이메일 OTP/GitHub 로그인으로 운영·미리보기 보호 | **$0/월** (최대 50명 무료, 초과 시 $7/인/월; 정적 대역폭 무제한) | 초대한 사람(최대 50명) 관리가 가장 깔끔함. **단점**: 정적 파일 **25 MiB 상한**(추후 인식기 자료 불가, R2 분리 필요), `/api`가 Node.js가 아닌 Cloudflare Workers 런타임이라 PRD 10.5와 어긋남. | [Cloudflare Pages Limits](https://developers.cloudflare.com/pages/platform/limits/), [Preview Access](https://developers.cloudflare.com/pages/configuration/preview-deployments/#customize-preview-deployments-access), [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/) (`confirmed`, 2026-12-09) |
| **C. Vercel Pro (+ Password Protection)** | Pro 팀 초대(Vercel Authentication) 또는 프로젝트 비밀번호 보호 | **월 $20/좌석** (+ 비밀번호 보호 **월 $20/프로젝트** = 최소 월 $40) | 설정이 가장 단순하고 코드 변경 없음. 비공개 개발 단계에서는 고정비 부담. | [Vercel Password Protection](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/password-protection) (`confirmed`, 2026-12-09) |
| **D. Netlify** | 대시보드 비밀번호 보호 | Free($0) **불가**, **Pro 월 $20부터** | 무료 요금제에서는 비공개 보호가 되지 않아 대안 이점이 적음. | [Netlify Visitor Access Control](https://docs.netlify.com/security/secure-access-to-sites/visitor-access-control/) (`confirmed`, 2026-12-09) |

---

## 5. 지형 파일·음성 입력 인식기 자료의 크기·전송량 한도

### 5.1 이 저장소의 실제 정적 자산 크기 (`confirmed`, 2026-12-09 저장소 직접 확인)

- **지형 파일**: [src/adapters/realTerrain/mungyeong/terrain.bin](file:///mnt/c/dev/observer/src/adapters/realTerrain/mungyeong/terrain.bin) = **702 KB** (약 0.7 MB).
  - 참고: 가공 전 원자료 스냅샷(`terrain/mungyeong/snapshot/ground.bin`, 1.2 MB)은 가공 입력이며 플레이어에게 보내는 지형 파일이 아니다.
- **음성 입력의 인식기 자료**: [scripts/voice-fetch.sh](file:///mnt/c/dev/observer/scripts/voice-fetch.sh) 및 [ADR 0023](file:///mnt/c/dev/observer/docs/adr/0023-voice-input-hears-only-the-open-forms-words-with-an-on-device-open-model.md) 기준 `vosk-model-small-ko-0.22` = **82 MiB** (`.tar.gz`로 묶어 `public/voice/`에 두며 저장소 미포함·git-ignored). [#245](https://github.com/DomineYH/observer/issues/245) 결정상 음성 입력은 M6 범위 밖이며 완성 뒤 작업이다.

### 5.2 호스트별 크기·전송량 한도 대조

| 항목 | Vercel Hobby (`confirmed`) | Cloudflare Pages Free (`confirmed`) | OBSERVER 영향 (`inferred`) |
| :--- | :--- | :--- | :--- |
| 개별 정적 파일 상한 | CLI 정적 업로드 **100 MB** (Pro 1 GB) ※1 | **25 MiB** (전 요금제 고정, 증설 불가) | 지형 파일(702 KB)은 양쪽 모두 여유. 인식기 자료(82 MiB)는 Vercel 100 MB 안에는 드나 여유가 18 MiB뿐이고, Cloudflare Pages는 **불가**(R2 분리 필수). |
| 함수 요청 본문 / 번들 상한 | 요청 본문 **4.5 MB** / 번들 압축 해제 **250 MB** | Workers 스크립트 제한 별도 | 정적 파일은 CDN으로 나가므로 4.5 MB 함수 본문 한도는 지형·인식기 파일에 적용되지 않음. (`/api/submit-run` 재생 자료 본문만 4.5 MB 아래 유지.) |
| 월 전송량 한도 | **Fast Data Transfer 100 GB/월** | 정적 자산 **무제한 무료** | Vercel Hobby 기준 지형 파일(702 KB)은 약 **149,000회/월** 가능(비공개 배포에서 충분). 추후 인식기 자료(82 MiB)를 Vercel에서 직접 서빙하면 약 **1,248회/월**로 100 GB 도달 → 공개 전환 시 R2 등 외부 저장소 분리 권장. |

- ※1 **미확인 사항(`unresolved`, 확인일 2026-12-09)**: Vercel 공식 한도 문서의 100 MB 수치는 CLI 정적 파일 업로드 한도로 표기되어 있으며, Git 빌드 산출물(`dist/`)의 단일 정적 파일 상한이 CLI와 동일한 100 MB인지 별도 기준인지는 공식 문서에서 명시적 분리 표기를 찾지 못했다.
- 출처: [Vercel Limits](https://vercel.com/docs/limits), [Vercel Hobby Plan](https://vercel.com/docs/plans/hobby), [Cloudflare Pages Limits](https://developers.cloudflare.com/pages/platform/limits/) (모두 2026-12-09 확인).

---

## 한 줄 권장안

M6 비공개 배포는 **Vercel Hobby + `Vercel Authentication`(`All Deployments`) + `Protection Bypass for Automation`**으로 무료 구성하고, 소유자 외 테스터를 여럿 초대해야 하면 쿠키 기반 간단 문(`Routing Middleware`)을 얹고 추후 82 MiB 인식기 자료는 공개 전환 때 R2로 분리한다.
