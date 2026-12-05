# 시제품 보고: 안내 화면의 꼴 (#228)

가지: `prototype/m5-tutorial-ui` (main에 넣지 않는다)  
실행: `npm run dev` → `http://localhost:5173/?seed=20261106&variant=A|B|C&step=prep-map|prep-start|obs-view|input-composer|incomplete|debrief|entry`

## 1. 세 변형의 구조 차이

| 변형 | 이름 | 구조 |
| --- | --- | --- |
| **A** | 근접 말풍선 + SVG 스포트라이트 | 전체 화면 반투명 어둡힘 + SVG 구멍 스포트라이트 + 대상 근처 고정 말풍선(좁은 화면 하단 고정 바) |
| **B** | 상단 고정 교관 띠 + 비차단 테두리 | 화면 맨 위 문서 흐름 안의 1줄 교관 띠(4구간 진행표 + 지시 + `다시 하기`/`튜토리얼 나가기`) + 어둡힘 없는 청록 강조 테두리/원 |
| **C** | 입력 칸 도킹 카드 + SVG 지시선 | 넓은 화면 `[data-panel="input"]` 상단(좁은 화면 활성 탭 상단) 도킹 카드 + 대상까지 점선 SVG 지시선 |

## 2. 실측 결과 (`shots/metrics.json`, `1280×900` · `390×844`)

| 항목 | A (말풍선) | B (상단 교관 띠) | C (입력 칸 카드) |
| --- | --- | --- | --- |
| 주요 조작 가림 발생 (9케이스 중) | **5건** (최대 `53,705 px²`) | **0건 (`0 px²`)** | **0건 (`0 px²`)** |
| 넓은 화면 `obs-view` 가림 | `53,475 px²` (관측 캔버스 중앙 가림) | `0 px²` | `0 px²` |
| 좁은 화면 `prep-map` 지도 탭 가림 | `25,362 px²` (지도 하단 가림) | `0 px²` | `0 px²` |
| `prep-map` 넓은 화면 `작전 개시` Y (기준 1049) | 1049 (+0 px) | **1101 (+52 px)** | 1204 (+155 px) |
| `prep-map` 좁은 화면 `작전 개시` Y (기준 1333) | 1333 (+0 px) | **1446 (+113 px)** | 1483 (+150 px) |
| 강조 위 클릭 통과 (`prep-start`) | 통과 (`true`) | 통과 (`true`) | 통과 (`true`) |
| 입력기 `select` 포커스 유지 | 유지 (`true`) | 유지 (`true`) | 유지 (`true`) |
| SVG `pointer-events` | `none` | `none` | `none` |

## 3. 스크린숏 육안 확인으로 드러난 설계 교훈

1. **A(근접 말풍선)의 구조적 한계 & `@floating-ui/dom` 불필요 확정 (#222 관문 해결)**:
   - OBSERVER 화면은 관측 캔버스·지도·입력기·무전 기록이 빈틈없이 꽉 차 있어, 말풍선을 어느 방향으로 뒤집어도 관측 화면(`A-obs-view-desktop.png`, 아군 2소대 일대 가림)이나 지도(`A-prep-map-narrow-maptab.png`)를 덮는다.
   - `prep-map` 넓은 화면(`A-prep-map-desktop.png`)에서는 `MapPanel`이 첫 화면 아래(y > 900)에 있어 어둡힘 마스크가 화면 전체를 덮은 채 말풍선과 구멍이 화면 밖으로 사라졌다.
   - B(상단 고정 띠)를 채택하면 떠다니는 말풍선이 없어 **위치 계산 라이브러리(`@floating-ui/dom`)가 원천적으로 필요 없다**.
2. **B(상단 고정 교관 띠)의 강점과 보완할 4가지**:
   - 넓은 화면(`B-obs-view-desktop.png`, `B-obs-view-offfov-desktop.png`, `B-input-composer-desktop.png`)에서 모든 조작이 100% 밝고 가림이 0이며, 청록 강조(`#58c4dc`)와 상단 계층 덕분에 올리브/호박색 `무전 기록`과 전혀 헷갈리지 않는다.
   - **보완 1 (스크롤 고정 + 화면 밖 자동 이동)**: 넓은 화면 `작전 준비`처럼 대상(`지도`, `작전 개시`)이 첫 화면 아래에 있을 때, 단계가 바뀌면 대상 영역으로 부드럽게 스크롤(`scrollIntoView({ block: 'nearest' })`)하고, 상단 교관 띠에 `position: sticky; top: 0`을 두어 아래로 내려가도 안내가 상단에 유지되게 한다.
   - **보완 2 (좁은 화면 `100dvh` 유연 배치)**: 좁은 화면(`390×844`)에서 `calc(100dvh - 58px)` 고정 빼기는 문장이 3줄로 접힐 때 지도 아래 단추를 일부 잘랐다(`B-prep-map-narrow-maptab.png`). 바깥 래퍼를 `display: flex; flex-direction: column; height: 100dvh`로 두고 `.app`을 `flex: 1; min-height: 0`으로 놓아 띠 높이에 맞춰 자동 계산되게 한다.
   - **보완 3 (강조 라벨 겹침 회피)**: 좁은 화면에서 `LowerTabs`의 `지도` 탭 버튼 위에 띄운 작은 SVG 라벨(`지도 탭 열기`)이 바로 위 `레이저 R`·조준 단추를 살짝 가렸다(`B-prep-map-narrow.png`). 탭 버튼 강조에는 테두리만 두고 문구는 교관 띠에만 표시해 겹침을 0으로 만든다.
   - **보완 4 (`사후강평` 중복 제거)**: `B-debrief-desktop.png`에서 `사후강평`과 상단 교관 띠의 `다시 하기`/`튜토리얼 나가기`가 중복되었다. `phase === 'ended'`(`Debrief` 표시 중)에는 상단 교관 띠를 숨기고 `사후강평` 상자가 완료/미완료 안내와 액션을 전담한다.
3. **C(입력 칸 도킹 카드 + SVG 지시선)의 한계**:
   - 넓은 화면 `prep-map`에서 지시선이 관측 화면을 가로질러 아래로 뻗어 시각적으로 어수선하고(`C-prep-map-desktop.png`), `input-composer`에서도 지시선이 `작전 개시`·`보낼 문장` 글자 위를 지나갔다(`C-input-composer-desktop.png`). 또한 오른쪽 좁은 열을 차지해 `작전 개시`까지 굴림이 가장 컸다(+155 px).
4. **#226 진입 띠 & #227 `교신 절차` 단추 확인 (`entry-first-desktop.png`, `entry-first-narrow.png`, `B-input-composer-desktop.png`)**:
   - `판 정보` 위의 청록 진입 띠와 `<PrepPanel>` 아래 `교신 절차` 단추 모두 넓은·좁은 화면에서 기존 조작을 가리지 않고 자연스럽게 자리 잡았다.
