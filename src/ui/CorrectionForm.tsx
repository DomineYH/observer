// 수정 form and the send preview shared by the composer's forms (demo lines 986–993); 실전 shows only its hint.
import { useState, type Ref } from 'react';
import type { Effect, Input, Mode } from '@sim';
import { RADIO_GRAMMAR } from '@content/radio/grammar';
import { Sentence } from './RadioLog';
import type { Draft } from './radio/drafts';
import type { Fill } from './radio/matching';
import type { RadioNames } from './radio/sentence';
import { useSpokenSend } from './talk';
import { corrDraft, suggestion, type Amount, type CorrForm } from './correction';

const W = RADIO_GRAMMAR.tables;
const keys = <K extends string>(o: Record<K, unknown>) => Object.keys(o) as K[];

export interface PreviewProps {
  draft: Draft | null;
  empty: string; // shown while there is nothing to send (in 실전 the only thing shown)
  names: RadioNames;
  mode: Mode;
  send: (input: Input) => void;
  held?: boolean; // 실전: an owed readback holds the mission's 송신 (#121 screen rule 1)
  sendRef?: Ref<HTMLButtonElement>; // the 송신 button, for the focus after a spoken fill
}

export function Preview({ draft, empty, names, mode, send, held, sendRef }: PreviewProps) {
  return (
    <div className="send-preview">
      {mode !== 'combat' && <span className="send-preview-label">보낼 문장</span>}
      {mode === 'combat' ? (
        // 실전: the sentence is not shown (#115 Q5); what is still missing is.
        !draft && empty && <p role="status" aria-live="off">{empty}</p>
      ) : (
        <p role="status" aria-live="off" aria-label="보낼 문장">{draft ? <Sentence utterance={draft.utterance} names={names} mode={mode} /> : empty}</p>
      )}
      <button ref={sendRef} type="button" className="send-button" disabled={!draft || held} onClick={() => draft && !held && send(draft.input)}>
        송신
      </button>
    </div>
  );
}

const LATERAL_LABEL = { left: W.lateralDir.left.text, right: W.lateralDir.right.text };
const RANGE_LABEL = { drop: W.rangeDir.drop.text, add: W.rangeDir.add.text };
const DANGER_CAP_M = '100'; // 위험근접: what the suggestion may fill in on each axis (demo 909–912); typing is not capped
const NEXT_LABEL = { adjust: W.warning.adjust.text, ffe: W.warning.ffe.text }; // 조정 · 효력사

/** 좌우·사거리 and their meters, as typed: the correction and the 전이 forms share them. */
export function Amounts({ form, set, dangerClose }: { form: Amount; set: (patch: Partial<Amount>) => void; dangerClose?: boolean }) {
  return (
    <>
      <select aria-label="좌우" value={form.lateralDir} onChange={(e) => set({ lateralDir: e.target.value as Amount['lateralDir'] })}>
        {keys(LATERAL_LABEL).map((k) => (
          <option key={k} value={k}>
            {LATERAL_LABEL[k]}
          </option>
        ))}
      </select>
      <input aria-label="좌우 거리" inputMode="numeric" size={4} value={form.lateral} onChange={(e) => set({ lateral: e.target.value })} /> m <small>(10 m 단위)</small>{' '}
      <select aria-label="사거리" value={form.rangeDir} onChange={(e) => set({ rangeDir: e.target.value as Amount['rangeDir'] })}>
        {keys(RANGE_LABEL).map((k) => (
          <option key={k} value={k}>
            {RANGE_LABEL[k]}
          </option>
        ))}
      </select>
      <input aria-label="사거리 거리" inputMode="numeric" size={4} value={form.range} onChange={(e) => set({ range: e.target.value })} /> m <small>(50 m 단위{dangerClose && ' · 위험근접: 100 m까지'})</small>{' '}
    </>
  );
}

interface CorrectionProps extends Omit<PreviewProps, 'draft' | 'empty'> {
  sent: number | null; // the mission's 방향, once sent with the first correction
  help: ReturnType<typeof suggestion> | null; // training only
  prefill: string;
  /** 수정 후 효력사: the 효과 seen, sent with the correction; 다음 is then 효력사. */
  effect?: Effect;
  dangerClose?: boolean; // the mission's 위험근접 rules apply
  /** What was just said: a 수정 fill replaces every field (#180 Q1). */
  spoken?: Fill | null;
}

/** 수정: mounted when the stage opens, so each correction starts from the 방향 and the suggestion of that moment. */
export function CorrectionForm({ sent, help, prefill, effect, dangerClose, names, mode, send, held, spoken = null }: CorrectionProps) {
  const capped = (metres: string) => (dangerClose && Number(metres) > Number(DANGER_CAP_M) ? DANGER_CAP_M : metres);
  const [form, setForm] = useState<CorrForm>(() => ({
    direction: prefill,
    next: effect ? 'ffe' : 'adjust',
    ...(help?.form ? { ...help.form, lateral: capped(help.form.lateral), range: capped(help.form.range) } : { lateralDir: 'left', lateral: '0', rangeDir: 'drop', range: '0' }),
  }));
  const set = (patch: Partial<CorrForm>) => setForm({ ...form, ...patch });
  const [lastSpoken, setLastSpoken] = useState<Fill | null>(null);
  if (spoken !== lastSpoken) {
    setLastSpoken(spoken);
    if (spoken?.form === 'corr') setForm(spoken.values);
  }
  const draft = corrDraft(form, { direction: sent }, effect);
  const sendRef = useSpokenSend(spoken?.form === 'corr' ? spoken : null, () => draft && !held && send(draft.input));
  return (
    <>
      {help && <p aria-label="탄착 편의">{help.text}</p>}
      {sent === null ? (
        <label>
          방향 <input inputMode="numeric" maxLength={4} size={4} value={form.direction} onChange={(e) => set({ direction: e.target.value })} /> 밀
        </label>
      ) : (
        <p>방향 {String(sent).padStart(4, '0')} 밀 (송신함)</p>
      )}
      <Amounts form={form} set={set} dangerClose={dangerClose} />
      {!effect && (
              <select aria-label="다음" value={form.next} onChange={(e) => set({ next: e.target.value as CorrForm['next'] })}>
        {keys(NEXT_LABEL).map((k) => (
          <option key={k} value={k}>
            {NEXT_LABEL[k]}
          </option>
        ))}
      </select>
      )}
      <Preview
        draft={draft}
        empty={sent === null ? '방향(밀)을 먼저 입력' : '좌우 0–800 m, 사거리 0–1500 m'}
        names={names}
        mode={mode}
        send={send}
        held={held}
        sendRef={sendRef}
      />
    </>
  );
}
