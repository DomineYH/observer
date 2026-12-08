// 튜토리얼 비모달 진입 띠 (#226, #235): sibling above <PrepPanel> during normal 작전 준비.
// Stateless presentation driven by visit state (first-visit | dismissed | completed) and callbacks.
export type TutorialEntryState = 'first-visit' | 'dismissed' | 'completed';

export interface TutorialEntryProps {
  state: TutorialEntryState;
  onStart: () => void;
  onDismiss: () => void;
}

export function TutorialEntry({ state, onStart, onDismiss }: TutorialEntryProps) {
  if (state === 'first-visit') {
    return (
      <section aria-label="튜토리얼" className="tutorial-entry" data-state="first-visit">
        <p className="tutorial-entry-text">처음이신가요? 관측소 고르기부터 임무끝까지 한 판으로 익힐 수 있습니다.</p>
        <div className="tutorial-entry-actions">
          <button type="button" className="tutorial-entry-primary" onClick={onStart}>
            튜토리얼 시작
          </button>
          <button type="button" onClick={onDismiss}>
            닫기
          </button>
        </div>
      </section>
    );
  }
  if (state === 'completed') {
    return (
      <section aria-label="튜토리얼" className="tutorial-entry" data-state="completed">
        <span className="tutorial-entry-badge">튜토리얼 완료</span>
        <button type="button" onClick={onStart}>
          튜토리얼 다시 하기
        </button>
      </section>
    );
  }
  return (
    <section aria-label="튜토리얼" className="tutorial-entry" data-state="dismissed">
      <button type="button" onClick={onStart}>
        튜토리얼
      </button>
    </section>
  );
}
