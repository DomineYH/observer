// 튜토리얼 실행 제어기 (#235): owns tutorial progress, UI/reset state, entry state, and auto-pause lifecycle
// behind one cohesive boundary consumed by src/app/main.tsx.
import type { Input, Point, ReadonlySimState, RecordedInput, TerrainData } from '@sim';
import type { TutorialSetup, TutorialTab } from '@content/tutorial';
import type { TutorialEntryState } from '@ui/TutorialEntry';
import type { TargetWorld } from '@ui/tutorialOverlay';
import { advanceTutorial, createTutorialProgress, type TutorialProgress, type TutorialUiState, type TutorialView } from './tutorial';
import {
  createTutorialResetState,
  markTutorialCompleted,
  markTutorialDismissed,
  shouldLiftTutorialAutoPause,
  tutorialEntryState,
  tutorialStartHref,
  type KeyValueStorage,
  type TutorialResetState,
} from './tutorialStore';

export interface TutorialResetSnapshot {
  readonly count: number;
  readonly state: TutorialResetState | null;
}

export interface TutorialControllerOptions {
  isTutorial: boolean;
  setup: TutorialSetup | null;
  storage: KeyValueStorage | null;
  isNarrow: () => boolean;
  notify: () => void;
  onAutoPause: () => void;
  onExit: () => void;
}

export interface TutorialController {
  readonly active: boolean;
  readonly setup: TutorialSetup | null;
  readonly view: TutorialView | null;
  readonly entryState: TutorialEntryState;
  readonly reset: TutorialResetSnapshot;
  sync(state: ReadonlySimState, log: readonly RecordedInput[], debriefOpen: boolean, forceNotify?: boolean): void;
  setTab(tab: TutorialTab, state: ReadonlySimState, log: readonly RecordedInput[], debriefOpen: boolean): void;
  clearAutoPause(): void;
  liftAutoPause(input: Pick<Input, 'a'>): boolean;
  restart(terrain: TerrainData, prevGames: number): TutorialResetState | null;
  dismissEntry(): void;
  startHref(search: string): string;
  exit(): void;
  targetWorld(state: ReadonlySimState): TargetWorld | null;
  lastImpactWorld(state: ReadonlySimState): Point | null;
}

export function safeLocalStorage(): KeyValueStorage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/** In-memory storage fallback for adapters when browser localStorage is blocked. */
export function memoryFallbackStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
}

/** Read-empty, write-failing storage fallback so archive submissions report save failure honestly when blocked. */
export const UNAVAILABLE_STORAGE: KeyValueStorage = {
  getItem: () => null,
  setItem() {
    throw new DOMException('storage unavailable', 'SecurityError');
  },
};

export function createTutorialController(opts: TutorialControllerOptions): TutorialController {
  const { isTutorial, setup, storage, isNarrow, notify, onAutoPause, onExit } = opts;
  let progress: TutorialProgress = createTutorialProgress();
  let ui: TutorialUiState = { narrow: isNarrow(), tab: 'input', debriefOpen: false };
  let view: TutorialView | null = null;
  let autoPaused = false;
  let entry: TutorialEntryState = isTutorial ? 'dismissed' : tutorialEntryState(storage);
  let resetSnapshot: TutorialResetSnapshot = { count: 0, state: null };

  const sync = (state: ReadonlySimState, log: readonly RecordedInput[], debriefOpen: boolean, forceNotify = false): void => {
    if (!isTutorial) return;
    const prevStep = progress.step;
    const prevStatus = progress.status;
    ui = { narrow: isNarrow(), tab: ui.tab, debriefOpen };
    const advanced = advanceTutorial(progress, state, log, ui);
    progress = advanced.progress;
    view = advanced.view;
    let shouldNotify = forceNotify;
    if (advanced.view.shouldAutoPause) {
      autoPaused = true;
      onAutoPause();
      shouldNotify = true;
    }
    if (advanced.view.completedNow) {
      markTutorialCompleted(storage);
      entry = 'completed';
      shouldNotify = true;
    } else if (advanced.progress.step !== prevStep || advanced.view.status !== prevStatus) {
      shouldNotify = true;
    }
    if (shouldNotify) notify();
  };

  return {
    active: isTutorial,
    setup,
    get view() {
      return view;
    },
    get entryState() {
      return entry;
    },
    get reset() {
      return resetSnapshot;
    },
    sync,
    setTab(tab, state, log, debriefOpen) {
      if (!isTutorial) return;
      ui = { ...ui, tab };
      sync(state, log, debriefOpen, true);
    },
    clearAutoPause() {
      autoPaused = false;
    },
    liftAutoPause(input) {
      if (!isTutorial || !shouldLiftTutorialAutoPause(autoPaused, input)) return false;
      autoPaused = false;
      return true;
    },
    restart(terrain, prevGames) {
      if (!setup) return null;
      const next = createTutorialResetState(setup, terrain, prevGames);
      autoPaused = next.autoPaused;
      progress = next.progress;
      ui = { narrow: isNarrow(), tab: next.tab, debriefOpen: false };
      resetSnapshot = { count: resetSnapshot.count + 1, state: next };
      return next;
    },
    dismissEntry() {
      markTutorialDismissed(storage);
      entry = 'dismissed';
      notify();
    },
    startHref: tutorialStartHref,
    exit: onExit,
    targetWorld(state) {
      const p = state.platoons[0];
      if (!p) return null;
      // 식별 takes only a seen member near the press, and on real terrain the seen ones can stray 5–15 mils off the
      // platoon's centre (#243): ring the seen member nearest that centre, else the centre itself, marked unseen.
      let at: Point = p;
      let best = Infinity;
      for (const m of p.members) {
        const d = (m.x - p.x) ** 2 + (m.y - p.y) ** 2;
        if (m.vis && d < best) [at, best] = [m, d];
      }
      return { x: at.x, y: at.y, seen: best < Infinity };
    },
    lastImpactWorld(state) {
      const imp = state.missions.at(-1)?.impacts.at(-1);
      return imp ? { x: imp.x, y: imp.y } : null;
    },
  };
}
