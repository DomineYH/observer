// 튜토리얼 각본 (#230): the first 판's 4구간 10단계 as data — what the 교관 띠 says and what it points at. When a step is
// done is the app's (src/app/tutorial.ts); the wording here can change without touching it. 교관 띠 분량: 제목 ~15자,
// 지시 문장 한 문장 ~45자.

export type StepId =
  | 'pick-op'
  | 'start-op'
  | 'identify-target'
  | 'lase-target'
  | 'call-fire'
  | 'send-loc'
  | 'send-desc'
  | 'send-corr'
  | 'send-eom'
  | 'review-debrief';
/** 구간: 1 작전 준비 · 2 관측 · 3 입력 · 4 결과 확인. */
export type SectionId = 1 | 2 | 3 | 4;
/** 아래 탭 of a narrow screen, as the screen names them. */
export type TutorialTab = 'input' | 'map' | 'targets' | 'log';
/** The controls marked for the 각본 (`data-tutorial`), and the 아래 탭 buttons. */
export type TutorialAnchor = 'start-btn' | 'lase-btn' | 'composer' | 'pos-report' | 'fire-btn' | `tab-${TutorialTab}`;

/** What to point at, by meaning: the screen turns it into pixels. */
export type TargetRef =
  | { kind: 'dom'; key: TutorialAnchor; tab?: TutorialTab }
  | { kind: 'map-point'; at: 'planned-op' | 'target'; radiusM: number }
  | { kind: 'view-point'; at: 'target' | 'last-impact' }
  | { kind: 'none' };

export interface TutorialStepDef {
  id: StepId;
  section: SectionId;
  title: string;
  instruction: string;
  target: TargetRef;
  /** The 아래 탭 its target lies in on a narrow screen; none for the 관측 화면 above the tabs. */
  requiredTab?: TutorialTab;
}

const COMPOSER: TargetRef = { kind: 'dom', key: 'composer' };

export const TUTORIAL_STEPS: readonly TutorialStepDef[] = [
  {
    id: 'pick-op',
    section: 1,
    title: '관측소 고르기',
    instruction: '지도에서 강조된 계획 관측소 부근을 눌러 관측소 후보를 정하세요.',
    target: { kind: 'map-point', at: 'planned-op', radiusM: 50 }, // 50 m: farther needs a 위치 보고 (sim prep.ts)
    requiredTab: 'map',
  },
  {
    id: 'start-op',
    section: 1,
    title: '작전 개시',
    instruction: "입력 탭에서 '관측소 점령 · 작전 개시'를 눌러 작전을 시작하세요.",
    target: { kind: 'dom', key: 'start-btn' },
    requiredTab: 'input',
  },
  {
    id: 'identify-target',
    section: 2,
    title: '표적 식별',
    instruction: '쌍안경을 켜고 강조된 적 보병을 눌러 표적으로 식별하세요.',
    target: { kind: 'view-point', at: 'target' },
  },
  {
    id: 'lase-target',
    section: 2,
    title: '레이저 거리측정',
    instruction: "적 보병을 조준한 채 '레이저 R'을 눌러 거리를 재세요.",
    target: { kind: 'dom', key: 'lase-btn' },
  },
  {
    id: 'call-fire',
    section: 3,
    title: '사격요구(경고명령)',
    instruction: "입력기에서 경고명령 '조정'을 확인하고 '송신'을 누르세요.",
    target: COMPOSER,
    requiredTab: 'input',
  },
  {
    id: 'send-loc',
    section: 3,
    title: '표적위치 송신',
    instruction: "레이저로 채워진 방안좌표를 확인하고 '송신'을 누르세요.",
    target: COMPOSER,
    requiredTab: 'input',
  },
  {
    id: 'send-desc',
    section: 3,
    title: '표적성질 송신',
    instruction: "식별된 표적성질과 기본 발수를 확인하고 '송신'을 누르세요.",
    target: COMPOSER,
    requiredTab: 'input',
  },
  {
    id: 'send-corr',
    section: 3,
    title: '수정 및 효력사 요청',
    instruction: "제안된 수정량을 확인하고 '다음'을 '효력사'로 바꿔 '송신'을 누르세요.",
    target: COMPOSER,
    requiredTab: 'input',
  },
  {
    id: 'send-eom',
    section: 3,
    title: '효과 관측과 임무끝',
    instruction: '사상 결과를 확인하세요.',
    target: COMPOSER,
    requiredTab: 'input',
  },
  {
    id: 'review-debrief',
    section: 4,
    title: '튜토리얼 완료',
    instruction: '관측소 고르기부터 임무끝까지 한 판을 마쳤습니다. 사후강평을 확인하세요.',
    target: { kind: 'none' },
  },
];

/** 보조 문구: waiting, the situation of the moment, and a 판 ended too soon. */
export const TUTORIAL_HINTS = {
  outOfView: '화면을 화살표 반대쪽으로 드래그하거나 1밀 조준으로 시선을 화살표 쪽으로 돌려 적 보병을 찾으세요.',
  noReturn: '반사가 없습니다. 표적이나 주변 지면을 조준해 다시 누르세요.',
  radioCheck: '기러기 통신 점검을 기다리는 중입니다…',
  reportDue: '계획 관측소와 떨어져 위치 보고가 열렸습니다. 먼저 송신하거나 건너뛰세요.',
  waitFdc: '기러기 응답을 기다리는 중입니다…',
  inFlight: '수정탄이 날아가고 있습니다. 탄착을 관측하세요.',
  fireReady: "'준비 쏴 F'를 눌러 발사하세요.",
  readjust: "'다음'을 '효력사'로 바꿔 다시 송신하세요.",
  ffeFlight: '효력사가 진행 중입니다. 탄착과 효과를 관측하세요.',
  sendEom: "효과를 고르고 '임무끝'으로 '송신'을 누르세요.",
  paused: '시간이 잠시 멈췄습니다.',
  alive: "적이 아직 살아 있습니다. '재효력사'나 '수정 후 효력사'를 골라 송신하세요.",
  newMission: '적이 아직 살아 있습니다. 새 사격요구로 마무리하세요.',
  incomplete: "필수 단계를 마치기 전에 판이 끝났습니다. '다시 하기'로 같은 조건에서 다시 시작하세요.",
} as const;

/** 좁은 화면: the step's target lies in a hidden 아래 탭. */
export const TAB_NOTES: Record<TutorialTab, string> = {
  input: "먼저 아래 '입력' 탭을 누르세요.",
  map: "먼저 아래 '지도' 탭을 누르세요.",
  targets: "먼저 아래 '표적' 탭을 누르세요.",
  log: "먼저 아래 '무전' 탭을 누르세요.",
};
