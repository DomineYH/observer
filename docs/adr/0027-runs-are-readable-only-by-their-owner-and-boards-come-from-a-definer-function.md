---
status: accepted
---

# `runs`는 본인만 읽고, 보드는 보드 열만 내주는 definer 함수 하나가 낸다

같은 날의 일일 판은 시드, 시나리오, 포가 누구에게나 같다. 그래서 남의 재생 자료를 읽을 수 있으면 1위의 입력 기록을 베껴 내는 것만으로 재생 검증을 그대로 통과한다. `runs`의 RLS는 본인 행 읽기 하나뿐이고(쓰기는 제출 함수의 secret 키만), 보드는 `anon`과 `authenticated`가 부를 수 있는 `security definer` 함수 `board_rows`가 보드에 보일 열(지금 호출부호와 순위 값)만 낸다. Supabase 주소는 배포 보호 밖에서 닿으므로 비공개 배포에서도 이렇게 한다.

## Considered Options

- **`runs` 공개 읽기**(PRD 10.3 초안): 보드를 뷰로 쉽게 내지만 남의 입력 기록이 모두 열린다.
- **`security_invoker` 보드 뷰**(Supabase 조사의 권고): 뷰가 RLS를 따르므로 보드를 보려면 `runs`가 공개 읽기여야 해 같은 문제가 남는다.

## Consequences

- 보드는 뷰 여럿이 아니라 함수 하나다(순위 기준 넷 × 일일·전체 기간). 일일 보드는 같은 함수에 시드 날짜를 넘긴 것이다.
- 사람마다 최고 하나는 `user_id`로 묶고 이름은 `profiles`의 지금 호출부호다. `runs`에 호출부호 열이 없다.
- 내 기록은 브라우저가 RLS 아래에서 본인 `runs`를 직접 읽는다. 남의 기록을 열어 보는 화면은 이 결정을 다시 열어야 만들 수 있다.
- definer 함수가 RLS를 건너뛰므로 내는 열에 `replay`·`user_id`가 없다는 것을 PGlite 시험이 잠근다.

출처: [기록의 표와 보드의 꼴](https://github.com/DomineYH/observer/issues/252#issuecomment-7540025670), [조사: Supabase 익명 로그인·키·RLS의 지금 규칙](https://github.com/DomineYH/observer/issues/246), [호스팅 구성 확정](https://github.com/DomineYH/observer/issues/250#issuecomment-7539910731), ADR 0021.
