---
status: accepted
---

# 서버 재생 검증은 Vercel Node 함수에서 제출 요청 안에 끝낸다

기록 제출은 Vercel 함수 `/api/submit-run` 하나(Node 24.x, 서울 `icn1`)가 받고, 같은 요청 안에서 끝까지 재생해 검증까지 마친다. 응답이 올 때 검증된 기록인지는 이미 정해져 있어 "검증 대기" 상태, 큐, 나중 검증이 없다. Supabase Edge Function은 CPU 2초 한도에 가장 긴 문경 판(매 틱 해시를 빼도 4.9 s)이 걸려 쓰지 않는다.

## Considered Options

- **Supabase Edge Function(Deno)**: 데이터 곁에서 돌지만 CPU 한도 2초에 실제 지형 판이 들지 않는다. PRD 10.5의 "나중에 Edge Function으로 옮겨도"는 이것으로 닫는다.
- **받아 두고 나중에 검증하기(큐·크론)**: 요청이 짧아지지만 상태가 하나(검증 대기) 늘고 큐와 예약 작업, 그 실패 길을 지켜야 한다.
- **매 틱 상태 해시를 하며 재생하기**: 골든 테스트와 같은 길이지만 제출에는 견줄 해시가 없고 문경 판이 9.3 s로 두 배 가까이 든다.

## Consequences

- 서버는 시뮬레이션, 내용, 날짜 코드를 별칭 그대로 가져와 한 묶음으로 싣는다. 함수에 실리는 것은 그 배포의 `SIM_VERSION`과 식별자마다 지금 버전의 자료뿐이다(ADR 0009, 0026).
- `replay()`에 해시 없는 길과 "판이 끝났다"는 알림이 필요하다. 재생 중에는 `await`로 양보하지 않고, 재생 시간의 위는 시나리오의 작전 시간 한도가 막는다.
- 함수의 `maxDuration`은 60초, 클라이언트는 30초에서 끊고 못 보낸 판으로 둔다. Hobby의 CPU 한도에 닿으면 랭킹 자격이 있는 판만 재생하도록 줄인다([운영](https://github.com/DomineYH/observer/issues/260#issuecomment-7540336233)).
- 화면과 함수가 한 배포로 같이 바뀌므로 새로 받은 클라이언트는 늘 같은 버전의 함수를 만난다. 어긋나는 것은 배포 때 열려 있던 탭뿐이다(ADR 0026).

출처: [조사: 서버 함수에서 재생 검증을 돌릴 수 있는가](https://github.com/DomineYH/observer/issues/247#issuecomment-7539819657), [호스팅 구성 확정](https://github.com/DomineYH/observer/issues/250#issuecomment-7539910731), [재생 검증의 규칙](https://github.com/DomineYH/observer/issues/253#issuecomment-7540086751), ADR 0005.
