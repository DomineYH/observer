// Variant B sticky top cyan instructor strip (#228, #236): stays in document flow at the top of the viewport,
// never overlaps controls or steals focus, and hides while 사후강평 is open (Rule 4).
import { TUTORIAL_HINTS, type SectionId, type TargetRef } from '@content/tutorial';
import type { OffFovCue } from './tutorialOverlay';

export interface TutorialBarView {
  stepIndex: number;
  stepCount: number;
  section: SectionId;
  status: 'active' | 'incomplete' | 'complete';
  title: string;
  instruction: string;
  note: string | undefined;
  target?: TargetRef;
  hiddenTabNote: string | undefined;
  hideStrip: boolean;
}

export interface TutorialBarProps {
  view: TutorialBarView;
  offFov?: OffFovCue | null;
  onRestart: () => void;
  onExit: () => void;
}

const SECTIONS: readonly { id: SectionId; label: string }[] = [
  { id: 1, label: '1 작전 준비' },
  { id: 2, label: '2 관측' },
  { id: 3, label: '3 입력' },
  { id: 4, label: '4 결과' },
];

export function TutorialBar({ view, offFov = null, onRestart, onExit }: TutorialBarProps) {
  if (view.hideStrip) return null;

  const isWarn = view.status === 'incomplete';
  // A cue may outlive its step by a frame: only a view-point step shows one, and only 표적 식별 says how to turn to it.
  const at = view.target?.kind === 'view-point' ? view.target.at : null;
  const cue = at && offFov;
  const turnHint = cue && at === 'target' ? TUTORIAL_HINTS.outOfView : undefined;
  const rest = [view.hiddenTabNote, turnHint, view.note].filter(Boolean).join(' ');
  const note = [cue?.inBar ? cue.label : undefined, rest].filter(Boolean).join(' — ');
  const liveText = [`튜토리얼 ${view.stepIndex + 1}/${view.stepCount}`, view.title, view.instruction, view.hiddenTabNote, view.note]
    .filter(Boolean)
    .join(' ');

  return (
    <aside aria-label="튜토리얼 안내" className="tutorial-bar" data-status={view.status}>
      <span className="tutorial-bar-pill" data-status={view.status}>
        튜토리얼 {view.stepIndex + 1}/{view.stepCount}
      </span>
      <div className="tutorial-stepper" aria-hidden="true">
        {SECTIONS.map((s) => (
          <span key={s.id} data-active={view.section === s.id} data-done={view.section > s.id}>
            {s.label}
          </span>
        ))}
      </div>
      <div className="tutorial-bar-copy">
        <strong>{view.title}</strong>{' '}
        <span className="tutorial-bar-inst">{view.instruction}</span>
        {note && <span className="tutorial-bar-note"> {note}</span>}
      </div>
      <span className="tutorial-bar-actions">
        <button type="button" className={isWarn ? 'tutorial-bar-primary' : undefined} onClick={onRestart}>
          다시 하기
        </button>
        <button type="button" onClick={onExit}>
          튜토리얼 나가기
        </button>
      </span>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveText}
      </div>
    </aside>
  );
}
