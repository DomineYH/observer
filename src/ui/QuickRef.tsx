// 교신 빠른 참조 (#238, #227): static 1-page modal <dialog> sourced strictly from RADIO_GRAMMAR and src/ui/radio/ (ADR 0004).
// Displays zero live mission, target, or coordinate state. Hidden and closed during 표준 일시정지 (covered === true).
import { useEffect, useMemo, useRef } from 'react';
import { quickRefContent, type QuickRefData } from './quickRef';

export { quickRefContent, type QuickRefData, type QuickRefRule, type QuickRefStep, type QuickRefTerm } from './quickRef';

export interface QuickRefProps {
  gridLetters: string;
  covered: boolean;
}

/** Closes an open quick-reference dialog when 표준 일시정지 covers the screen. */
export function syncQuickRefDialog(dialog: { open: boolean; close(): void } | null, covered: boolean): void {
  if (covered && dialog?.open) dialog.close();
}

function QuickRefBody({ content }: { content: QuickRefData }) {
  return (
    <>
      <section className="quickref-section" aria-label="사격 임무 흐름 예문">
        <h3>1. 사격 임무 흐름 예문</h3>
        <ol className="quickref-flow">
          {content.flow.map((step, idx) => (
            <li key={step.id}>
              <strong>
                {idx + 1}. {step.title}
              </strong>
              <div className="quickref-samples">
                {step.samples.map((sample, i) => (
                  <div key={i}>
                    {sample.label && <span className="quickref-tag">{sample.label}</span>}
                    <code className="quickref-say">{sample.text}</code>
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="quickref-section" aria-label="숫자·문자 읽기 규칙">
        <h3>2. 숫자·문자 읽기 규칙</h3>
        <div className="quickref-digits">
          {content.digits.map((d) => (
            <span key={d.digit} className="quickref-chip">
              <b>{d.digit}</b> {d.word}
            </span>
          ))}
        </div>
        <ul className="quickref-rules">
          {content.rules.map((r) => (
            <li key={r.id}>
              <span className="quickref-dim">{r.title}:</span> {r.example} → <code className="quickref-say">{r.spoken}</code>
            </li>
          ))}
        </ul>
        <div className="quickref-phonetic" aria-label="음성 문자표">
          {content.phonetic.map((p) => (
            <span key={p.letter} className="quickref-chip" data-active={p.active ? 'true' : undefined}>
              <b>{p.letter}</b> {p.word}
            </span>
          ))}
        </div>
      </section>

      <section className="quickref-section" aria-label="핵심 낱말·규칙 요약">
        <h3>3. 핵심 낱말·규칙 요약</h3>
        <dl className="quickref-terms">
          {content.terms.map((t) => (
            <div key={t.id} className="quickref-term">
              <dt>{t.title}</dt>
              <dd>
                {t.summary}
                {t.sample && (
                  <div className="quickref-sample">
                    <span className="quickref-tag">예</span>
                    <code className="quickref-say">{t.sample}</code>
                  </div>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}

/** 교신 절차 trigger button and static modal <dialog> (all modes, clock keeps running, hidden & closed while covered). */
export function QuickRef({ gridLetters, covered }: QuickRefProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const coveredRef = useRef(covered);
  const content = useMemo(() => quickRefContent(gridLetters), [gridLetters]);

  useEffect(() => {
    coveredRef.current = covered;
    syncQuickRefDialog(dialog.current, covered);
  }, [covered]);

  return (
    <>
      {!covered && (
        <div className="quickref-bar">
          <button ref={trigger} type="button" onClick={() => dialog.current?.showModal()}>
            교신 절차
          </button>
        </div>
      )}
      <dialog
        ref={dialog}
        className="quickref"
        aria-labelledby="quickref-title"
        onClose={() => {
          if (!coveredRef.current) trigger.current?.focus();
        }}
      >
        <div className="quickref-head">
          <h2 id="quickref-title">교신 빠른 참조</h2>
          <form method="dialog">
            <button>닫기</button>
          </form>
        </div>
        {!covered && <QuickRefBody content={content} />}
      </dialog>
    </>
  );
}
