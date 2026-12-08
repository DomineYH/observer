// 튜토리얼 각본 (#225, #230): which of the 10 steps the player is on, worked out after every tick from three things only —
// the simulation's state, the accepted 입력 기록 and the screen's tab and 사후강평. It never sends an input (ADR 0003)
// and never reads the 무전 기록's text or the 입력기's unsent form. Steps only go forward; the caller keeps the progress.
import type { ReadonlySimState, RecordedInput } from '@sim';
import { TAB_NOTES, TUTORIAL_HINTS as HINTS, TUTORIAL_STEPS, type SectionId, type StepId, type TargetRef, type TutorialTab } from '@content/tutorial';

export interface TutorialUiState {
  narrow: boolean;
  tab: TutorialTab;
  debriefOpen: boolean;
}

export type TutorialStatus = 'active' | 'incomplete' | 'complete';

export interface TutorialProgress {
  step: StepId;
  status: TutorialStatus;
  /** The 자동 일시정지 condition held at the last look: the signal is given once each time it starts to hold. */
  autoPausedForEom: boolean;
}

/** What the 교관 띠 and the highlight show now. */
export interface TutorialView {
  step: StepId;
  stepIndex: number;
  stepCount: number;
  section: SectionId;
  status: TutorialStatus;
  title: string;
  instruction: string;
  note: string | undefined; // 보조 문구 of the moment
  target: TargetRef;
  hiddenTabNote: string | undefined; // 좁은 화면: the target's 아래 탭 is not the open one
  hideStrip: boolean; // the 사후강평 is open and carries the buttons
  /** Pause before the next tick: 효과 관측 with every combat unit down, the 8 s to the end running. */
  shouldAutoPause: boolean;
  /** Completed at this look: record it once. */
  completedNow: boolean;
}

interface Seen {
  s: ReadonlySimState;
  log: readonly RecordedInput[];
  ui: TutorialUiState;
}
interface Guide {
  target?: TargetRef;
  instruction?: string;
  note?: string;
}
interface StepRule {
  done(seen: Seen): boolean;
  guide?(seen: Seen): Guide;
}

const NONE: TargetRef = { kind: 'none' };
const FIRE_BUTTON: Guide = { target: { kind: 'dom', key: 'fire-btn' }, note: HINTS.fireReady };
const INST = Object.fromEntries(TUTORIAL_STEPS.map((d) => [d.id, d.instruction])) as Record<StepId, string>;

const mission = (s: ReadonlySimState) => s.missions.at(-1);
/** 지명사 at 사격준비 끝: the battery waits for 준비 쏴. */
const amcReady = (s: ReadonlySimState) => s.radio.stage === 'ready' && mission(s)?.description?.control === 'amc';
/** 임무끝 taken since the last mission was opened (호출 or 전이). */
const eomSent = (log: readonly RecordedInput[]) => log.findLastIndex((i) => i.a === 'eom') > log.findLastIndex((i) => i.a === 'call' || i.a === 'shift');
/** Actual clear (every combat unit neutralized/destroyed, none overran, observer alive), matching sim/record.ts. */
const cleared = (s: ReadonlySimState) => s.clearTick >= 0 && !s.observerLost;
/** Clear-driven 8 s end countdown running (excludes overrun countdowns where clearTick stays -1). */
const clearing = (s: ReadonlySimState) => cleared(s) && s.endAt >= 0;
/** Direct 효력사 has reached effect observation (currently in effect, already reported effect, or opened a follow-up mission). */
const effectReached = (s: ReadonlySimState) => s.radio.stage === 'effect' || mission(s)!.report !== null || s.missions.length > 1;

const RULES: Record<StepId, StepRule> = {
  'pick-op': { done: ({ s }) => s.picked || s.phase !== 'prep' },
  'start-op': { done: ({ s }) => s.phase === 'live' },
  'identify-target': { done: ({ s }) => s.platoons.some((p) => p.intel.stage >= 1) },
  'lase-target': {
    done: ({ s }) => s.lases.some((l) => l.range !== null),
    guide: ({ s }) => (s.lases[0] && !s.lases[0].range ? { note: HINTS.noReturn } : {}),
  },
  'call-fire': {
    done: ({ s }) => s.missions.length >= 1,
    // 우회 1: away from the planned post no 사격요구 is taken until the 위치 보고 is sent or skipped.
    // Check radio stage before reportDue so pos-report is targeted only once PositionForm is mounted.
    guide: ({ s }) =>
      s.radio.stage === 'off'
        ? { note: HINTS.radioCheck }
        : s.radio.stage === 'wait'
          ? { note: HINTS.waitFdc }
          : s.reportDue
            ? { target: { kind: 'dom', key: 'pos-report' }, note: HINTS.reportDue }
            : {},
  },
  'send-loc': {
    done: ({ s }) => mission(s)!.location !== null, // 좌표 or 극좌표 (우회 3)
    guide: ({ s }) => (s.radio.stage === 'wait' ? { note: HINTS.waitFdc } : {}),
  },
  'send-desc': {
    // 바로 효력사 (우회 2): wait here through FDC wait/flight, then skip send-corr once effect opens.
    done: ({ s }) => {
      const m = mission(s)!;
      return m.description !== null && (m.phase !== 'ffe' || effectReached(s));
    },
    guide: ({ s }) => {
      const m = mission(s)!;
      if (amcReady(s)) return FIRE_BUTTON;
      if (s.radio.stage === 'ready' || s.radio.stage === 'flight') return { target: NONE, note: HINTS.ffeFlight };
      if (s.radio.stage === 'wait') return m.description !== null ? { target: NONE, note: HINTS.waitFdc } : { note: HINTS.waitFdc };
      return {};
    },
  },
  'send-corr': {
    // Distinguish a correction requesting 효력사 (corrections > 0) from a direct 효력사 call (skip at effect).
    done: ({ s }) => {
      const m = mission(s)!;
      return m.phase === 'ffe' && (m.corrections > 0 || effectReached(s));
    },
    guide: ({ s }) => {
      const m = mission(s)!;
      if (s.radio.stage === 'adjust') return m.corrections > 0 ? { note: HINTS.readjust } : {}; // 우회 4
      if (amcReady(s)) return FIRE_BUTTON;
      return { target: m.impacts.length > 0 ? { kind: 'view-point', at: 'last-impact' } : NONE, note: HINTS.inFlight };
    },
  },
  'send-eom': {
    // 우회 5: a 임무끝 with the enemy still up ends nothing; the step waits for an actual clear.
    done: ({ s, log }) => clearing(s) && eomSent(log),
    guide: ({ s }) => {
      const m = mission(s);
      if (amcReady(s)) return FIRE_BUTTON;
      if (s.radio.stage === 'idle')
        return s.reportDue
          ? { target: { kind: 'dom', key: 'pos-report' }, instruction: INST['call-fire'], note: HINTS.reportDue }
          : { instruction: INST['call-fire'], note: HINTS.newMission };
      if (s.radio.stage === 'loc') return { instruction: INST['send-loc'] };
      if (s.radio.stage === 'desc') return { instruction: INST['send-desc'] };
      if (s.radio.stage === 'adjust')
        return { instruction: INST['send-corr'], note: m && m.corrections > 0 ? HINTS.readjust : undefined };
      if (s.radio.stage === 'ready' || s.radio.stage === 'flight') {
        if (m?.phase === 'adjust')
          return {
            target: m.impacts.length > 0 ? { kind: 'view-point', at: 'last-impact' } : NONE,
            instruction: INST['send-corr'],
            note: HINTS.inFlight,
          };
        return { target: NONE, note: HINTS.ffeFlight };
      }
      if (s.radio.stage === 'wait') {
        if (m && m.location === null) return { target: NONE, instruction: INST['send-loc'], note: HINTS.waitFdc };
        if (m && m.description === null) return { target: NONE, instruction: INST['send-desc'], note: HINTS.waitFdc };
        if (m?.phase === 'adjust') return { target: NONE, instruction: INST['send-corr'], note: HINTS.inFlight };
        return { target: NONE, note: HINTS.waitFdc };
      }
      if (s.radio.stage === 'off') return { target: NONE, note: HINTS.radioCheck };
      if (s.radio.stage === 'effect' && clearing(s)) return { note: HINTS.paused };
      return clearing(s) ? {} : { note: HINTS.alive };
    },
  },
  'review-debrief': { done: ({ s, ui }) => s.phase === 'ended' && cleared(s) && ui.debriefOpen },
};

export const createTutorialProgress = (): TutorialProgress => ({ step: 'pick-op', status: 'active', autoPausedForEom: false });

/** Moves on through every step whose rule now holds; a 판 that ends before the last step is incomplete. */
export function advanceTutorial(
  prev: TutorialProgress,
  state: ReadonlySimState,
  log: readonly RecordedInput[],
  ui: TutorialUiState,
): { progress: TutorialProgress; view: TutorialView } {
  const seen: Seen = { s: state, log, ui };
  const last = TUTORIAL_STEPS.length - 1;
  let i = TUTORIAL_STEPS.findIndex((d) => d.id === prev.step);
  let status = prev.status;
  while (status === 'active' && RULES[TUTORIAL_STEPS[i]!.id].done(seen)) {
    if (i === last) status = 'complete';
    else i++;
  }
  if (status === 'active' && state.phase === 'ended' && (i < last || !cleared(state))) status = 'incomplete';

  const def = TUTORIAL_STEPS[i]!;
  const guide = status === 'incomplete' ? { target: NONE, note: HINTS.incomplete } : (RULES[def.id].guide?.(seen) ?? {});
  const target = guide.target ?? def.target;
  const tab = ui.narrow && def.requiredTab !== ui.tab && (target.kind === 'dom' || target.kind === 'map-point') ? def.requiredTab : undefined;
  const pausing = status === 'active' && def.id === 'send-eom' && state.radio.stage === 'effect' && clearing(state);
  return {
    progress: { step: def.id, status, autoPausedForEom: pausing },
    view: {
      step: def.id,
      stepIndex: i,
      stepCount: TUTORIAL_STEPS.length,
      section: def.section,
      status,
      title: def.title,
      instruction: guide.instruction ?? def.instruction,
      note: guide.note,
      target: tab ? { kind: 'dom', key: `tab-${tab}` } : target,
      hiddenTabNote: tab && TAB_NOTES[tab],
      hideStrip: ui.debriefOpen,
      shouldAutoPause: pausing && !prev.autoPausedForEom,
      completedNow: status === 'complete' && prev.status !== 'complete',
    },
  };
}
